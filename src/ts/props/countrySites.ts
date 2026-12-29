import { COUNTRY } from '../config';
import type { CityData, Flat, Road } from '../types';
import { seeded } from './random';

// Where the countryside's things go along its roads (docs/design.md §5.3). Pure geometry from
// `city.json`, always the same for the same city, so it is tested on its own; country.ts draws it.

/** A point on a road's middle line: where, the unit vector to its right, and how far along the road. */
export interface Station {
  x: number;
  z: number;
  rx: number;
  rz: number;
  s: number;
}

/** A stretch of road in open country, with a station every meter or so. */
export interface Stretch {
  width: number;
  at: Station[];
}

/** A plant: where it stands and its height; `pick` (0…1) chooses its picture. */
export interface Plant {
  x: number;
  z: number;
  h: number;
  pick: number;
}

export interface Pole {
  x: number;
  z: number;
  /** The road's unit vector to the right there, along the crossarm. */
  rx: number;
  rz: number;
  /** Whether cables run on from the pole before this one. */
  joined: boolean;
}

export interface CountrySites {
  stretches: Stretch[];
  grass: Plant[];
  bushes: Plant[];
  /** Trees as in `city.json`: x, z pairs, and their species. */
  trees: Flat;
  treeKind: number[];
  poles: Pole[];
}

/** Distance from (x, z) to a closed ring, 0 inside. */
function toRing(x: number, z: number, f: Flat): number {
  let inside = false;
  let best = Infinity;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
    const [ax, az, bx, bz] = [f[j], f[j + 1], f[i], f[i + 1]];
    if (bz > z !== az > z && x < ((ax - bx) * (z - bz)) / (az - bz) + bx) inside = !inside;
    const [dx, dz] = [bx - ax, bz - az];
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return inside ? 0 : best;
}

/** The stretches of `road` out of every district, a station every `step` meters; none on a bridge. */
export function countryStretches(road: Road, districts: Flat[], step = 1): Stretch[] {
  const [width, f, , , , , , deck] = road;
  if (deck) return [];
  const out: Stretch[] = [];
  let run: Station[] = [];
  const close = () => {
    if (run.length > 20) out.push({ width, at: run });
    run = [];
  };
  let s = 0;
  let next = 0;
  for (let i = 0; i + 3 < f.length; i += 2) {
    const [dx, dz] = [f[i + 2] - f[i], f[i + 3] - f[i + 1]];
    const l = Math.hypot(dx, dz);
    if (!l) continue;
    for (; next <= s + l; next += step) {
      const t = (next - s) / l;
      const [x, z] = [f[i] + dx * t, f[i + 1] + dz * t];
      if (districts.some((d) => toRing(x, z, d) < COUNTRY.margin)) close();
      else run.push({ x, z, rx: -dz / l, rz: dx / l, s: next });
    }
    s += l;
  }
  close();
  return out;
}

/** Slow, smooth ups and downs over the land, 0…1: thick grass here, almost none there. */
export const patches = (x: number, z: number) =>
  0.5 + 0.25 * (Math.sin(x * 0.071 + 1.7 * Math.sin(z * 0.043)) + Math.sin(z * 0.089 + 1.3 * Math.sin(x * 0.057)));

/** The city's stretches of country road. */
export function countryRoads(city: Pick<CityData, 'roads' | 'streetNames' | 'districts'>): Stretch[] {
  const districts = (city.districts ?? []).map((d) => d[1]);
  return city.roads.filter((r) => COUNTRY.roads.includes(city.streetNames[r[2]])).flatMap((r) => countryStretches(r, districts));
}

/** How much the land at (x, z) is meadow, 0…1: all of it by the road, none from `COUNTRY.meadow.reach` m on, in patches. */
export function meadow(stretches: Stretch[]): (x: number, z: number) => number {
  const { reach } = COUNTRY.meadow;
  const cell = reach;
  const grid = new Map<string, Station[]>();
  const key = (x: number, z: number) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
  for (const { at } of stretches)
    for (let i = 0; i < at.length; i += 5) {
      const k = key(at[i].x, at[i].z);
      const list = grid.get(k);
      if (list) list.push(at[i]);
      else grid.set(k, [at[i]]);
    }
  return (x, z) => {
    let d = reach;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of grid.get(key(x + i * cell, z + j * cell)) ?? []) d = Math.min(d, Math.hypot(p.x - x, p.z - z));
    return (1 - d / reach) ** 0.7 * (0.65 + 0.35 * patches(x, z));
  };
}

/** `blocked`: where nothing may stand (a carriageway, water, a building). */
export function countrySites(city: Pick<CityData, 'roads' | 'streetNames' | 'districts'>, blocked: (x: number, z: number) => boolean): CountrySites {
  const random = seeded(20261229);
  const between = ([lo, hi]: [number, number]) => lo + random() * (hi - lo);
  const stretches = countryRoads(city);
  const out: CountrySites = { stretches, grass: [], bushes: [], trees: [], treeKind: [], poles: [] };
  const { grass, bushes, groves, poles } = COUNTRY;
  for (const { width, at } of stretches) {
    const beside = (p: Station, side: number, off: number): [number, number] => {
      const d = side * (width / 2 + off);
      return [p.x + p.rx * d, p.z + p.rz * d];
    };
    for (const p of at)
      for (const side of [-1, 1]) {
        for (let n = grass.perMeter + random(); n >= 1; n--) {
          // most of them by the road, fewer and fewer out into the field
          const off = grass.from + grass.reach * random() ** 2;
          const [x, z] = beside(p, side, off).map((v) => v + random() - 0.5);
          if (random() > 0.25 + 1.1 * patches(x, z) || blocked(x, z)) continue;
          out.grass.push({ x, z, h: between(grass.height) * (0.75 + 0.5 * patches(x, z)), pick: random() });
        }
        if (random() < 1 / bushes.every) {
          const [x, z] = beside(p, side, bushes.from + bushes.reach * random());
          if (!blocked(x, z)) out.bushes.push({ x, z, h: between(bushes.height), pick: random() });
        }
      }
    for (const side of [-1, 1])
      for (let s = between(groves.every) / 2; s < at.length; s += between(groves.every)) {
        const [cx, cz] = beside(at[Math.floor(s)], side, between(groves.off));
        for (let n = Math.round(between(groves.trees)); n > 0; n--) {
          const [a, r] = [random() * Math.PI * 2, Math.sqrt(random()) * groves.radius];
          const [x, z] = [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
          const kind = groves.species[Math.floor(random() * groves.species.length)];
          if (blocked(x, z)) continue;
          out.trees.push(x, z);
          out.treeKind.push(kind);
        }
      }
    let last = false;
    for (let s = 6; s < at.length; s += poles.every) {
      const p = at[s];
      const [x, z] = beside(p, -1, poles.off);
      const free = !blocked(x, z);
      if (free) out.poles.push({ x, z, rx: p.rx, rz: p.rz, joined: last });
      last = free;
    }
  }
  return out;
}
