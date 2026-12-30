import { describe, expect, it, test } from 'vitest';
import lowlight from '../../../data/lowlight/city.json';
import { Terrain } from '../city/terrain';
import { DRIVE, PIERS, TRACKS } from '../config';
import { cityExtent, Obstacles } from '../drive/obstacles';
import { RoadFinder } from '../drive/roads';
import type { CityData, Road } from '../types';
import { pierSite, pierSpec } from './pierSite';
import { clearing, driveway, inClearingView, signAt } from './trackSites';

const city = lowlight as unknown as CityData;
const terrain = Terrain.from(city.terrain);
const ground = (x: number, z: number) => terrain.height(x, z);
const tracks = city.tracks!;
const roads = new RoadFinder(city.roads);

describe("the city's tracks", () => {
  it('start at the edge of a road and stay off it', () => {
    for (const [, , f] of tracks) {
      expect(roads.distance(f[0], f[1], 10)).toBeLessThan(0.3);
      for (let i = 6; i < f.length; i += 2) expect(roads.onRoad(f[i], f[i + 1], 0)).toBe(false);
    }
  });

  it('are never too steep to drive', () => {
    for (const [name, , f] of tracks)
      for (let i = 0; i + 3 < f.length; i += 2) expect(Math.abs(ground(f[i + 2], f[i + 3]) - ground(f[i], f[i + 1])) / Math.hypot(f[i + 2] - f[i], f[i + 3] - f[i + 1]), name).toBeLessThan(DRIVE.steep);
  });

  it('go through no building', () => {
    const built = new Obstacles(city.blds.map((b) => b[1]), cityExtent(city.roads, 40));
    for (const [name, , f] of tracks) for (let i = 0; i < f.length; i += 2) expect(built.free(f[i], f[i + 1], 1.5), name).toBe(true);
  });

  it('lead to the piers that are off the streets', () => {
    for (const [name, cove] of [['South Cove Pier', 'South Cove'], ['North Cove Lookout', 'North Cove']]) {
      const f = tracks.find((t) => t[0] === name)![2];
      const foot = city.foot.find((p) => pierSpec(p, city.places) === PIERS.coves[cove])!;
      const site = pierSite(foot, PIERS.coves[cove], ground, ground);
      expect(Math.hypot(f[f.length - 2] - site.x, f[f.length - 1] - site.z)).toBeLessThan(2);
    }
  });

  it('have their signs beside them, off the road', () => {
    for (const t of tracks) {
      const { x, z } = signAt(t);
      expect(roads.onRoad(x, z, 0.2)).toBe(false);
      expect(new RoadFinder([[t[1], t[2], 0, 1, 0, 0, 0, 0] as Road]).onRoad(x, z, 0.5)).toBe(false);
    }
  });
});

test('the clearing over the crater lake looks at it', () => {
  const track = tracks.find((t) => t[0] === 'Crater Lake')!;
  const [, lx, lz] = city.places!.find((p) => p[0] === 'Crater Lake')!;
  const c = clearing(track)!;
  expect((lx - c.x) * c.ux + (lz - c.z) * c.uz).toBeGreaterThan(0.8 * Math.hypot(lx - c.x, lz - c.z));
  expect(inClearingView(track, c.x + c.ux * 20, c.z + c.uz * 20)).toBe(true);
  expect(inClearingView(track, c.x - c.ux * 20, c.z - c.uz * 20)).toBe(false);
});

describe('driveway', () => {
  const road = new RoadFinder([[8, [-100, 0, 100, 0], 0, 2, 0, 0, 50, 0]]);
  const toRoad = (x: number, z: number) => road.edge(x, z, TRACKS.drive.far + 10);
  const door = { x: 0, z: -20, ux: 0, uz: 1 };

  it("goes from the road's edge to the door", () => {
    const { flat } = driveway(door, toRoad, () => 0, () => true)!;
    expect(flat.slice(0, 2)).toEqual([0, -4]);
    expect(flat.slice(-2)).toEqual([0, -20]);
  });

  it('is not made over a steep bank, through something, or where the road is at the door', () => {
    expect(driveway(door, toRoad, (_, z) => z * 0.5, () => true)).toBeNull();
    expect(driveway(door, toRoad, () => 0, (_, z) => z < -14)).toBeNull();
    expect(driveway({ ...door, z: -6 }, toRoad, () => 0, () => true)).toBeNull();
  });
});
