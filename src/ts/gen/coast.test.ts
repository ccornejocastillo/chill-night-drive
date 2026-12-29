import { describe, expect, it } from 'vitest';
import { beachPolygon, boatsAlong, pierFrom } from './coast';
import { inPolygon, polygonArea, type P } from './geom';
import type { Skeleton } from './skeleton';

// a 400 m square island, its coast sampled every 50 m (as a generated coast is)
const side = (a: P, b: P): P[] => [0, 1, 2, 3, 4, 5, 6, 7].map((k): P => [a[0] + ((b[0] - a[0]) * k) / 8, a[1] + ((b[1] - a[1]) * k) / 8]);
const island: P[] = [...side([0, 0], [400, 0]), ...side([400, 0], [400, 400]), ...side([400, 400], [0, 400]), ...side([0, 400], [0, 0])];

describe('beachPolygon', () => {
  it('snaps a rough line to the coast and lays the sand inland', () => {
    // drawn a few meters off the north coast, from x = 100 to 300
    const beach = beachPolygon([[100, -6], [200, 4], [300, -3]], 30, [island])!;
    expect(Math.abs(polygonArea(beach) - 200 * 30) < 200).toBe(true);
    expect(inPolygon([200, 15], beach)).toBe(true);
    expect(inPolygon([200, -15], beach)).toBe(false);
  });
});

describe('pierFrom', () => {
  it('starts a pier at the edge of the street it was drawn from the middle of', () => {
    const street = { pts: [[0, 0], [100, 0]] as P[], width: 8 };
    const [from, to] = pierFrom([[50, 2], [50, -90]], [street]);
    expect(from[0]).toBe(50);
    expect(from[1]).toBeCloseTo(-4, 0);
    expect(to).toEqual([50, -90]);
    // one that starts clear of the streets stays as drawn
    expect(pierFrom([[50, -10], [50, -90]], [street])).toEqual([[50, -10], [50, -90]]);
  });
});

describe('boatsAlong', () => {
  it('moors boats along a pier, only on the water', () => {
    const sk = { piers: [{ name: 'Pier', pts: [[200, 10], [200, -100]] as P[], width: 3 }] } as Skeleton;
    const wet = (p: P) => !inPolygon(p, island);
    let s = 1;
    const random = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const boats = boatsAlong(sk, wet, random);
    expect(boats.length).toBeGreaterThan(4);
    for (const [x, z] of boats) expect(wet([x, z])).toBe(true);
  });
});
