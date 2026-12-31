import { expect, it, vi } from 'vitest';

vi.mock('./relief', () => ({ toned: (m: unknown) => m }));

import lowlight from '../../../data/lowlight/city.json';
import { CHANNELS, RIVER } from '../config';
import { RoadFinder } from '../drive/roads';
import { overRiver } from '../props/riverBridges';
import type { CityData, Road } from '../types';
import { alongBanks, bankDepth, reeds } from './river';
import { Terrain } from './terrain';

const city = lowlight as unknown as CityData;
const terrain = Terrain.from(city.terrain);
const water = city.rivers[0][2] - CHANNELS.waterAboveFloor;

it('a bank goes from under the edge of the land to under the water, never back up', () => {
  // the ground's edge is where the hole is cut: the bank is over it there, and under it farther back
  expect(bankDepth(CHANNELS.holeInset / 2)).toBeLessThan(0);
  expect(bankDepth(0)).toBeGreaterThan(0.2);
  for (let d = 1.6; d < 8; d += 0.1) expect(bankDepth(d + 0.1)).toBeGreaterThanOrEqual(bankDepth(d));
  expect(bankDepth(RIVER.bank[RIVER.bank.length - 1][0])).toBeGreaterThan(water);
});

it('what stands on the banks is in the channel, on both sides, and off the bridges', () => {
  const roads = new RoadFinder(city.roads);
  const list = alongBanks(city.rivers, 2, 3.6, 6, (x, z) => roads.onRoad(x, z, 0.8), 3);
  const [w, flat] = city.rivers[0];
  const river = new RoadFinder([[w, flat, 0, 1, 0, 0, 0, 0] as Road]);
  expect(list.length).toBeGreaterThan(1000);
  for (const p of list) {
    expect(river.onRoad(p.x, p.z, 0.5)).toBe(true);
    expect(roads.onRoad(p.x, p.z, 0.8)).toBe(false);
  }
});

it('the reeds stand at the water, not in the sea', () => {
  const { plants, ground } = reeds(city.rivers, terrain, () => false);
  for (const p of plants) {
    expect(ground.height(p.x, p.z)).toBeGreaterThan(0);
    expect(terrain.height(p.x, p.z) - ground.height(p.x, p.z)).toBeLessThan(water + 0.2);
  }
});

it("the river's bridges are the small ones, and no bridge over the sea is", () => {
  const over = overRiver(city.rivers);
  const names = city.roads.filter(over).map((r) => city.streetNames[r[2]]);
  expect(names).toHaveLength(9);
  expect(names).toContain('River Road');
  expect(names).not.toContain('Long Bridge');
});
