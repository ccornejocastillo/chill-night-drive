import { describe, expect, it } from 'vitest';
import type { Road } from '../types';
import { streetSites } from './lamps';

const road = (flat: number[]): Road => [10, flat, 0, 2, 0, 0, 50, 0];

describe('streetSites', () => {
  // an L-shaped street: 100 m east, then 60 m south
  const sites = streetSites([road([0, 0, 100, 0, 100, 60])], 26);

  it('puts a lamp every 26 m along the street, starting 10 m in, across the bend', () => {
    // at 10, 36, 62, 88, 114, 140 m
    expect(sites.length).toBe(6);
    expect([sites[0].x, sites[0].z]).toEqual([10, 0]);
    expect(sites[3].x).toBeCloseTo(88);
    expect(sites[4].x).toBeCloseTo(100);
    expect(sites[4].z).toBeCloseTo(14);
  });

  it('follows the direction of the street and alternates sides', () => {
    expect(sites[0].h).toBeCloseTo(0);
    expect(sites[4].h).toBeCloseTo(Math.PI / 2);
    expect(sites.map((s) => s.side)).toEqual([-1, 1, -1, 1, -1, 1]);
  });

  it('gives each lamp the same spot every time, so lamps do not jump when re-placed', () => {
    expect(streetSites([road([0, 0, 100, 0, 100, 60])], 26)).toEqual(sites);
  });
});
