import { describe, expect, it, test } from 'vitest';
import lowlight from '../../../data/lowlight/city.json';
import { Terrain } from '../city/terrain';
import { CAR, MOTORCYCLE, PIERS } from '../config';
import { carBody, Obstacles } from '../drive/obstacles';
import type { Boat, CityData, Foot } from '../types';
import { deckAt, fromPier, gatePosts, isWooden, moored, onPier, pierSite, pierWalls, toPier } from './pierSite';

const city = lowlight as unknown as CityData;
const terrain = Terrain.from(city.terrain);
const foot = city.foot.find((f) => isWooden(f, city.places))!;
const site = pierSite(foot, () => 5.5, (x, z) => terrain.height(x, z));

test('West Cove has its wooden pier, and only the coves listed have one', () => {
  expect(foot).toBeDefined();
  expect(city.foot.filter((f) => isWooden(f, city.places)).length).toBe(PIERS.coves.length);
});

test('its axes go there and back', () => {
  const [u, v] = toPier(site, ...fromPier(site, 1.2, 34));
  expect(u).toBeCloseTo(1.2);
  expect(v).toBeCloseTo(34);
});

describe('the deck', () => {
  it('comes down from the street to its height over the water, no steeper than its grade', () => {
    expect(deckAt(site, 0)).toBe(5.5);
    expect(deckAt(site, site.length)).toBeCloseTo(PIERS.deck);
    for (let s = 1; s < site.length; s++) expect(Math.abs(deckAt(site, s) - deckAt(site, s - 1))).toBeLessThan(PIERS.grade + 0.15);
  });

  it('never sinks into the ground', () => {
    for (let s = 1; s < site.length; s++) expect(deckAt(site, s)).toBeGreaterThan(terrain.height(...fromPier(site, 0, s)));
  });
});

describe('who may go out on it', () => {
  // water all around, open only on the pier
  const sea = [fromPier(site, -60, -20), fromPier(site, 60, -20), fromPier(site, 60, 150), fromPier(site, -60, 150)].flat();
  const o = new Obstacles(pierWalls(site), { minX: -1e5, maxX: 1e5, minZ: -1e5, maxZ: 1e5 }, undefined, [sea], (x, z) => onPier(site, x, z, 0.1) || toPier(site, x, z)[1] < 0);
  o.addPoints(gatePosts(site), PIERS.gate.post);
  const heading = Math.atan2(site.fz, site.fx);
  const goesOut = (length: number, width: number) => {
    const free = carBody(o, length, width);
    for (let s = -4; s < site.length - 3; s += 0.2) {
      const [x, z] = fromPier(site, 0, s);
      if (!free(x, z, heading)) return false;
    }
    return true;
  };

  it('lets the motorcycle ride to the end, and stops the car at the posts', () => {
    expect(goesOut(MOTORCYCLE.length, MOTORCYCLE.width)).toBe(true);
    expect(goesOut(CAR.length, CAR.width)).toBe(false);
  });

  it('keeps the motorcycle out of the water and out of the hut', () => {
    const free = carBody(o, MOTORCYCLE.length, MOTORCYCLE.width);
    expect(free(...fromPier(site, 1.7, 40), heading)).toBe(false);
    expect(free(...fromPier(site, 0, site.length), heading)).toBe(false);
    expect(free(...fromPier(site, PIERS.hut.side, site.length - 4), heading)).toBe(false);
  });
});

test('boats lie off its ropes, and none under the platform', () => {
  const at = (u: number, v: number): Boat => [...fromPier(site, u, v), 0, 8];
  const near = moored(site, at(2, 40))!;
  expect(toPier(site, near[0], near[1])[0]).toBeGreaterThan(PIERS.width / 2 + 8 * 0.17);
  expect(moored(site, at(3, site.length - 3))).toBeNull();
  const far = at(30, 40);
  expect(moored(site, far)).toBe(far);
});

test('a footbridge elsewhere stays a footbridge', () => {
  const bridge: Foot = [3, [0, 0, 50, 0], 1, 0];
  expect(isWooden(bridge, city.places)).toBe(false);
});
