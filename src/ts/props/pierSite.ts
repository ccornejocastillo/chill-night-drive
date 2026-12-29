import type { Height } from '../city/drape';
import { PIERS } from '../config';
import type { Boat, CityData, Flat, Foot } from '../types';

// Where a wooden pier is and what of it one can stand on or bump into (docs/design.md §5.7). Pure geometry, tested
// on its own; pier.ts draws it. A pier's axes: x to the right of who walks out, z along it from the shore.

/** A pier's place: where it starts, the way it goes out (a unit vector), its length and its deck's height every `STEP` m. */
export interface PierSite {
  x: number;
  z: number;
  fx: number;
  fz: number;
  length: number;
  ys: number[];
}

/** The deck's height is worked out at points this far apart, m. */
const STEP = 2;

/** Whether a footpath is a pier of wood: a footbridge that ends at one of `PIERS.coves`. */
export function isWooden([, f, bridge]: Foot, places: CityData['places']): boolean {
  const [x, z] = [f[f.length - 2], f[f.length - 1]];
  return bridge === 1 && (places ?? []).some(([name, px, pz, kind]) => kind === 'cove' && PIERS.coves.includes(name) && Math.hypot(px - x, pz - z) < 2);
}

/** Lays a pier from the street, whose height `street` gives, down to its deck over the water; it never sinks into the ground. */
export function pierSite([, f]: Foot, street: Height, ground: Height): PierSite {
  const [x, z, ex, ez] = [f[0], f[1], f[f.length - 2], f[f.length - 1]];
  const length = Math.hypot(ex - x, ez - z);
  const [fx, fz] = [(ex - x) / length, (ez - z) / length];
  const ys: number[] = [];
  for (let s = 0; s < length + STEP; s += STEP) {
    // the highest ground under the walkway's width, and a little ahead
    let land = -Infinity;
    for (const along of [s - 1, s, s + 1]) for (const across of [-1, 0, 1]) land = Math.max(land, ground(x + fx * along + fz * across * 1.6, z + fz * along - fx * across * 1.6));
    const from = s === 0 ? street(x, z) : ys[ys.length - 1] - PIERS.grade * STEP;
    ys.push(s === 0 ? from : Math.max(PIERS.deck, land + 0.12, from));
  }
  return { x, z, fx, fz, length, ys };
}

/** A point of a pier's axes, in the city. */
export const fromPier = (s: PierSite, x: number, z: number): [number, number] => [s.x + s.fz * x + s.fx * z, s.z - s.fx * x + s.fz * z];

/** The city's point (x, z) on the pier's axes. */
export function toPier(s: PierSite, x: number, z: number): [x: number, z: number] {
  const [dx, dz] = [x - s.x, z - s.z];
  return [dx * s.fz - dz * s.fx, dx * s.fx + dz * s.fz];
}

/** The deck's height `z` m from the shore. */
export function deckAt({ ys }: PierSite, z: number): number {
  const k = Math.max(0, Math.min(ys.length - 1.001, z / STEP));
  const i = Math.floor(k);
  return ys[i] + (ys[i + 1] - ys[i]) * (k - i);
}

/** Whether (x, z) is on the pier, or within `margin` m of it. */
export function onPier(s: PierSite, x: number, z: number, margin: number): boolean {
  const [u, v] = toPier(s, x, z);
  if (v > s.length + margin) return false;
  if (v >= -0.5 && Math.abs(u) <= PIERS.width / 2 + margin) return true;
  return v >= s.length - PIERS.head.length - margin && Math.abs(u) <= PIERS.head.width / 2 + margin;
}

/** The pier as decks a car's surface is made of: lines, their widths and their heights. */
export function pierDecks(s: PierSite): { flat: Flat; width: number; ys: number[] }[] {
  const { width, length } = PIERS.head;
  const n = Math.ceil(s.length / STEP);
  const walk = Array.from({ length: n + 1 }, (_, i) => Math.min(s.length, i * STEP));
  const mid = s.length - length / 2;
  return [
    { flat: walk.flatMap((v) => fromPier(s, 0, v)), width: PIERS.width, ys: walk.map((v) => deckAt(s, v)) },
    { flat: [...fromPier(s, -width / 2, mid), ...fromPier(s, width / 2, mid)], width: length, ys: [deckAt(s, mid), deckAt(s, mid)] },
  ];
}

/** What on a pier stops a vehicle: the ropes along the walkway, the hut and the crates; the water around it does the rest. */
export function pierWalls(s: PierSite): Flat[] {
  const box = (x0: number, x1: number, z0: number, z1: number): Flat => [...fromPier(s, x0, z0), ...fromPier(s, x1, z0), ...fromPier(s, x1, z1), ...fromPier(s, x0, z1)];
  const near = s.length - PIERS.head.length;
  const { hut, crates, gate } = PIERS;
  const half = PIERS.width / 2;
  return [
    ...[-1, 1].map((side) => box(side * half - 0.03, side * half + 0.03, gate.at, near)),
    box(hut.side - hut.width / 2, hut.side + hut.width / 2, near + hut.from, near + hut.from + hut.depth),
    box(crates.side - crates.half[0], crates.side + crates.half[0], near + crates.from - crates.half[1], near + crates.from + crates.half[1]),
  ];
}

/** The two posts at the entrance. */
export const gatePosts = (s: PierSite): Flat => [-1, 1].flatMap((side) => fromPier(s, side * (PIERS.gate.gap / 2 + PIERS.gate.post), PIERS.gate.at));

/** A boat as it lies by a pier: one moored along it a little off its ropes, none (null) where the platform is; any other as it was. */
export function moored(s: PierSite, boat: Boat): Boat | null {
  const [x, z, angle, length] = boat;
  const [u, v] = toPier(s, x, z);
  if (v < 0 || v > s.length + length / 2 || Math.abs(u) > PIERS.head.width / 2 + length / 2) return boat;
  if (v > s.length - PIERS.head.length - length / 2 - 0.5) return null;
  // (its beam is a third of its length)
  const off = PIERS.width / 2 + length * 0.17 + 0.6;
  return Math.abs(u) >= off ? boat : [...fromPier(s, u < 0 ? -off : off, v), angle, length];
}
