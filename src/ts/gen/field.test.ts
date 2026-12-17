import { describe, expect, it } from 'vitest';
import { CrossField } from './field';
import type { P } from './geom';
import { traceStreets } from './trace';
import { dryRuns, roundRing } from './streets';

const square = (x0: number, z0: number, s: number): P[] => [
  [x0, z0],
  [x0 + s, z0],
  [x0 + s, z0 + s],
  [x0, z0 + s],
];
// a 90° turn mod 90° is no turn: compare street angles that way
const same = (a: number, b: number) => Math.abs(Math.sin(2 * (a - b))) < 0.05;

describe('CrossField', () => {
  it("follows a district's grid angle inside it", () => {
    const f = new CrossField({ districts: [{ kind: 'downtown', name: 'A', ring: square(0, 0, 600), grid: 30 }], roads: [], coast: () => null, height: null });
    expect(same(f.angle([300, 300])!, (30 * Math.PI) / 180)).toBe(true);
  });

  it('keeps a direction where two grids at right angles meet (angles times four add up)', () => {
    const f = new CrossField({
      districts: [
        { kind: 'downtown', name: 'A', ring: square(0, 0, 400), grid: 0 },
        { kind: 'downtown', name: 'B', ring: square(400, 0, 400), grid: 90 },
      ],
      roads: [],
      coast: () => null,
      height: null,
    });
    expect(same(f.angle([400, 200])!, 0)).toBe(true);
  });

  it('runs along a main road near it', () => {
    const f = new CrossField({ districts: [{ kind: 'downtown', name: 'A', ring: square(0, 0, 600), grid: 0 }], roads: [[[0, 0], [600, 600]]], coast: () => null, height: null });
    expect(same(f.angle([300, 310])!, Math.PI / 4)).toBe(true);
  });
});

describe('traceStreets', () => {
  it('fills a district with streets about their spacing apart', () => {
    const ring = square(0, 0, 400);
    const field = new CrossField({ districts: [{ kind: 'downtown', name: 'A', ring, grid: 0 }], roads: [], coast: () => null, height: null });
    const edge = [...ring, ring[0]];
    const lines = traceStreets({ field, inside: (p) => p[0] >= 0 && p[0] <= 400 && p[1] >= 0 && p[1] <= 400, spacing: () => 80, roads: [edge] });
    // about 4 streets each way across a 400 m square at 80 m
    expect(lines.length).toBeGreaterThan(5);
    expect(lines.length).toBeLessThan(13);
  });
});

describe('district edges', () => {
  it('rounds the corners of a ring', () => {
    const r = roundRing(square(0, 0, 100), 3);
    expect(r.length).toBe(32);
    // no point is left at a corner
    expect(r.every(([x, z]) => Math.hypot(x, z) > 5)).toBe(true);
  });

  it('keeps a closed ring that is dry all round', () => {
    const r = roundRing(square(0, 0, 100), 1);
    expect(dryRuns([...r, r[0]], () => true, 60).length).toBe(1);
  });
});
