import { describe, expect, it } from 'vitest';
import type { Road } from '../types';
import { Surface } from './surface';
import { Terrain } from './terrain';

// a sloping ground (not flat, so the surface is built), and two roads crossing at (0, 0): one along x,
// level at 10 m, and one along z climbing 10% through the crossing
const ground = new Terrain(-200, -200, 10, 41, 41, new Float32Array(41 * 41).fill(5));
const road = (flat: number[]): Road => [8, flat, 0, 2, 0, 0, 30, 0];
const roads = [road([-100, 0, 100, 0]), road([0, -100, 0, 100])];
const roadY = [
  [10, 10],
  [0, 20],
];

describe('Surface.deck', () => {
  const s = new Surface(ground, roads, [], roadY);

  it('is each road on its own profile away from the junction', () => {
    expect(s.deck(-50, 1)).toBeCloseTo(10, 5);
    expect(s.deck(1, 50)).toBeCloseTo(15, 5);
    expect(s.deck(50, 50)).toBeNull();
  });

  it('blends the roads where they overlap, without a step at either edge', () => {
    // across the edge of the road along z (x = 4), and of the road along x (z = 4)
    for (const [ax, az, bx, bz] of [
      [3.99, 2, 4.01, 2],
      [2, 3.99, 2, 4.01],
      [-3.99, -3, -4.01, -3],
    ])
      expect(Math.abs(s.deck(ax, az)! - s.deck(bx, bz)!)).toBeLessThan(0.02);
    // at the crossing both roads are 10 m high
    expect(s.deck(0, 0)).toBeCloseTo(10, 5);
  });
});
