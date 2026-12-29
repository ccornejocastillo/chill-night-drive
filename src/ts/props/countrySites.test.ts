import { expect, test } from 'vitest';
import lowlight from '../../../data/lowlight/city.json';
import { COUNTRY } from '../config';
import { RoadFinder } from '../drive/roads';
import type { CityData, Road } from '../types';
import { countrySites, countryStretches, fieldPlants, openCountry, roadsideGrass, stationsByTile } from './countrySites';

const city = lowlight as unknown as CityData;
const finder = new RoadFinder(city.roads);
const sites = countrySites(city, (x, z) => finder.onRoad(x, z, 0.5));

test('a road is country only out of the districts, and never on a bridge', () => {
  const road: Road = [8, [0, 0, 300, 0], 0, 2, 0, 1, 50, 0];
  const town = [100, -50, 200, -50, 200, 50, 100, 50];
  const runs = countryStretches(road, [town]);
  expect(runs.length).toBe(2);
  expect(runs[0].at[runs[0].at.length - 1].x).toBeLessThan(100 - COUNTRY.margin + 1);
  expect(runs[1].at[0].x).toBeGreaterThan(200 + COUNTRY.margin - 1);
  // to the right of a road going east is south (+z)
  expect(runs[0].at[0].rz).toBeCloseTo(1);
  expect(countryStretches([8, [0, 0, 300, 0], 0, 2, 0, 1, 50, 1], [])).toEqual([]);
});

test('Lowlight has its countryside, the same every time', () => {
  expect(sites.stretches.reduce((m, s) => m + s.at.length, 0)).toBeGreaterThan(18000);
  expect(new Set(sites.stretches.map((s) => s.name))).toEqual(new Set(Object.keys(COUNTRY.roads)));
  expect(sites.trees.length / 2).toBeGreaterThan(60);
  expect(sites.treeKind.length).toBe(sites.trees.length / 2);
  expect(countrySites(city, (x, z) => finder.onRoad(x, z, 0.5))).toEqual(sites);
});

test('nothing stands on a street', () => {
  for (const p of [...sites.bushes, ...sites.poles]) if (finder.onRoad(p.x, p.z, 0.4)) throw new Error(`on a street at ${p.x}, ${p.z}`);
  for (let i = 0; i < sites.trees.length; i += 2) expect(finder.onRoad(sites.trees[i], sites.trees[i + 1], 0.4)).toBe(false);
});

test('the grass along a road is thick, off the street, and the same every time', () => {
  const [key, stations] = [...stationsByTile(sites.stretches)].sort((a, b) => b[1].length - a[1].length)[0];
  const [i, j] = key.split(',').map(Number);
  const blocked = (x: number, z: number) => finder.onRoad(x, z, 0.5);
  const grass = roadsideGrass(i, j, stations, blocked);
  expect(grass.length).toBeGreaterThan(stations.length * 5);
  for (const p of grass) expect(finder.onRoad(p.x, p.z, 0.4)).toBe(false);
  expect(roadsideGrass(i, j, stations, blocked)).toEqual(grass);
});

test('cables join poles one span apart', () => {
  sites.poles.forEach((p, i) => {
    if (!p.joined) return;
    const q = sites.poles[i - 1];
    expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(COUNTRY.poles.every + 4);
  });
  expect(sites.poles.filter((p) => p.joined).length).toBeGreaterThan(20);
});

test('the open country starts past the districts', () => {
  const open = openCountry({ districts: [['Town', [0, 0, 100, 0, 100, 100, 0, 100]]], parks: [], beach: [] });
  expect(open(50, 50)).toBe(0);
  expect(open(100 + COUNTRY.field.fade / 2, 50)).toBeCloseTo(0.5);
  expect(open(400, 50)).toBe(1);
});

test('a tile of field always gets the same plants, inside it and off what is taken', () => {
  const { tile } = COUNTRY.field;
  const { grass, bushes } = fieldPlants(-3, 7, () => 1, (x) => x > -2.5 * tile);
  expect(grass.length).toBeGreaterThan(100);
  expect(bushes.length).toBeGreaterThan(0);
  for (const p of [...grass, ...bushes]) {
    expect(p.x >= -3 * tile && p.x <= -2.5 * tile).toBe(true);
    expect(p.z >= 7 * tile && p.z <= 8 * tile).toBe(true);
  }
  expect(fieldPlants(-3, 7, () => 1, (x) => x > -2.5 * tile).grass).toEqual(grass);
  expect(fieldPlants(-3, 7, () => 0, () => false).grass).toEqual([]);
});
