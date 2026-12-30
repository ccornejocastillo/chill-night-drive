import type { Height } from '../city/drape';
import { TRACKS } from '../config';
import type { Flat, Track } from '../types';

// Where the dirt tracks go (docs/design.md §5.7): the city's own, drawn in its skeleton, and one from the road to
// the door of each house in the country. Pure geometry, tested on its own; tracks.ts draws them.

/** A track to draw: its line, from the road, and its width. */
export interface Lane {
  flat: Flat;
  width: number;
}

/** The nearest point of a road's edge to (x, z): there, and how far. Null if there is none near. */
export type ToRoad = (x: number, z: number) => { x: number; z: number; d: number } | null;

/**
 * The way from the road to a house's door at (x, z), which looks along (`ux`, `uz`): straight out of the door, then
 * turning to meet the road. Null if the road is too far or right there, or if something (`free`) or a slope is in the way.
 */
export function driveway(door: { x: number; z: number; ux: number; uz: number }, toRoad: ToRoad, ground: Height, free: (x: number, z: number) => boolean): Lane | null {
  const { from, far, width, steep } = TRACKS.drive;
  const end = toRoad(door.x, door.z);
  if (!end || end.d < from || end.d > far) return null;
  // a bend from straight out of the door to straight at the road
  const out = end.d * 0.45;
  const [bx, bz] = [door.x + door.ux * out, door.z + door.uz * out];
  const flat: Flat = [];
  const n = Math.max(3, Math.ceil(end.d / 1.5));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const at = (a: number, b: number, c: number) => a * (1 - t) ** 2 + 2 * b * t * (1 - t) + c * t * t;
    flat.push(at(end.x, bx, door.x), at(end.z, bz, door.z));
  }
  for (let i = 0; i + 3 < flat.length; i += 2) {
    const [x, z, qx, qz] = flat.slice(i, i + 4);
    if (Math.abs(ground(qx, qz) - ground(x, z)) > steep * Math.hypot(qx - x, qz - z)) return null;
    // (its own house is right at the end)
    if (i > 0 && i + 5 < flat.length && !free(x, z)) return null;
  }
  return { flat, width };
}

/** A track's sign: beside its start, to the right of who goes in, and the way the track goes there (a unit vector). */
export function signAt([name, width, f]: Track): { name: string; x: number; z: number; ux: number; uz: number } {
  const [dx, dz] = [f[4] - f[0], f[5] - f[1]];
  const l = Math.hypot(dx, dz) || 1;
  const [ux, uz] = [dx / l, dz / l];
  const { inside, aside } = TRACKS.sign;
  const o = width / 2 + aside;
  return { name, x: f[0] + ux * inside - uz * o, z: f[1] + uz * inside + ux * o, ux, uz };
}

/** Whether (x, z) is in the view from a clearing, which trees leave open. */
export function inClearingView(track: Track, x: number, z: number): boolean {
  const c = clearing(track);
  if (!c) return false;
  const [dx, dz] = [x - c.x, z - c.z];
  const ahead = dx * c.ux + dz * c.uz;
  return ahead > 0 && ahead < TRACKS.view && Math.abs(dz * c.ux - dx * c.uz) < track[3] + ahead * 0.7;
}

/** What stands in a clearing at the end of a track: two benches side by side, looking the way the track goes, and a lantern: their middles. */
export function clearing([, , f, radius]: Track): { x: number; z: number; ux: number; uz: number; benches: [number, number][]; lantern: [number, number] } | null {
  if (!radius) return null;
  const n = f.length;
  const [x, z] = [f[n - 2], f[n - 1]];
  const [dx, dz] = [x - f[n - 8], z - f[n - 7]];
  const l = Math.hypot(dx, dz) || 1;
  const [ux, uz] = [dx / l, dz / l];
  const at = (ahead: number, aside: number): [number, number] => [x + ux * ahead - uz * aside, z + uz * ahead + ux * aside];
  return { x, z, ux, uz, benches: [at(radius * 0.55, -1.7), at(radius * 0.55, 1.7)], lantern: at(radius * 0.6, 3.6) };
}
