import type { Height } from '../city/drape';
import { PIERS, type PierSpec } from '../config';
import type { Boat, CityData, Flat, Foot } from '../types';

// Where a wooden pier is and what of it one can stand on or bump into (docs/design.md §5.7). Pure geometry, tested
// on its own; pier.ts draws it. A pier's axes: x to the right of who walks out, z along it from its start.

/** A pier's place: where it starts, the way it goes out (a unit vector), its length and its deck's height every `STEP` m. */
export interface PierSite {
  x: number;
  z: number;
  fx: number;
  fz: number;
  length: number;
  spec: PierSpec;
  ys: number[];
  /** Where the footbridge it takes the place of ended. */
  drawn: number;
}

/** The deck's height is worked out at points this far apart, m. */
const STEP = 0.5;

/** What a pier is like, if a footpath is one of wood: a footbridge that ends at one of `PIERS.coves`. */
export function pierSpec([, f, bridge]: Foot, places: CityData['places']): PierSpec | null {
  const [x, z] = [f[f.length - 2], f[f.length - 1]];
  const cove = bridge === 1 && (places ?? []).find(([name, px, pz, kind]) => kind === 'cove' && name in PIERS.coves && Math.hypot(px - x, pz - z) < 2);
  return cove ? PIERS.coves[cove[0]] : null;
}

/** Lays a pier from the street, whose height `street` gives, down to its deck over the water; it never sinks into the ground. */
export function pierSite([, f]: Foot, spec: PierSpec, street: Height, ground: Height): PierSite {
  const [sx, sz, ex, ez] = [f[0], f[1], f[f.length - 2], f[f.length - 1]];
  const far = Math.hypot(ex - sx, ez - sz);
  const [fx, fz] = [(ex - sx) / far, (ez - sz) / far];
  const [x, z] = [sx - fx * spec.back, sz - fz * spec.back];
  const length = spec.back + Math.min(spec.out, far);
  // the highest ground across a width, a little before and past `s`
  const land = (s: number, half: number) => {
    let most = -Infinity;
    for (const along of [s - 1, s, s + 1]) for (const side of [-1, -0.5, 0, 0.5, 1]) most = Math.max(most, ground(x + fx * along + fz * side * half, z + fz * along - fx * side * half));
    return most + 0.12;
  };
  const start = street(x, z);
  const { lookout } = spec;
  const ys = [start];
  if (lookout) {
    // level on the lookout, over the ground everywhere under it; then flights of stairs with a landing after each
    let top = -Infinity;
    for (let s = lookout.from + 1; s <= lookout.from + lookout.length; s += STEP) top = Math.max(top, land(s, lookout.width / 2));
    let [flight, rest] = [0, 0];
    for (let s = STEP; s < length + STEP; s += STEP) {
      const before = ys[ys.length - 1];
      if (s <= lookout.from) ys.push(start + ((top - start) * s) / lookout.from);
      else if (s <= lookout.from + lookout.length) ys.push(top);
      else if (rest > 0) {
        rest -= STEP;
        ys.push(before);
      } else {
        const down = Math.min(PIERS.stairs.grade * STEP, before - PIERS.deck);
        flight += down;
        ys.push(before - down);
        if (flight >= PIERS.stairs.flight) [flight, rest] = [0, PIERS.stairs.landing];
      }
    }
  } else for (let s = STEP; s < length + STEP; s += STEP) ys.push(Math.max(PIERS.deck, land(s, spec.width / 2), ys[ys.length - 1] - PIERS.grade * STEP));
  return { x, z, fx, fz, length, spec, ys, drawn: spec.back + far };
}

/** A point of a pier's axes, in the city. */
export const fromPier = (s: PierSite, x: number, z: number): [number, number] => [s.x + s.fz * x + s.fx * z, s.z - s.fx * x + s.fz * z];

/** The city's point (x, z) on the pier's axes. */
export function toPier(s: PierSite, x: number, z: number): [x: number, z: number] {
  const [dx, dz] = [x - s.x, z - s.z];
  return [dx * s.fz - dz * s.fx, dx * s.fx + dz * s.fz];
}

/** The deck's height `z` m from its start. */
export function deckAt({ ys }: PierSite, z: number): number {
  const k = Math.max(0, Math.min(ys.length - 1.001, z / STEP));
  const i = Math.floor(k);
  return ys[i] + (ys[i + 1] - ys[i]) * (k - i);
}

/** The platform the vehicles get to (the lookout, or the one at the end): where it starts and ends, and half its width. */
export function platform({ spec, length }: PierSite): { from: number; to: number; half: number } {
  const { lookout, head } = spec;
  if (lookout) return { from: lookout.from, to: lookout.from + lookout.length, half: lookout.width / 2 };
  return { from: length - head.length, to: length, half: head.width / 2 };
}

/** Whether (x, z) is on what of the pier the vehicles get to, or within `margin` m of it. */
export function onPier(s: PierSite, x: number, z: number, margin: number): boolean {
  const [u, v] = toPier(s, x, z);
  const { from, to, half } = platform(s);
  if (v > to + margin) return false;
  if (v >= -0.5 && Math.abs(u) <= s.spec.width / 2 + margin) return true;
  return v >= from - margin && Math.abs(u) <= half + margin;
}

/** The pier as decks a car's surface is made of: lines, their widths and their heights. */
export function pierDecks(s: PierSite): { flat: Flat; width: number; ys: number[] }[] {
  const { from, to, half } = platform(s);
  const walk = Array.from({ length: Math.ceil(to / 2) + 1 }, (_, i) => Math.min(to, i * 2));
  const mid = (from + to) / 2;
  return [
    { flat: walk.flatMap((v) => fromPier(s, 0, v)), width: s.spec.width, ys: walk.map((v) => deckAt(s, v)) },
    { flat: [...fromPier(s, -half, mid), ...fromPier(s, half, mid)], width: to - from, ys: [deckAt(s, mid), deckAt(s, mid)] },
  ];
}

/** A bench's length, and where the row of them stands from a platform's far edge. */
export const BENCH = { length: 1.75, back: 1.5 };

/** The benches: how far to a side each begins, and where along the pier. */
export function benches(s: PierSite): [x: number, z: number][] {
  const list = s.spec.benches.map((x): [number, number] => [x, s.length - BENCH.back]);
  const { lookout, width } = s.spec;
  if (!lookout) return list;
  // on a lookout, one to each side of the stairs
  const out = lookout.from + lookout.length - BENCH.back;
  const gap = (lookout.width / 2 - width / 2 - BENCH.length) / 2;
  return [...list, [-lookout.width / 2 + gap, out], [width / 2 + gap, out]];
}

/** What on a pier stops a vehicle: the ropes, the benches, the hut and the crates; the water around it does the rest. */
export function pierWalls(s: PierSite): Flat[] {
  const box = (x0: number, x1: number, z0: number, z1: number): Flat => [...fromPier(s, x0, z0), ...fromPier(s, x1, z0), ...fromPier(s, x1, z1), ...fromPier(s, x0, z1)];
  const { hut, crates, gate } = PIERS;
  const { from, to, half: wide } = platform(s);
  const half = s.spec.width / 2;
  const walls = [-1, 1].map((side) => box(side * half - 0.03, side * half + 0.03, gate.at, from));
  // (a lookout's ropes go all around it, and across the stairs)
  if (s.spec.lookout)
    walls.push(...[-1, 1].flatMap((side) => [box(side * wide - 0.03, side * wide + 0.03, from, to), box(Math.min(side * half, side * wide), Math.max(side * half, side * wide), from - 0.03, from + 0.03)]), box(-wide, wide, to - 0.03, to + 0.03));
  for (const [x, z] of benches(s)) if (z > from && z < to) walls.push(box(x, x + BENCH.length, z - 0.1, z + 0.38));
  if (s.spec.fishing)
    walls.push(
      box(hut.side - hut.width / 2, hut.side + hut.width / 2, from + hut.from, from + hut.from + hut.depth),
      box(crates.side - crates.half[0], crates.side + crates.half[0], from + crates.from - crates.half[1], from + crates.from + crates.half[1]),
    );
  return walls;
}

/** The two posts at the entrance. */
export const gatePosts = (s: PierSite): Flat => [-1, 1].flatMap((side) => fromPier(s, side * (PIERS.gate.gap / 2 + PIERS.gate.post), PIERS.gate.at));

/** A boat as it lies by a pier: one moored along it a little off its ropes, none (null) where the platform is or past the end; any other as it was. */
export function moored(s: PierSite, boat: Boat): Boat | null {
  const [x, z, angle, length] = boat;
  const [u, v] = toPier(s, x, z);
  const { width, head } = s.spec;
  // (its beam is a third of its length)
  const off = width / 2 + length * 0.17 + 0.6;
  // what was moored along the footbridge, farther out than this pier goes
  if (Math.abs(u) < off + 1 && v > s.length + length / 2 && v < s.drawn) return null;
  if (v < 0 || v > s.length + length / 2 || Math.abs(u) > head.width / 2 + length / 2) return boat;
  if (v > s.length - head.length - length / 2 - 0.5) return null;
  // the big ones are the fishermen's: elsewhere they would hide the sea
  if (!s.spec.fishing && length > PIERS.small) return null;
  return Math.abs(u) >= off ? boat : [...fromPier(s, u < 0 ? -off : off, v), angle, length];
}
