import { describe, expect, it } from 'vitest';
import lowlight from '../../../data/lowlight/city.json';
import { ELEVATED } from '../types';
import { Terrain } from '../city/terrain';
import { RAILWAY } from '../config';
import { RoadFinder } from '../drive/roads';
import { RAIL } from '../gen/rails';
import type { CityData, Rail, Road } from '../types';
import { type Level, levels, masts, reach, stations, warnings } from './railwaySite';

const city = lowlight as unknown as CityData;
const terrain = Terrain.from(city.terrain);
const rails = city.rails!;
const line = new RoadFinder(rails.map(([, f]): Road => [0, f, 0, 1, 0, 0, 0, 0]));

describe('the Coast Line', () => {
  it('is never steeper than a train can climb', () => {
    for (const [, f, ys] of rails)
      for (let i = 0; i + 1 < ys.length; i++) {
        const l = Math.hypot(f[i * 2 + 2] - f[i * 2], f[i * 2 + 3] - f[i * 2 + 1]);
        // (heights are written to the centimeter)
        expect(Math.abs(ys[i + 1] - ys[i])).toBeLessThan(RAIL.grade * l + 0.02);
      }
  });

  it('meets each street it crosses at its height', () => {
    expect(city.railCross!.length).toBeGreaterThan(5);
    for (const [x, z, , road] of city.railCross!) {
      const at = (f: number[], ys: number[]) => {
        const k = ys.findIndex((_, i) => Math.hypot(f[i * 2] - x, f[i * 2 + 1] - z) < 0.2);
        return k < 0 ? NaN : ys[k];
      };
      const [, f, ys] = rails.find((r) => !Number.isNaN(at(r[1], r[2])))!;
      expect(Math.abs(at(f, ys) - at(city.roads[road][1], city.roadY![road] as number[]))).toBeLessThan(0.05);
    }
  });

  it('crosses no street without a level crossing', () => {
    const all = city.railCross!.map((c) => c[3]);
    for (const [i, r] of city.roads.entries()) {
      if (r[7] === ELEVATED || all.includes(i)) continue;
      for (let k = 0; k < r[1].length; k += 2) expect(line.distance(r[1][k], r[1][k + 1], 10)).toBeGreaterThan(r[0] / 2);
    }
  });

  it('has no building or tree in its way', () => {
    for (const b of city.blds) for (let i = 0; i < b[1].length; i += 2) expect(line.distance(b[1][i], b[1][i + 1], 10)).toBeGreaterThan(RAIL.building - 0.2);
    for (let i = 0; i < city.trees.length; i += 2) expect(line.distance(city.trees[i], city.trees[i + 1], 10)).toBeGreaterThan(RAIL.tree - 0.2);
  });

  it('has the ground under its sleepers', () => {
    for (const r of rails)
      for (const p of stations(r, RAILWAY.bed.step)) for (const d of [-1.3, 0, 1.3]) expect(terrain.height(p.x - p.uz * d, p.z + p.ux * d)).toBeLessThan(p.y);
  });

  it('has its masts out of the streets', () => {
    const roads = new RoadFinder(city.roads);
    const list = masts(stations(rails[0], RAILWAY.bed.step), (x, z) => roads.onRoad(x, z, 1.6));
    expect(list.length).toBeGreaterThan(200);
    for (const m of list) expect(roads.onRoad(m.x, m.z, 1.5)).toBe(false);
  });

  it('is crossed by the dirt tracks to the piers and the beach', () => {
    expect(levels(city).filter((l) => l.street === null)).toHaveLength(3);
  });
});

describe('masts', () => {
  const straight: Rail = ['', [0, 0, 400, 0], [0, 0]];

  it('stand apart on a straight, on the right', () => {
    const list = masts(stations(straight, 1), () => false);
    expect(list[1].x - list[0].x).toBeCloseTo(RAILWAY.mast.every, 0);
    expect(list[0].z).toBeCloseTo(RAILWAY.mast.off);
  });

  it('stand closer in a bend, so the wire stays over the track', () => {
    const f = Array.from({ length: 60 }, (_, i) => [120 * Math.sin(i / 40), 120 * Math.cos(i / 40)]).flat();
    const list = masts(stations(['', f, f.slice(0, 60)], 1), () => false);
    for (let i = 0; i + 2 < list.length; i++) expect(Math.hypot(list[i + 1].x - list[i].x, list[i + 1].z - list[i].z)).toBeLessThan(26);
  });

  it('leave a street free', () => {
    for (const m of masts(stations(straight, 1), (x) => x > 40 && x < 60)) expect(m.x > 40 && m.x < 60).toBe(false);
  });
});

describe('a level crossing', () => {
  const at = (deg: number): Level => {
    const a = (deg * Math.PI) / 180;
    return { x: 0, z: 0, ux: 1, uz: 0, vx: Math.cos(a), vz: Math.sin(a), half: 4, street: 0 };
  };

  it('is as wide as the street, longer where it is oblique', () => {
    expect(reach(at(90), 1, 0)[0]).toBeCloseTo(-4);
    const [from, to] = reach(at(45), 0, 0);
    expect(to - from).toBeCloseTo(8 * Math.SQRT2);
    // (it follows the street across the line)
    expect(reach(at(45), 1, 0)[0] - from).toBeCloseTo(1);
  });

  it('has its warnings on the right, clear of the line, facing who comes', () => {
    for (const deg of [90, 50, 130, 270])
      for (const w of warnings(at(deg))) {
        expect(Math.abs(w.z)).toBeGreaterThan(RAILWAY.warning.back - 0.01);
        // d, the way of who comes, is against the board's; to the right of d
        const [dx, dz] = [-w.nx, -w.nz];
        expect(-dz * w.x + dx * w.z).toBeCloseTo(4 + RAILWAY.warning.aside);
        expect(dx * w.x + dz * w.z).toBeLessThan(0);
      }
  });
});
