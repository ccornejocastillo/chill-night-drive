import { expect, test } from 'vitest';
import lowlight from '../../../data/lowlight/city.json';
import { SHOPHOUSES } from '../config';
import { RoadFinder } from '../drive/roads';
import type { CityData, Flat } from '../types';
import { FRONTS, type FrontKind, type Panel, ShophouseFacades, shophouseGeometry, shopWindows } from './shophouse';
import { tiers } from './massing';

const city = lowlight as unknown as CityData;
const shophouses = city.blds.filter((b) => b[2] === 4);
const kindOf = (front: number) => (Object.keys(FRONTS) as FrontKind[]).find((k) => front >= FRONTS[k][0] && front < FRONTS[k][0] + FRONTS[k][1])!;

/** The neon district laid out as the game does it, on flat land. */
function district() {
  const roads = new RoadFinder(city.roads);
  const onStreet = (x: number, z: number) => roads.onRoad(x, z, SHOPHOUSES.street);
  const facades = new ShophouseFacades(onStreet, () => 0);
  return shophouses.map(([h, flat]) => facades.layout(tiers(h, flat), 0, 0));
}
const middle = ({ a, b }: Panel) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

test('the neon district is a mix: most buildings have an open shop, not all', () => {
  const count: Record<string, number> = {};
  let [facing, open] = [0, 0];
  for (const panels of district()) {
    const kinds = panels.flatMap((p) => (p.front === null ? [] : [kindOf(p.front)]));
    for (const k of kinds) count[k] = (count[k] ?? 0) + 1;
    if (kinds.every((k) => k === 'back')) continue;
    facing++;
    if (kinds.includes('shop')) open++;
  }
  expect(facing).toBeGreaterThan(200);
  expect(open / facing).toBeGreaterThan(0.5);
  expect(open / facing).toBeLessThan(0.95);
  for (const k of ['shop', 'shutter', 'entrance', 'wall', 'back']) expect(count[k]).toBeGreaterThan(5);
});

test('the same shop does not show twice on a stretch of street', () => {
  const shops = district().flat().filter((p) => p.front !== null && kindOf(p.front) === 'shop');
  let near = 0;
  shops.forEach((p, i) => {
    for (const q of shops.slice(i + 1)) {
      const [[x, z], [u, v]] = [middle(p), middle(q)];
      if (p.front === q.front && Math.hypot(x - u, z - v) < 30) near++;
    }
  });
  expect(near).toBe(0);
});

test('the fronts fill the walls that face a street, and only those', () => {
  const flat: Flat = [0, 0, 12, 0, 12, 15, 0, 15];
  // the street runs along z < 0
  const panels = new ShophouseFacades((_x, z) => z < 0, () => 0).layout(tiers(20, flat), -0.5, 0);
  const street = panels.filter((p) => p.front !== null && middle(p)[1] === 0);
  expect(street.reduce((w, p) => w + Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]), 0)).toBeCloseTo(12);
  for (const p of street) {
    expect(kindOf(p.front!)).not.toBe('back');
    // seen from the street (looking +z), left is +x: the words on the signs read the right way
    expect(p.a[0]).toBeGreaterThan(p.b[0]);
    expect(p.u[0]).toBeLessThan(p.u[1]);
  }
  for (const p of panels) if (p.front !== null && middle(p)[1] > 0) expect(kindOf(p.front)).toBe('back');
});

test('only open shops shine on the street, each from the middle of its front', () => {
  const flat: Flat = [0, 0, 12, 0, 12, 15, 0, 15];
  const panels = new ShophouseFacades((_x, z) => z < 0, () => 0).layout(tiers(20, flat), -0.5, 0);
  const shops = panels.filter((p) => p.front !== null && kindOf(p.front) === 'shop');
  const windows = shopWindows(panels);
  expect(windows.map((w) => w.front)).toEqual(shops.map((p) => p.front));
  windows.forEach((w, i) => {
    expect([w.x, w.z]).toEqual(middle(shops[i]));
    // out to the street, along z < 0
    expect(w.out[0]).toBeCloseTo(0);
    expect(w.out[1]).toBeCloseTo(-1);
  });
  expect(district().flatMap(shopWindows).length).toBeGreaterThan(200);
});

test('a building always looks the same, and its walls and roof face outwards', () => {
  const lay = () => new ShophouseFacades(() => true, () => 0).layout(tiers(32, shophouses[0][1]), -0.5, 0);
  expect(lay()).toEqual(lay());
  const flat: Flat = [0, 0, 0, 15, 12, 15, 12, 0];
  for (const ring of [flat, [0, 0, 12, 0, 12, 15, 0, 15]]) {
    const parts = tiers(20, ring);
    const geo = shophouseGeometry(new ShophouseFacades(() => true, () => 0).layout(parts, 0, 0), parts, 0);
    const [p, n, uv] = [geo.getAttribute('position'), geo.getAttribute('normal'), geo.getAttribute('uv')];
    for (let i = 0; i < p.count; i++) {
      const up = n.getY(i) > 0.5;
      if (!up) expect(n.getX(i) * (p.getX(i) - 6) + n.getZ(i) * (p.getZ(i) - 7.5)).toBeGreaterThan(0);
      for (const t of [uv.getX(i), uv.getY(i)]) {
        expect(t).toBeGreaterThanOrEqual(0);
        expect(t).toBeLessThanOrEqual(1);
      }
    }
  }
});
