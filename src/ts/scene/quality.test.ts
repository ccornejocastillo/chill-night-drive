import { describe, expect, it } from 'vitest';
import { QUALITY } from '../config';
import { FrameCap, msaaIsSlow, msaaSamples } from './quality';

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
