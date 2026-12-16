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
 * time between drawn frames and drops to `QUALITY.lowFps` for good once the average over
 * `QUALITY.window` seconds stays under `QUALITY.dropBelow` fps. Pure, so it is tested on its own.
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
