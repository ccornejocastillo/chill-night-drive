import { describe, expect, it } from 'vitest';
import lowlight from '../../../data/lowlight/city.json';
import { SEAFRONT } from '../config';
import { RoadFinder } from '../drive/roads';
import type { CityData, Flat } from '../types';
import { lampSpots } from './lamps';
import { along, near, railFootprints } from './seafrontSite';

const rail: Flat = [0, 0, 60, 0, 100, 0];
// a road beside it, on the side of the negative z
const toRoad = (_: number, z: number) => Math.abs(z + 5);

describe('along', () => {
  it('puts a point every so often, on the street side whichever way the rail goes', () => {
    expect(along(rail, 40, 10, 1, toRoad)).toEqual([10, -1, 50, -1, 90, -1]);
    for (const [i, v] of along([100, 0, 0, 0], 40, 10, 1, toRoad).entries()) if (i % 2) expect(v).toBeCloseTo(-1);
  });

  it('goes on past what is in the way, and keeps the distance to the next', () => {
    const xs = along(rail, 40, 10, 1, toRoad, (x) => x < 48 || x > 55).filter((_, i) => i % 2 === 0);
    expect(xs).toEqual([10, 56, 96]);
  });
});

it('near finds a line by its points', () => {
  expect(near(rail, 62, 5, 10)).toBe(true);
  expect(near(rail, 30, 0, 10)).toBe(false);
});

it('railFootprints is as thick as the base', () => {
  const [a] = railFootprints([[0, 0, 10, 0]]);
  expect(Math.max(...a) - Math.min(...a.filter((_, i) => i % 2))).toBeGreaterThan(10);
  expect(a.filter((_, i) => i % 2).map(Math.abs)).toEqual(Array(4).fill(SEAFRONT.base.thickness / 2));
});

it("Lowlight's palms stand off the road, between it and the rail, clear of the lamps", () => {
  const city = lowlight as unknown as CityData;
  const roads = new RoadFinder(city.roads);
  const lamps = lampSpots(city.roads);
  const { every, inward, lamp } = SEAFRONT.palms;
  const free = (x: number, z: number) => lamps.every(([a, b]) => Math.hypot(a - x, b - z) > lamp);
  const palms = city.seawalls!.flatMap((f) => along(f, every, 4, inward, (x, z) => roads.distance(x, z, 30), free));
  expect(palms.length / 2).toBeGreaterThan(40);
  for (let i = 0; i < palms.length; i += 2) expect(roads.onRoad(palms[i], palms[i + 1], 1.2)).toBe(false);
});
