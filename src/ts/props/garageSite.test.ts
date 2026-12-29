import { expect, test } from 'vitest';
import lowlight from '../../../data/lowlight/city.json';
import { GARAGE, VEHICLES } from '../config';
import { carBody, cityExtent, Obstacles } from '../drive/obstacles';
import { RoadFinder } from '../drive/roads';
import type { CityData } from '../types';
import { fromGarage, garageSite, garageStart, garageWalls, inView, onLot, toGarage } from './garageSite';

const city = lowlight as unknown as CityData;
const site = garageSite(city)!;

test('the garage stands off the road, on no building, its door towards it', () => {
  const finder = new RoadFinder(city.roads);
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) expect(finder.onRoad(...fromGarage(site, (x * GARAGE.width) / 2, (z * GARAGE.depth) / 2), 1)).toBe(false);
  expect(finder.onRoad(...fromGarage(site, 0, GARAGE.depth / 2 + site.apron + 1), 0)).toBe(true);
  const built = new Obstacles(city.blds.map((b) => b[1]), cityExtent(city.roads, 40));
  expect(built.free(site.x, site.z, 12)).toBe(true);
});

test('both vehicles fit in it at the start, and drive straight out', () => {
  const walls = new Obstacles(garageWalls(site), cityExtent(city.roads, 40));
  const { x, z, heading } = garageStart(site);
  for (const { handling } of Object.values(VEHICLES)) {
    const free = carBody(walls, handling.length, handling.width);
    for (let d = 0; d < 20; d += 0.5) expect(free(x + Math.cos(heading) * d, z + Math.sin(heading) * d, heading)).toBe(true);
    // but not back through the wall
    expect(free(x - Math.cos(heading) * 3, z - Math.sin(heading) * 3, heading)).toBe(false);
  }
});

test('its axes go there and back', () => {
  const [u, v] = toGarage(site, ...fromGarage(site, 2, -3));
  expect(u).toBeCloseTo(2);
  expect(v).toBeCloseTo(-3);
  expect(onLot(site, ...fromGarage(site, 0, GARAGE.depth / 2 + 3), 0)).toBe(true);
  expect(onLot(site, ...fromGarage(site, 0, -GARAGE.depth), 0)).toBe(false);
  expect(inView(site, ...fromGarage(site, 0, 60))).toBe(true);
  expect(inView(site, ...fromGarage(site, 0, -60))).toBe(false);
});

test('a city without its street has none', () => {
  expect(garageSite({ roads: [], streetNames: [] })).toBeNull();
});
