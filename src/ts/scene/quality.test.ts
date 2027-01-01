import { describe, expect, it } from 'vitest';
import { QUALITY } from '../config';
import { DynamicScale, FrameCap, GpuTimer, msaaIsSlow, msaaSamples } from './quality';

const HD620 = 'ANGLE (Intel, Mesa Intel(R) HD Graphics 620 (KBL GT2), OpenGL ES 3.2 Mesa 26.2.7)';
const XE = 'ANGLE (Intel, Mesa Intel(R) Xe Graphics (TGL GT2), OpenGL ES 3.2)';
const NVIDIA = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060)';

describe('msaa', () => {
  it('is slow on old Intel integrated GPUs only', () => {
    expect(msaaIsSlow(HD620)).toBe(true);
    expect(msaaIsSlow('Intel(R) UHD Graphics 630')).toBe(true);
    expect(msaaIsSlow(XE)).toBe(false);
    expect(msaaIsSlow(NVIDIA)).toBe(false);
  });

  it('is off there, on elsewhere, and ?msaa overrides', () => {
    expect(msaaSamples(HD620, new URLSearchParams())).toBe(0);
    expect(msaaSamples(NVIDIA, new URLSearchParams())).toBe(QUALITY.msaa);
    expect(msaaSamples(HD620, new URLSearchParams('msaa=4'))).toBe(4);
    expect(msaaSamples(NVIDIA, new URLSearchParams('msaa=7'))).toBe(QUALITY.msaa);
  });
});

describe('FrameCap', () => {
  const run = (cap: FrameCap, ms: number, seconds: number) => {
    for (let t = 0; t < seconds * 1000; t += ms) cap.record(ms);
  };

  it('keeps 60 when the machine holds it', () => {
    const cap = new FrameCap(new URLSearchParams());
    run(cap, 16.7, 10);
    expect(cap.fps).toBe(60);
  });

  it('drops to 30 for good when 60 cannot be held', () => {
    const cap = new FrameCap(new URLSearchParams());
    run(cap, 24, QUALITY.window + 1);
    expect(cap.fps).toBe(QUALITY.lowFps);
    run(cap, 16.7, 10);
    expect(cap.fps).toBe(QUALITY.lowFps);
  });

  it('draws 60 a second on a 144 Hz screen and 30 a second on a 60 Hz screen when capped at 30', () => {
    const count = (cap: FrameCap, hz: number) => {
      let n = 0;
      for (let k = 0; k < hz * 10; k++) if (cap.due((k * 1000) / hz)) n++;
      return n / 10;
    };
    expect(Math.abs(count(new FrameCap(new URLSearchParams()), 144) - 60) < 1).toBe(true);
    expect(Math.abs(count(new FrameCap(new URLSearchParams()), 60) - 60) < 1).toBe(true);
    expect(Math.abs(count(new FrameCap(new URLSearchParams('fps=30')), 60) - 30) < 1).toBe(true);
  });

  it('ignores stalls, and a forced cap never changes', () => {
    const cap = new FrameCap(new URLSearchParams());
    for (let i = 0; i < 20; i++) cap.record(1000);
    expect(cap.fps).toBe(60);
    const forced = new FrameCap(new URLSearchParams('fps=60'));
    run(forced, 40, 10);
    expect(forced.fps).toBe(60);
    expect(new FrameCap(new URLSearchParams('fps=30')).fps).toBe(30);
  });
});

describe('FrameCap.work', () => {
  it('goes back to 60 once frames would fit with room to spare for a few seconds', () => {
    const cap = new FrameCap(new URLSearchParams());
    for (let t = 0; t < (QUALITY.window + 1) * 1000; t += 24) cap.record(24);
    expect(cap.fps).toBe(QUALITY.lowFps);
    cap.work(12);
    expect(cap.fps).toBe(QUALITY.lowFps);
    for (let k = 0; k < QUALITY.wait; k++) cap.work(5);
    expect(cap.fps).toBe(QUALITY.fps);
  });

  it('never moves a forced cap', () => {
    const cap = new FrameCap(new URLSearchParams('fps=30'));
    for (let k = 0; k < 10; k++) cap.work(1);
    expect(cap.fps).toBe(30);
  });
});

describe('DynamicScale', () => {
  it('steps down at once when a frame takes too long, to its lowest at most', () => {
    const d = new DynamicScale(new URLSearchParams());
    expect(d.scale).toBe(1);
    expect(d.update(14, 60)).toBe(true);
    expect(d.scale).toBe(QUALITY.scales[1]);
    for (let k = 0; k < 10; k++) d.update(30, 60);
    expect(d.scale).toBe(QUALITY.scales[QUALITY.scales.length - 1]);
    expect(d.lowest).toBe(true);
  });

  it('steps up only after a few light seconds, and only if the step up would stay light', () => {
    const d = new DynamicScale(new URLSearchParams());
    d.update(14, 60);
    d.update(14, 60);
    const low = d.scale;
    // 8 ms at this scale would be over 55% of a frame one step up
    for (let k = 0; k < 5; k++) d.update(8, 60);
    expect(d.scale).toBe(low);
    for (let k = 0; k < QUALITY.wait - 1; k++) d.update(5, 60);
    expect(d.scale).toBe(low);
    d.update(5, 60);
    expect(d.scale).toBeGreaterThan(low);
  });

  it('is fixed by ?scale and ignores unknown work', () => {
    const d = new DynamicScale(new URLSearchParams('scale=0.75'));
    expect(d.update(40, 60)).toBe(false);
    expect(d.scale).toBe(0.75);
    const e = new DynamicScale(new URLSearchParams());
    expect(e.update(NaN, 60)).toBe(false);
    expect(e.scale).toBe(1);
  });
});

describe('GpuTimer', () => {
  it('measures again after a lost context: it asks for the extension and forgets what was under way', () => {
    let [asked, done] = [0, false];
    const gl = {
      getExtension: () => (asked++, { TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2 }),
      createQuery: () => ({}),
      beginQuery() {},
      endQuery() {},
      deleteQuery() {},
      getParameter: () => false,
      QUERY_RESULT_AVAILABLE: 3,
      getQueryParameter: (_: unknown, what: number) => (what === 3 ? done : 5e6),
    };
    const timer = GpuTimer.create(gl as unknown as WebGL2RenderingContext)!;
    for (let i = 0; i < 4; i++) timer.measure(() => {});
    timer.restore();
    expect(asked).toBe(2);
    timer.measure(() => {});
    done = true;
    timer.measure(() => {});
    expect(timer.take()).toBe(5);
  });
});
