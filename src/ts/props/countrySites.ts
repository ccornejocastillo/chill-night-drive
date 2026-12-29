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
function countryRoads(city: Pick<CityData, 'roads' | 'streetNames' | 'districts'>): Stretch[] {
  const districts = (city.districts ?? []).map((d) => d[1]);
  return city.roads.filter((r) => COUNTRY.roads.includes(city.streetNames[r[2]])).flatMap((r) => countryStretches(r, districts));
}

/** How much (x, z) is open country, 0…1: none of it in a district or on a beach, all of it from `COUNTRY.field.fade` m past them on. */
export function openCountry(city: Pick<CityData, 'districts' | 'parks' | 'beach'>): (x: number, z: number) => number {
  const { fade, park } = COUNTRY.field;
  const area = (f: Flat) => Math.abs(f.reduce((sum, v, i) => (i % 2 ? sum : sum + v * f[(i + 3) % f.length] - f[(i + 2) % f.length] * f[i + 1]), 0)) / 2;
  const closed = [
    ...(city.districts ?? []).map((d) => ({ f: d[1], margin: 0 })),
    ...city.beach.map((f) => ({ f, margin: 4 })),
    ...city.parks.map(([, f]) => ({ f, margin: 0 })).filter(({ f }) => area(f) < park),
  ].map(({ f, margin }) => {
    const [xs, zs] = [f.filter((_, i) => i % 2 === 0), f.filter((_, i) => i % 2)];
    return { f, margin, x0: Math.min(...xs) - fade, x1: Math.max(...xs) + fade, z0: Math.min(...zs) - fade, z1: Math.max(...zs) + fade };
  });
  return (x, z) => {
    let open = 1;
    for (const c of closed) {
      if (x < c.x0 || x > c.x1 || z < c.z0 || z > c.z1) continue;
      open = Math.min(open, Math.max(0, toRing(x, z, c.f) - c.margin) / fade);
    }
    return Math.min(1, open);
  };
}

/** The plants of the tile (`i`, `j`) of open country, always the same ones. `open`, 0…1: how much of it is country. */
export function fieldPlants(i: number, j: number, open: (x: number, z: number) => number, blocked: (x: number, z: number) => boolean): { grass: Plant[]; bushes: Plant[] } {
  const { tile, density, bushes, height } = COUNTRY.field;
  const random = seeded((Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 0);
  const out: { grass: Plant[]; bushes: Plant[] } = { grass: [], bushes: [] };
  for (let n = Math.round(density * tile * tile); n > 0; n--) {
    const [x, z, keep, h, pick, kind] = [(i + random()) * tile, (j + random()) * tile, random(), random(), random(), random()];
    const thick = patches(x, z);
    if (keep > (0.35 + 0.65 * thick) * open(x, z) || blocked(x, z)) continue;
    if (kind < bushes) out.bushes.push({ x, z, h: COUNTRY.bushes.height[0] + h * (COUNTRY.bushes.height[1] - COUNTRY.bushes.height[0]), pick });
    else out.grass.push({ x, z, h: (height[0] + h * (height[1] - height[0])) * (0.75 + 0.5 * thick), pick });
  }
  return out;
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
