import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CityData, Road } from '../types';
import { Planner } from './planner';
import type { Route } from './route';

/** A main two-way road through `points`, named streetNames[name]. */
const road = (points: number[], name: number): Road => [12, points, name, 2, 0, 1, 50, 0];

const city = (roads: Road[], streetNames: string[]): CityData => ({
  route: [],
  names: [],
  routeRoad: [],
  roads,
  streetNames,
  foot: [],
  walks: [],
  blds: [],
  parks: [],
  water: [],
  beach: [],
  rivers: [],
  trees: [],
  treeKind: [],
  signals: [],
  cross: [],
  pois: [],
  lamps: [],
});

/**
 * A 3 km square grid of named avenues every 200 m, with a vertex every 50 m (crossings included),
 * like OSM streets, whose polylines have many vertices.
 */
function grid(): CityData {
  const roads: Road[] = [];
  const names: string[] = [];
  for (let k = 0; k <= 15; k++) {
    const line: number[] = [];
    const col: number[] = [];
    for (let j = 0; j <= 60; j++) {
      line.push(j * 50, k * 200);
      col.push(k * 200, j * 50);
    }
    roads.push(road(line, names.push(`Calle ${k}`) - 1), road(col, names.push(`Avenida ${k}`) - 1));
  }
  return city(roads, names);
}

/** Where the car is on `r`, for messages. */
const a0 = (r: Route, s: number) => `${r.at(s).x.toFixed(0)}, ${r.at(s).y.toFixed(0)}`;

/** Every street name along the route, sampled every 2 m, in order, without repeats. */
function namesAlong(r: Route): string[] {
  const out: string[] = [];
  for (let s = 0; s < r.length; s += 2) if (out[out.length - 1] !== r.nameAt(s)) out.push(r.nameAt(s));
  return out;
}

// the planner picks among candidates at random: seed it, so a failure can be replayed
let random: () => number;
beforeEach(() => {
  random = Math.random;
  let x = 99;
  Math.random = () => ((x = (x * 16807) % 2147483647) / 2147483647);
});
afterEach(() => {
  Math.random = random;
});

describe('Planner', () => {
  const data = grid();

  it('the first route runs on the streets, far enough to drive a while', () => {
    const r = new Planner(data).first();
    if (!r) throw new Error('no first route');
    expect(r.length).toBeGreaterThan(800);
    for (let s = 0; s < r.length; s += 10) {
      const p = r.at(s);
      // within the grid, and near a street line (corners are smoothed by a few meters)
      expect(p.x > -10 && p.x < 3010 && p.y > -10 && p.y < 3010).toBe(true);
      const off = Math.min(Math.abs(p.x - Math.round(p.x / 200) * 200), Math.abs(p.y - Math.round(p.y / 200) * 200));
      expect(off < 15).toBe(true);
    }
  });

  it('the next route starts exactly where the car is, going the same way, so it swaps in without a jump', () => {
    const planner = new Planner(data);
    let r = planner.first();
    for (let k = 0; k < 8 && r; k++) {
      const s = r.length * 0.6;
      const next = planner.next(r, s);
      if (!next) throw new Error(`no next route from (${a0(r, s)})`);
      const [a, b] = [r.at(s), next.at(0)];
      expect(Math.hypot(a.x - b.x, a.y - b.y) < 0.01).toBe(true);
      expect(Math.cos(next.heading(1) - r.heading(s))).toBeGreaterThan(0.9);
      r = next;
    }
  });

  it('names the streets it drives: known names, one per stretch', () => {
    const planner = new Planner(data);
    const first = planner.first();
    const r = first && planner.next(first, 50);
    if (!r) throw new Error('no route');
    const names = namesAlong(r);
    expect(names.length).toBeGreaterThan(1);
    for (const n of names) expect(data.streetNames.includes(n)).toBe(true);
  });

  it('gives up (null) when there is no intersection ahead', () => {
    const lone = city([road([0, 0, 1000, 0, 2000, 0], 0)], ['Lone']);
    const planner = new Planner(lone);
    const r = planner.first();
    expect(r === null || planner.next(r, 0) === null).toBe(true);
  });

  it('from a car anywhere, starts on the nearest street going the car’s way', () => {
    const planner = new Planner(data);
    // in the middle of a block on Calle 3 (z = 600), 3 m off it, heading east
    const r = planner.from(510, 603, 0);
    if (!r) throw new Error('no route');
    let near = Infinity;
    let at = 0;
    for (let s = 0; s < 200; s++) {
      const p = r.at(s);
      const d = Math.hypot(p.x - 510, p.y - 603);
      if (d < near) [near, at] = [d, s];
    }
    expect(near < 6).toBe(true);
    expect(Math.cos(r.heading(at))).toBeGreaterThan(0.9);
  });
});
