import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { bridgeHeight, DRAPE, drape, footbridgeHeight, lineHeight } from './drape';
import { skirtQuads } from './geometry';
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

describe('drape without lift', () => {
  it('splits the same triangles in the same places, and leaves y alone', () => {
    const hill = (x: number) => Math.max(0, x - 20);
    // y runs from -1 on one side to 1 on the other
    const band = [0, -1, 0, 0, 1, 2, 60, -1, 0, 60, -1, 0, 0, 1, 2, 60, 1, 2];
    const [lifted, cut] = [drape(band, hill), drape(band, hill, false)];
    expect(cut.length).toBe(lifted.length);
    expect(cut.length).toBeGreaterThan(band.length);
    for (let i = 0; i < cut.length; i += 3) {
      expect([cut[i], cut[i + 2]]).toEqual([lifted[i], lifted[i + 2]]);
      expect(cut[i + 1]).toBeCloseTo(cut[i + 2] - 1);
    }
  });
});

describe('drape between neighbours', () => {
  it('cuts a shared edge the same way on both sides (no cracks)', () => {
    // a quad as two triangles sharing the diagonal (0,0)–(30,8); the ground bends only near one corner
    const quad = [0, 0, 0, 0, 0, 8, 30, 0, 0, 30, 0, 0, 0, 0, 8, 30, 0, 8];
    const height = (x: number, z: number) => Math.max(0, 1.5 - Math.hypot(x - 28, z - 1) / 4);
    const out = drape(quad, height);
    // every vertex on the diagonal must appear in both triangles' pieces: collect the vertices
    // lying on it from each original triangle's side and compare
    const onDiagonal = (x: number, z: number) => Math.abs(z - (x * 8) / 30) < 1e-6 && x > 1e-6 && x < 30 - 1e-6;
    const sides = [new Set<string>(), new Set<string>()];
    for (let i = 0; i < out.length; i += 9) {
      const cx = (out[i] + out[i + 3] + out[i + 6]) / 3;
      const cz = (out[i + 2] + out[i + 5] + out[i + 8]) / 3;
      const side = cz > (cx * 8) / 30 ? 1 : 0;
      for (let v = 0; v < 9; v += 3) if (onDiagonal(out[i + v], out[i + v + 2])) sides[side].add(`${out[i + v].toFixed(4)},${out[i + v + 2].toFixed(4)}`);
    }
    expect([...sides[0]].sort()).toEqual([...sides[1]].sort());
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
    expect(footbridgeHeight([80, 5, 20, 5], t)).toBeCloseTo(16);
  });
});

describe('skirtQuads', () => {
  it('runs from its top down to the ground beside it, never far below (a 60 m curb on a 5% slope)', () => {
    const ground = (x: number) => 10 + 0.05 * x;
    const level = (x: number) => ground(x) + 0.5;
    const out = skirtQuads([new THREE.Vector2(0, 0), new THREE.Vector2(60, 0)], 0, 0.15, level, ground, 0.3);
    expect(out.length).toBeGreaterThan(0);
    for (let i = 0; i < out.length; i += 3) {
      const x = out[i];
      const y = out[i + 1];
      expect(y).toBeGreaterThan(ground(x) - 0.31);
      expect(y).toBeLessThan(level(x) + 0.16);
    }
  });
});

describe('lineHeight', () => {
  it('finds the nearest segment of a long line, near it or far from it', () => {
    // a 100-point zigzag, long enough to keep its segments in a grid
    const flat: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i < 100; i++) {
      flat.push(i * 12, (i % 2) * 9 + (i % 7) * 3);
      ys.push(Math.sin(i / 5) * 10);
    }
    const brute = (x: number, z: number) => {
      let best = Infinity;
      let y = 0;
      for (let i = 0; i + 1 < 100; i++) {
        const [ax, az, dx, dz] = [flat[2 * i], flat[2 * i + 1], flat[2 * i + 2] - flat[2 * i], flat[2 * i + 3] - flat[2 * i + 1]];
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
        const d = (ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2;
        if (d < best) {
          best = d;
          y = ys[i] + (ys[i + 1] - ys[i]) * t;
        }
      }
      return y;
    };
    const h = lineHeight(flat, ys);
    for (let x = -50; x < 1250; x += 7.3)
      for (const z of [-200, -12, 0, 4.5, 11, 30, 250]) expect(h(x, z)).toBeCloseTo(brute(x, z), 9);
  });
});
