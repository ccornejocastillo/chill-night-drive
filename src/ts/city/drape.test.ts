import { describe, expect, it } from 'vitest';
import { bridgeHeight, DRAPE, drape, footbridgeHeight } from './drape';
import { Terrain } from './terrain';

/** One triangle, counter-clockwise from above, 60 m long, at y = 0.1. */
const long = [0, 0.1, 0, 0, 0.1, 4, 60, 0.1, 0];

/** The up-ness of each triangle's normal (positive = facing up). */
function ups(t: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < t.length; i += 9) {
    const [ux, uz, vx, vz] = [t[i + 3] - t[i], t[i + 5] - t[i + 2], t[i + 6] - t[i], t[i + 8] - t[i + 2]];
    out.push(uz * vx - ux * vz);
  }
  return out;
}

describe('drape', () => {
  it('leaves a flat city alone', () => {
    expect(drape(long, null)).toBe(long);
  });

  it('keeps few triangles on a straight grade, lifted onto it', () => {
    const out = drape(long, (x) => x * 0.1);
    // split only because no edge may pass DRAPE.max
    expect(out.length / 9).toBeLessThan(10);
    for (let i = 0; i < out.length; i += 3) expect(out[i + 1]).toBeCloseTo(0.1 + out[i] * 0.1);
  });

  it('splits where the ground bends, keeping every triangle facing up', () => {
    const out = drape(long, (x) => Math.sin(x / 8) * 3);
    expect(out.length / 9).toBeGreaterThan(20);
    for (const u of ups(out)) expect(u).toBeGreaterThan(0);
    // no edge left longer than DRAPE.max on the ground
    for (let i = 0; i < out.length; i += 9)
      for (let e = 0; e < 3; e++) {
        const a = i + e * 3;
        const b = i + ((e + 1) % 3) * 3;
        expect(Math.hypot(out[a] - out[b], out[a + 2] - out[b + 2])).toBeLessThan(DRAPE.max + 0.01);
      }
  });
});

describe('decks', () => {
  const t = new Terrain(0, 0, 10, 11, 2, Float32Array.from([...Array(11).keys(), ...Array(11).keys()].map((c) => c * 2)));

  it('runs a bridge straight from the ground at one end to the other', () => {
    const h = bridgeHeight([10, 5, 90, 5], t);
    expect(h(10, 5)).toBeCloseTo(2);
    expect(h(90, 5)).toBeCloseTo(18);
    expect(h(50, 8)).toBeCloseTo(10);
  });

  it('keeps a pier level with its higher end', () => {
    const h = footbridgeHeight([80, 5, 20, 5], t);
    expect(h(20, 5)).toBeCloseTo(16);
    expect(h(80, 5)).toBeCloseTo(16);
  });
});
