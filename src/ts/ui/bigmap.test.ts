import { describe, expect, it } from 'vitest';
import type { Road } from '../types';
import { nearestStreet } from './bigmap';

const road = (flat: number[], main: 0 | 1): Road => [8, flat, 0, 2, 0, main, 50, 0];

describe('nearestStreet', () => {
  // a local street along z = 0 and a main road along z = 100, both heading east
  const city = { roads: [road([0, 0, 200, 0], 0), road([0, 100, 200, 100], 1)] };

  it('finds the nearest point on any street, with its heading', () => {
    const s = nearestStreet(city, 50, 20, false, 100)!;
    expect([s.x, s.z, s.heading]).toEqual([50, 0, 0]);
  });

  it('keeps to main roads for the autopilot, and gives up past its reach', () => {
    expect(nearestStreet(city, 50, 20, true, 100)!.z).toBe(100);
    expect(nearestStreet(city, 50, 20, true, 50)).toBeNull();
  });
});
