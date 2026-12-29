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
 * split down to `tiny` meters. A triangle is cut at most `depth` times over (splitting an edge that
 * is not the longest can otherwise make slivers forever). Only edges are checked (never a triangle's middle), so that two
 * triangles sharing an edge always agree on it.
 * On flat ground and straight grades a road keeps its own few long triangles.
 */
export const DRAPE = { bend: 0.04, min: 3, max: 24, sharp: 0.1, tiny: 0.75, depth: 10 };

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

/** Whether an edge needs splitting: long, or the ground bends under it. Depends on the edge alone. */
function needs(height: Height, ax: number, az: number, bx: number, bz: number): boolean {
  const len = Math.hypot(bx - ax, bz - az);
  return len > DRAPE.max || (len > DRAPE.min && bends(height, ax, az, bx, bz, DRAPE.bend)) || (len > DRAPE.tiny && bends(height, ax, az, bx, bz, DRAPE.sharp));
}

/**
 * Splits the triangles of a flat list (9 numbers per triangle) wherever the ground bends under an
 * edge (see `DRAPE`), then adds `height(x, z)` to each vertex's y. Whether an edge is split depends
 * on that edge alone, and it is split at its midpoint, so two triangles sharing an edge always cut it
 * the same way: no hairline cracks open between them. Vertical faces (walls) split along their
 * length and stay vertical. Returns `positions` itself, unchanged, when `height` is null (a flat city).
 * Without `lift` it only splits them: y stays as it was (and may be anything that runs evenly over each triangle).
 */
export function drape(positions: number[], height: Height | null, lift = true): number[] {
  if (!height) return positions;
  const out: number[] = [];
  const stack: { t: number[]; depth: number }[] = [];
  for (let i = 0; i + 8 < positions.length; i += 9) {
    stack.push({ t: positions.slice(i, i + 9), depth: 0 });
    while (stack.length) {
      const { t, depth } = stack.pop()!;
      // the longest of the edges that need splitting, measured on the ground (x, z)
      let worst = -1;
      let len = 0;
      for (let e = 0; depth < DRAPE.depth && e < 3; e++) {
        const a = e * 3;
        const b = ((e + 1) % 3) * 3;
        const d = (t[a] - t[b]) ** 2 + (t[a + 2] - t[b + 2]) ** 2;
        if (d > len && needs(height, t[a], t[a + 2], t[b], t[b + 2])) {
          len = d;
          worst = e;
        }
      }
      if (worst < 0) {
        for (let v = 0; v < 9; v += 3) out.push(t[v], t[v + 1] + (lift ? height(t[v], t[v + 2]) : 0), t[v + 2]);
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
      stack.push({ t: [...va, ...m, ...vc], depth: depth + 1 }, { t: [...m, ...vb, ...vc], depth: depth + 1 });
    }
  }
  return out;
}

/** Ground height, lifted to at least `min` (bridge ends at the shore stay above the water). */
const groundAt = (terrain: Terrain, x: number, z: number, min: number) => Math.max(min, terrain.height(x, z));

/**
 * A road's own surface: a height at each of its points (`ys`), a straight grade between them and
 * level across the road. A point off the line takes the height of the nearest point on it.
 */
export function lineHeight(flat: Flat, ys: number[]): Height {
  const n = flat.length / 2;
  // the height of the nearest point of segments [from, to) (`list`: those segments' first points, in order)
  const scan = (x: number, z: number, list: ArrayLike<number> | null): { d: number; y: number } => {
    let best = Infinity;
    let y = ys[0];
    const m = list ? list.length : n - 1;
    for (let k = 0; k < m; k++) {
      const i = list ? list[k] : k;
      const ax = flat[2 * i];
      const az = flat[2 * i + 1];
      const dx = flat[2 * i + 2] - ax;
      const dz = flat[2 * i + 3] - az;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      const d = (ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2;
      if (d < best) {
        best = d;
        y = ys[i] + (ys[i + 1] - ys[i]) * t;
      }
    }
    return { d: best, y };
  };
  if (n <= LINE_INDEX.from) return (x, z) => scan(x, z, null).y;
  // a long road is draped point by point along its whole length, and measuring every point against
  // every segment took seconds: segments are kept in a grid, each in the cells within `pad` of it.
  // The nearest listed segment is the nearest of all when it is within `pad`; else all are measured
  const { cell, pad } = LINE_INDEX;
  const grid = new Map<number, number[]>();
  const key = (cx: number, cz: number) => cx * 65536 + cz;
  for (let i = 0; i + 1 < n; i++) {
    const [x0, x1] = [Math.min(flat[2 * i], flat[2 * i + 2]) - pad, Math.max(flat[2 * i], flat[2 * i + 2]) + pad];
    const [z0, z1] = [Math.min(flat[2 * i + 1], flat[2 * i + 3]) - pad, Math.max(flat[2 * i + 1], flat[2 * i + 3]) + pad];
    for (let cx = Math.floor(x0 / cell); cx <= Math.floor(x1 / cell); cx++)
      for (let cz = Math.floor(z0 / cell); cz <= Math.floor(z1 / cell); cz++) {
        const k = key(cx, cz);
        const list = grid.get(k);
        if (list) list.push(i);
        else grid.set(k, [i]);
      }
  }
  return (x, z) => {
    const list = grid.get(key(Math.floor(x / cell), Math.floor(z / cell)));
    if (list) {
      const near = scan(x, z, list);
      if (near.d <= pad * pad) return near.y;
    }
    return scan(x, z, null).y;
  };
}

/** `lineHeight` keeps the segments of lines longer than `from` points in a grid of `cell` m, each in the cells within `pad` m of it. */
const LINE_INDEX = { from: 16, cell: 20, pad: 16 };

/** A bridge's deck: a straight grade from the ground at one end to the ground at the other. */
export function bridgeHeight(flat: Flat, terrain: Terrain): Height {
  return lineHeight(flat, bridgeHeights(flat, terrain));
}

/** A bridge deck's height at each of its points (`bridgeHeight`). */
export function bridgeHeights(flat: Flat, terrain: Terrain): number[] {
  const n = flat.length / 2;
  const at = [0];
  for (let i = 1; i < n; i++) at.push(at[i - 1] + Math.hypot(flat[2 * i] - flat[2 * i - 2], flat[2 * i + 1] - flat[2 * i - 1]));
  const total = at[n - 1] || 1;
  const y0 = groundAt(terrain, flat[0], flat[1], 1);
  const y1 = groundAt(terrain, flat[2 * n - 2], flat[2 * n - 1], 1);
  return at.map((s) => y0 + ((y1 - y0) * s) / total);
}

/** A footbridge or pier: level, at the height of its higher end. */
export function footbridgeHeight(flat: Flat, terrain: Terrain): number {
  const n = flat.length / 2;
  return Math.max(groundAt(terrain, flat[0], flat[1], 0), groundAt(terrain, flat[2 * n - 2], flat[2 * n - 1], 0));
}

/** Appends a triangle list to another (without spreading, which overflows the stack on long lists). */
export function append(out: number[], list: number[]): number[] {
  for (let i = 0; i < list.length; i++) out.push(list[i]);
  return out;
}

/**
 * The height under a road: its own profile (`ys`, from `roadY`), a bridge's deck, or the ground for
 * a road without a profile. Null in a flat city.
 */
export function roadHeight(road: Road, terrain: Terrain, ys?: number[] | 0): Height | null {
  if (terrain.isFlat) return null;
  if (ys) return lineHeight(road[1], ys);
  return road[7] ? bridgeHeight(road[1], terrain) : (x, z) => terrain.height(x, z);
}

/** The height under a footpath: the ground, or for a footbridge or pier its level deck. Null in a flat city. */
export function footHeight(flat: Flat, bridge: number, terrain: Terrain): Height | null {
  if (terrain.isFlat) return null;
  if (!bridge) return (x, z) => terrain.height(x, z);
  const y = footbridgeHeight(flat, terrain);
  return () => y;
}

/** The ground of a terrain as a height function. Null in a flat city. */
export const groundOf = (terrain: Terrain): Height | null => (terrain.isFlat ? null : (x, z) => terrain.height(x, z));

/**
 * Where to cut a straight run from (ax, az) to (bx, bz) so it follows every height in `heights` by
 * the same rules as `drape`: the fractions along it, ending with 1.
 */
export function cuts(ax: number, az: number, bx: number, bz: number, heights: Height[]): number[] {
  const out: number[] = [];
  const split = (t0: number, t1: number, depth: number) => {
    const [x0, z0, x1, z1] = [ax + (bx - ax) * t0, az + (bz - az) * t0, ax + (bx - ax) * t1, az + (bz - az) * t1];
    if (depth < DRAPE.depth && heights.some((h) => needs(h, x0, z0, x1, z1))) {
      const m = (t0 + t1) / 2;
      split(t0, m, depth + 1);
      split(m, t1, depth + 1);
    } else out.push(t1);
  };
  split(0, 1, 0);
  return out;
}
