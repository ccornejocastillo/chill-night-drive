import { describe, expect, it, test } from 'vitest';
import lowlight from '../../../data/lowlight/city.json';
import { Terrain } from '../city/terrain';
import { CAR, MOTORCYCLE, PIERS } from '../config';
import { carBody, Obstacles } from '../drive/obstacles';
import type { Boat, CityData, Foot } from '../types';
import { deckAt, fromPier, gatePosts, moored, onPier, pierSite, pierSpec, pierWalls, platform, toPier } from './pierSite';

const city = lowlight as unknown as CityData;
const terrain = Terrain.from(city.terrain);
const ground = (x: number, z: number) => terrain.height(x, z);
/** The pier of a cove, from a street or a field at the ground's height, or at `start`. */
const pier = (cove: string, start?: number) => {
  const foot = city.foot.find((f) => pierSpec(f, city.places) === PIERS.coves[cove])!;
  return pierSite(foot, PIERS.coves[cove], (x, z) => start ?? ground(x, z), ground);
};
const site = pier('West Cove', 5.5);

test('every cove has its wooden pier', () => {
  expect(city.foot.filter((f) => pierSpec(f, city.places)).length).toBe(Object.keys(PIERS.coves).length);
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

describe('the pier on the cliff', () => {
  const north = pier('North Cove');
  const { from, to, half } = platform(north);

  it('has a level lookout over the ground, and stairs down to the water', () => {
    expect(deckAt(north, from + 1)).toBeCloseTo(deckAt(north, to));
    expect(deckAt(north, to)).toBeGreaterThan(20);
    expect(deckAt(north, north.length)).toBeCloseTo(PIERS.deck);
    // the whole platform at its foot is down
    expect(deckAt(north, north.length - north.spec.head.length)).toBeCloseTo(PIERS.deck);
    for (let s = from + 1; s < north.length; s += 0.5) expect(deckAt(north, s)).toBeGreaterThan(terrain.height(...fromPier(north, 0, s)));
  });

  it('keeps the motorcycle on the lookout', () => {
    const o = new Obstacles(pierWalls(north), { minX: -1e5, maxX: 1e5, minZ: -1e5, maxZ: 1e5 });
    const free = carBody(o, MOTORCYCLE.length, MOTORCYCLE.width);
    const heading = Math.atan2(north.fz, north.fx);
    expect(free(...fromPier(north, 0, (from + to) / 2), heading)).toBe(true);
    expect(free(...fromPier(north, 0, to), heading)).toBe(false);
    expect(free(...fromPier(north, half, (from + to) / 2), heading)).toBe(false);
  });
});

test('boats lie off its ropes, and none under the platform', () => {
  const at = (u: number, v: number): Boat => [...fromPier(site, u, v), 0, 8];
  const near = moored(site, at(2, 40))!;
  expect(toPier(site, near[0], near[1])[0]).toBeGreaterThan(site.spec.width / 2 + 8 * 0.17);
  expect(moored(site, at(3, site.length - 3))).toBeNull();
  const far = at(30, 40);
  expect(moored(site, far)).toBe(far);
});

test('a footbridge elsewhere stays a footbridge', () => {
  const bridge: Foot = [3, [0, 0, 50, 0], 1, 0];
  expect(pierSpec(bridge, city.places)).toBeNull();
});
