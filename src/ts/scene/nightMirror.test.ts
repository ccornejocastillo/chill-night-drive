import { describe, expect, it } from 'vitest';
import { columnOf, type FarLight, farLightList, horizonColumns, towersAround } from './nightMirror';

const light = (x: number, z: number): FarLight => ({ x, y: 10, z, color: [1, 0.5, 0.25], size: 2 });

describe('horizonColumns', () => {
  const n = 64;

  it('puts each light where the shader looks for it: 0 due east, a quarter turn at +z', () => {
    expect(columnOf(1, 0.001, n)).toBe(0);
    expect(columnOf(0, 1, n)).toBe(n / 4);
    expect(columnOf(-1, 0.001, n)).toBe(n / 2 - 1);
    expect(columnOf(1, -0.001, n)).toBe(n - 1);
    const out = horizonColumns(n, [light(0, 900)]);
    expect([...out.slice(16 * 4, 16 * 4 + 3)]).toEqual([255, 128, 64]);
    expect(out[30 * 4]).toBe(0);
  });

  it('joins at due east', () => {
    const out = horizonColumns(n, [light(900, -1)]);
    expect(out[(n - 1) * 4]).toBe(255);
    expect(out[0]).toBeGreaterThan(100);
  });

  it('shows more light to the west, where the city lights are', () => {
    const out = horizonColumns(n, farLightList());
    const sum = (from: number) => Array.from({ length: 8 }, (_, i) => out[(from + i) * 4]).reduce((a, b) => a + b, 0);
    expect(sum(28)).toBeGreaterThan(sum(0) * 3);
  });
});

describe('towersAround', () => {
  it('leaves the sky free high up and stands towers with lit windows on the horizon', () => {
    const [w, h] = [256, 64];
    const out = towersAround(w, h);
    const row = (y: number, c: number) => Array.from({ length: w }, (_, x) => out[(y * w + x) * 4 + c]);
    expect(row(h - 1, 3).every((a) => a === 255)).toBe(true);
    expect(row(1, 3).filter((a) => a === 0).length).toBeGreaterThan(w * 0.7);
    expect(row(0, 2).concat(row(1, 2), row(3, 2)).some((b) => b > 80)).toBe(true);
    expect(towersAround(w, h)).toEqual(out);
  });
});
