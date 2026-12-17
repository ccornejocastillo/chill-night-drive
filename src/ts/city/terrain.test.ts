import { describe, expect, it } from 'vitest';
import { OUTSIDE, Terrain } from './terrain';

/** A 3 × 3 grid, 10 m cells, from (0, 0): a ramp rising 1 m per cell eastwards, 5 m higher per row. */
const ramp = () => new Terrain(0, 0, 10, 3, 3, Float32Array.from([0, 1, 2, 5, 6, 7, 10, 11, 12]));

describe('Terrain', () => {
  it('is flat at 0 without data', () => {
    const t = Terrain.from(undefined);
    expect(t.isFlat).toBe(true);
    expect(t.height(123, -456)).toBe(0);
    expect(t.normal(5, 5)).toEqual([0, 1, 0]);
  });

  it('reads heights bilinearly between grid points', () => {
    const t = ramp();
    expect(t.height(0, 0)).toBeCloseTo(0);
    expect(t.height(20, 20)).toBeCloseTo(12);
    expect(t.height(5, 0)).toBeCloseTo(0.5);
    expect(t.height(15, 15)).toBeCloseTo((6 + 7 + 11 + 12) / 4);
  });

  it('is under the sea outside the grid', () => {
    expect(ramp().height(-5, 5)).toBe(OUTSIDE);
    expect(ramp().height(5, 25)).toBe(OUTSIDE);
  });

  it('round-trips through city.json (decimeters, rows delta-encoded)', () => {
    const t = ramp();
    const data = t.encode();
    expect(data[5].slice(0, 3)).toEqual([0, 10, 10]);
    const back = Terrain.from(data);
    for (const [x, z] of [[3, 4], [17, 9], [20, 20]]) expect(back.height(x, z)).toBeCloseTo(t.height(x, z));
  });

  it('measures the slope and tilts the normal uphill-away', () => {
    const t = ramp();
    // 0.1 east, 0.5 south per meter
    expect(t.slope(10, 10)).toBeCloseTo(Math.hypot(0.1, 0.5));
    const [nx, ny, nz] = t.normal(10, 10);
    expect(nx).toBeLessThan(0);
    expect(nz).toBeLessThan(0);
    expect(ny).toBeGreaterThan(0.8);
  });
});
