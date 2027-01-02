import { QUALITY } from '../config';

// Quality that adapts to the machine (docs/design.md §5.1, performance): anti-aliasing off on GPUs
// where it is known to be slow, and a frame-rate cap that drops from 60 to 30 when 60 cannot be
// held, since a steady 30 looks better than an uneven 45. URL parameters override both.

/**
 * Whether multisampling is slow on this GPU: Intel's integrated GPUs before Ice Lake (HD and UHD
 * Graphics), as Chrome itself notes (`chrome://gpu`: "MSAA performance is not acceptable").
 */
export function msaaIsSlow(renderer: string): boolean {
  return /Intel/i.test(renderer) && /\b(U?HD) Graphics\b/i.test(renderer);
}

/** The GPU's name, as WebGL reports it (empty if the browser hides it). */
export function gpuName(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
}

/** Samples for the scene's multisampled target: `?msaa=0|2|4` wins, else none on slow GPUs. */
export function msaaSamples(renderer: string, params: URLSearchParams): number {
  const asked = Number(params.get('msaa'));
  if (params.has('msaa') && [0, 2, 4].includes(asked)) return asked;
  return msaaIsSlow(renderer) ? 0 : QUALITY.msaa;
}

/**
 * The frame-rate cap. Starts at `QUALITY.fps`; while it is not forced (`?fps=30|60`), it watches the
 * time between drawn frames and drops to `QUALITY.lowFps` once the average over `QUALITY.window`
 * seconds stays under `QUALITY.dropBelow` fps (where the resolution can still go down, `record`
 * is not told, so the resolution goes down first). It goes back to 60 once a frame's measured work
 * would fit in `QUALITY.recover` of a 60 fps frame for `QUALITY.wait` seconds (`work`), so a heavy
 * stretch of the city does not hold it at 30 for good. Pure, so it is tested on its own.
 */
export class FrameCap {
  fps: number;
  private readonly forced: boolean;
  private sum = 0;
  private count = 0;
  /** When the next frame is due, ms. */
  private next = 0;

  constructor(params: URLSearchParams) {
    const asked = Number(params.get('fps'));
    this.forced = asked === 30 || asked === 60;
    this.fps = this.forced ? asked : QUALITY.fps;
  }

  /**
   * Whether to draw at this animation frame (`now` in ms). Frames are due every 1/fps seconds on
   * average, so on a 144 Hz screen a 60 cap draws every second or third refresh and still makes
   * 60, and on a 60 Hz screen a 30 cap draws every other one. Falling behind does not pile up.
   */
  due(now: number): boolean {
    const period = 1000 / this.fps;
    if (now < this.next - 1) return false;
    this.next = now - this.next > period ? now + period : this.next + period;
    return true;
  }

  private light = 0;

  /**
   * Once a second, with the average work of a frame (ms: the longer of GPU and script time; NaN if
   * it cannot be measured): back to `QUALITY.fps` once it has fit in `QUALITY.recover` of a frame
   * at that rate for `QUALITY.wait` seconds running.
   */
  work(ms: number): void {
    if (this.forced || this.fps === QUALITY.fps) return;
    this.light = ms < (QUALITY.recover * 1000) / QUALITY.fps ? this.light + 1 : 0;
    if (this.light < QUALITY.wait) return;
    this.fps = QUALITY.fps;
    this.light = this.sum = this.count = 0;
  }

  /** Records the time since the previous drawn frame (ms); only while the game runs. */
  record(ms: number): void {
    if (this.forced || this.fps === QUALITY.lowFps) return;
    // a stall (a tab switch, a hiccup) says nothing about the steady rate
    if (ms > 250) return;
    this.sum += ms;
    this.count++;
    if (this.sum < QUALITY.window * 1000) return;
    if (this.count / (this.sum / 1000) < QUALITY.dropBelow) this.fps = QUALITY.lowFps;
    this.sum = 0;
    this.count = 0;
  }
}

interface TimerExt {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

const timerOf = (gl: WebGL2RenderingContext) => gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExt | null;

/**
 * GPU time per frame, for `?stats`: a timer query around each frame's drawing
 * (EXT_disjoint_timer_query_webgl2), read back a few frames later when the GPU has finished it.
 * Null where the browser does not offer the extension.
 */
export class GpuTimer {
  private readonly pending: WebGLQuery[] = [];
  private total = 0;
  private count = 0;

  private constructor(
    private readonly gl: WebGL2RenderingContext,
    private ext: TimerExt,
  ) {}

  static create(gl: WebGLRenderingContext | WebGL2RenderingContext): GpuTimer | null {
    if (!('createQuery' in gl)) return null;
    const ext = timerOf(gl);
    return ext ? new GpuTimer(gl, ext) : null;
  }

  /** After a lost context: what was being measured is gone, and the extension has to be asked for again. */
  restore() {
    this.pending.length = 0;
    this.ext = timerOf(this.gl) ?? this.ext;
  }

  /** Wraps one frame's drawing; at most a few queries are in flight, extra frames go unmeasured. */
  measure(draw: () => void) {
    const { gl } = this;
    this.collect();
    if (this.pending.length >= 4) {
      draw();
      return;
    }
    const q = gl.createQuery();
    gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    draw();
    gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push(q);
  }

  /** The average GPU time of the frames measured since the last call, in ms (NaN if none). */
  take(): number {
    const ms = this.count ? this.total / this.count : NaN;
    this.total = 0;
    this.count = 0;
    return ms;
  }

  private collect() {
    const { gl } = this;
    while (this.pending.length) {
      const q = this.pending[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      const ns = gl.getQueryParameter(q, gl.QUERY_RESULT) as number;
      // a disjoint event (the GPU was reset or throttled) makes the result meaningless
      if (!gl.getParameter(this.ext.GPU_DISJOINT_EXT)) {
        this.total += ns / 1e6;
        this.count++;
      }
      gl.deleteQuery(q);
      this.pending.shift();
    }
  }
}

/**
 * Dynamic resolution: the share of the window's resolution the scene is drawn at, one of
 * `QUALITY.scales`. Told once a second how long a frame's work takes (`update`), it steps down at
 * once when that passes `QUALITY.high` of the frame's time, and up again once the step up (whose
 * work grows with the pixels, the share squared) would stay under `QUALITY.up` of it for
 * `QUALITY.wait` seconds running. Fixed with `?scale`. Pure, so it is tested on its own.
 */
export class DynamicScale {
  private step = 0;
  private light = 0;
  readonly fixed: number | null;

  constructor(params: URLSearchParams) {
    const asked = Number(params.get('scale'));
    this.fixed = params.has('scale') && asked > 0 ? Math.min(1, Math.max(0.5, asked)) : null;
  }

  get scale(): number {
    return this.fixed ?? QUALITY.scales[this.step];
  }

  /** Whether it is as low as it goes (or fixed). */
  get lowest(): boolean {
    return this.fixed !== null || this.step === QUALITY.scales.length - 1;
  }

  /** With the average work of a frame (ms; NaN if unknown) at `fps`: whether the scale changed. */
  update(ms: number, fps: number): boolean {
    if (this.fixed !== null || Number.isNaN(ms)) return false;
    const frame = 1000 / fps;
    if (ms > QUALITY.high * frame && this.step < QUALITY.scales.length - 1) {
      this.step++;
      this.light = 0;
      return true;
    }
    if (this.step === 0) return false;
    const next = QUALITY.scales[this.step - 1];
    const ahead = ms * (next / this.scale) ** 2;
    this.light = ahead < QUALITY.up * frame ? this.light + 1 : 0;
    if (this.light < QUALITY.wait) return false;
    this.step--;
    this.light = 0;
    return true;
  }
}
