import type { Flat, Road } from '../types';
import type { Terrain } from './terrain';

// Laying flat geometry on the ground (docs/design.md §4.6). Builders keep making triangle lists at
// the height they always had (a road at 2 cm, a curb from 0 to 15 cm); `drape` splits the long
// triangles and lifts every vertex by the ground under it, so they follow the slopes.

/** Height of the ground (or a deck) at (x, z). */
export type Height = (x: number, z: number) => number;

/**
 * How finely draping splits: an edge is split where the ground under it bends more than `bend`
 * meters away from a straight line (checked at its quarter points), down to `min` meters, and any
 * edge longer than `max` is split anyway (the terrain grid is 10 m, so bends hide between points).
 * Where the ground bends sharply (more than `sharp` meters, at the edge of a carved strip) edges
 * split down to `tiny` meters.
 * On flat ground and straight grades a road keeps its own few long triangles.
 */
export const DRAPE = { bend: 0.04, min: 3, max: 24, sharp: 0.1, tiny: 0.75 };

/** Whether the ground under the edge (ax, az)–(bx, bz) bends away from a straight line. */
function bends(height: Height, ax: number, az: number, bx: number, bz: number, by: number): boolean {
  const ha = height(ax, az);
  const hb = height(bx, bz);
  for (const t of [0.25, 0.5, 0.75]) {
    const h = height(ax + (bx - ax) * t, az + (bz - az) * t);
    if (Math.abs(h - (ha + (hb - ha) * t)) > by) return true;
  }
  return false;
}

/** Whether the ground under a triangle's middle bends away from the plane through its corners. */
function bulges(height: Height, t: number[], by: number): boolean {
  const cx = (t[0] + t[3] + t[6]) / 3;
  const cz = (t[2] + t[5] + t[8]) / 3;
  const plane = (height(t[0], t[2]) + height(t[3], t[5]) + height(t[6], t[8])) / 3;
  return Math.abs(height(cx, cz) - plane) > by;
}

/**
 * Splits the triangles of a flat list (9 numbers per triangle) on their longest edge wherever the
 * ground bends under them (along an edge or in the middle) (see `DRAPE`), then adds `height(x, z)` to each vertex's y. Vertical faces
 * (walls) split along their length and stay vertical. Returns `positions` itself, unchanged, when
 * `height` is null (a flat city).
 */
export function drape(positions: number[], height: Height | null): number[] {
  if (!height) return positions;
  const out: number[] = [];
  const min2 = DRAPE.min * DRAPE.min;
  const max2 = DRAPE.max * DRAPE.max;
  const tiny2 = DRAPE.tiny * DRAPE.tiny;
  const stack: number[][] = [];
  for (let i = 0; i + 8 < positions.length; i += 9) {
    stack.push(positions.slice(i, i + 9));
    while (stack.length) {
      const t = stack.pop()!;
      // the longest edge, measured on the ground (x, z)
      let worst = -1;
      let len = 0;
      for (let e = 0; e < 3; e++) {
        const a = e * 3;
        const b = ((e + 1) % 3) * 3;
        const d = (t[a] - t[b]) ** 2 + (t[a + 2] - t[b + 2]) ** 2;
        if (d > len) {
          len = d;
          worst = e;
        }
      }
      if (worst >= 0) {
        const a = worst * 3;
        const b = ((worst + 1) % 3) * 3;
        const off = (by: number) => bends(height, t[a], t[a + 2], t[b], t[b + 2], by) || bulges(height, t, by);
        const split = len > max2 || (len > min2 && off(DRAPE.bend)) || (len > tiny2 && off(DRAPE.sharp));
        if (!split) worst = -1;
      }
      if (worst < 0) {
        for (let v = 0; v < 9; v += 3) out.push(t[v], t[v + 1] + height(t[v], t[v + 2]), t[v + 2]);
        continue;
      }
      const a = worst * 3;
      const b = ((worst + 1) % 3) * 3;
      const c = ((worst + 2) % 3) * 3;
      const m = [(t[a] + t[b]) / 2, (t[a + 1] + t[b + 1]) / 2, (t[a + 2] + t[b + 2]) / 2];
      const va = t.slice(a, a + 3);
      const vb = t.slice(b, b + 3);
      const vc = t.slice(c, c + 3);
      // the same winding as the original: (a, m, c) and (m, b, c)
      stack.push([...va, ...m, ...vc], [...m, ...vb, ...vc]);
    }
  }
  return out;
}

/** Ground height, lifted to at least `min` (bridge ends at the shore stay above the water). */
const groundAt = (terrain: Terrain, x: number, z: number, min: number) => Math.max(min, terrain.height(x, z));

/**
 * A bridge's deck: a straight grade from the ground at one end to the ground at the other, by
 * distance along the bridge (points off the line take the height of its nearest point).
 */
export function bridgeHeight(flat: Flat, terrain: Terrain): Height {
  const n = flat.length / 2;
  const at = [0];
  for (let i = 1; i < n; i++) at.push(at[i - 1] + Math.hypot(flat[2 * i] - flat[2 * i - 2], flat[2 * i + 1] - flat[2 * i - 1]));
  const total = at[n - 1] || 1;
  const y0 = groundAt(terrain, flat[0], flat[1], 1);
  const y1 = groundAt(terrain, flat[2 * n - 2], flat[2 * n - 1], 1);
  return (x, z) => {
    let best = Infinity;
    let s = 0;
    for (let i = 0; i + 1 < n; i++) {
      const ax = flat[2 * i];
      const az = flat[2 * i + 1];
      const dx = flat[2 * i + 2] - ax;
      const dz = flat[2 * i + 3] - az;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      const d = (ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2;
      if (d < best) {
        best = d;
        s = at[i] + (at[i + 1] - at[i]) * t;
      }
    }
    return y0 + ((y1 - y0) * s) / total;
  };
}

/** A footbridge or pier: level, at the height of its higher end. */
export function footbridgeHeight(flat: Flat, terrain: Terrain): Height {
  const n = flat.length / 2;
  const y = Math.max(groundAt(terrain, flat[0], flat[1], 0), groundAt(terrain, flat[2 * n - 2], flat[2 * n - 1], 0));
  return () => y;
}

/** Appends a triangle list to another (without spreading, which overflows the stack on long lists). */
export function append(out: number[], list: number[]): number[] {
  for (let i = 0; i < list.length; i++) out.push(list[i]);
  return out;
}

/** The height under a road: the ground, or for a bridge its deck. Null in a flat city. */
export function roadHeight(road: Road, terrain: Terrain): Height | null {
  if (terrain.isFlat) return null;
  return road[7] ? bridgeHeight(road[1], terrain) : (x, z) => terrain.height(x, z);
}

/** The height under a footpath: the ground, or for a footbridge or pier its level deck. Null in a flat city. */
export function footHeight(flat: Flat, bridge: number, terrain: Terrain): Height | null {
  if (terrain.isFlat) return null;
  return bridge ? footbridgeHeight(flat, terrain) : (x, z) => terrain.height(x, z);
}

/** The ground of a terrain as a height function. Null in a flat city. */
export const groundOf = (terrain: Terrain): Height | null => (terrain.isFlat ? null : (x, z) => terrain.height(x, z));
