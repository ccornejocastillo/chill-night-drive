import { describe, expect, it } from 'vitest';
import type { Road } from '../types';
import { RoadFinder } from './roads';

const road = (flat: number[], maxspeed: number): Road => [10, flat, 0, 2, 0, 0, maxspeed, 0];

describe('RoadFinder', () => {
  // an avenue along z = 0 and a street along x = 50, crossing at (50, 0)
  const roads = [road([0, 0, 100, 0], 60), road([50, -100, 50, 100], 30)];
  const finder = new RoadFinder(roads);

  it('finds the road whose centerline is nearest', () => {
    expect(finder.nearest(10, 3, 15)).toBe(0);
    expect(finder.nearest(52, 60, 15)).toBe(1);
  });

  it('works across grid cells and at the ends of a segment', () => {
    expect(finder.nearest(99, -2, 15)).toBe(0);
    expect(finder.nearest(50, -99, 15)).toBe(1);
  });

  it('finds nothing farther than the search distance', () => {
    expect(finder.nearest(10, 40, 15)).toBe(-1);
  });
});
