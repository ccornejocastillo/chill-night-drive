// Plane geometry for the city generator (docs/design.md §7, Phase C). Points are [x, z] in meters.

export type P = [x: number, z: number];

export const dist = (a: P, b: P) => Math.hypot(b[0] - a[0], b[1] - a[1]);
export const lerp = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Closest point to `p` on segment a–b, and its parameter along the segment. */
export function closestOnSegment(p: P, a: P, b: P): { q: P; t: number; d: number } {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2));
  const q: P = [a[0] + dx * t, a[1] + dz * t];
  return { q, t, d: dist(p, q) };
}

/** Even-odd test: is `p` inside the polygon (open ring, no repeated first point)? */
export function inPolygon(p: P, ring: P[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if (zi > p[1] !== zj > p[1] && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function polygonArea(ring: P[]): number {
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return Math.abs(s) / 2;
}

export function bounds(pts: P[]): { minX: number; minZ: number; maxX: number; maxZ: number } {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of pts) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  return { minX, minZ, maxX, maxZ };
}

/** Where segments a–b and c–d cross, as parameters along each (both in [0, 1]), or null. */
export function segmentCross(a: P, b: P, c: P, d: P): [number, number] | null {
  const rx = b[0] - a[0];
  const rz = b[1] - a[1];
  const sx = d[0] - c[0];
  const sz = d[1] - c[1];
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return null;
  const qx = c[0] - a[0];
  const qz = c[1] - a[1];
  const t = (qx * sz - qz * sx) / den;
  const u = (qx * rz - qz * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [t, u] : null;
}

/**
 * The parts of the infinite line through `o` with direction `dir` that lie inside the polygon, as
 * [from, to] distances along the line, sorted.
 */
export function lineInPolygon(o: P, dir: P, ring: P[]): [number, number][] {
  const hits: number[] = [];
  const nx = -dir[1];
  const nz = dir[0];
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j];
    const b = ring[i];
    const sa = (a[0] - o[0]) * nx + (a[1] - o[1]) * nz;
    const sb = (b[0] - o[0]) * nx + (b[1] - o[1]) * nz;
    // half-open test, so a line through a vertex is counted once
    if (sa > 0 === sb > 0) continue;
    const t = sa / (sa - sb);
    const x = a[0] + (b[0] - a[0]) * t;
    const z = a[1] + (b[1] - a[1]) * t;
    hits.push((x - o[0]) * dir[0] + (z - o[1]) * dir[1]);
  }
  hits.sort((p, q) => p - q);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < hits.length; i += 2) out.push([hits[i], hits[i + 1]]);
  return out;
}

/** Length of a polyline. */
export function length(pts: P[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1], pts[i]);
  return s;
}

/** Points every ~`step` meters along a polyline (ends included). */
export function resample(pts: P[], step: number): P[] {
  const out: P[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const n = Math.max(1, Math.round(dist(a, b) / step));
    for (let k = 1; k <= n; k++) out.push(lerp(a, b, k / n));
  }
  return out;
}

/** A polyline shifted sideways by `o` meters (positive: to the right of travel in x-east, z-south). */
export function offsetLine(pts: P[], o: number): P[] {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    return [p[0] - (dz / l) * o, p[1] + (dx / l) * o];
  });
}

/** Rectangle corners around a center, `w` along the heading `a` and `d` across it. */
export function rect(c: P, a: number, w: number, d: number): P[] {
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  return [
    [-w / 2, -d / 2],
    [w / 2, -d / 2],
    [w / 2, d / 2],
    [-w / 2, d / 2],
  ].map(([u, v]): P => [c[0] + ca * u - sa * v, c[1] + sa * u + ca * v]);
}

/** Do two convex polygons overlap (separating axis test)? */
export function convexOverlap(a: P[], b: P[]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      const nx = q[1] - p[1];
      const nz = p[0] - q[0];
      let aMin = Infinity;
      let aMax = -Infinity;
      let bMin = Infinity;
      let bMax = -Infinity;
      for (const v of a) {
        const s = v[0] * nx + v[1] * nz;
        aMin = Math.min(aMin, s);
        aMax = Math.max(aMax, s);
      }
      for (const v of b) {
        const s = v[0] * nx + v[1] * nz;
        bMin = Math.min(bMin, s);
        bMax = Math.max(bMax, s);
      }
      if (aMax <= bMin || bMax <= aMin) return false;
    }
  }
  return true;
}

/** A bucket grid for nearby lookups of anything with a position. */
export class Grid<T> {
  private readonly cells = new Map<string, T[]>();
  constructor(readonly size: number) {}

  private key(x: number, z: number) {
    return `${Math.floor(x / this.size)},${Math.floor(z / this.size)}`;
  }

  add(x: number, z: number, item: T) {
    const k = this.key(x, z);
    const list = this.cells.get(k);
    if (list) list.push(item);
    else this.cells.set(k, [item]);
  }

  /** Adds an item to every cell a segment passes through (sampled at a third of the cell size). */
  addSegment(a: P, b: P, item: T) {
    const n = Math.max(1, Math.ceil(dist(a, b) / (this.size / 3)));
    const seen = new Set<string>();
    for (let k = 0; k <= n; k++) {
      const [x, z] = lerp(a, b, k / n);
      const key = this.key(x, z);
      if (seen.has(key)) continue;
      seen.add(key);
      this.add(x, z, item);
    }
  }

  /** Items in the cells within `r` meters of (x, z) (may include farther ones). */
  near(x: number, z: number, r: number): T[] {
    const out: T[] = [];
    const k0x = Math.floor((x - r) / this.size);
    const k1x = Math.floor((x + r) / this.size);
    const k0z = Math.floor((z - r) / this.size);
    const k1z = Math.floor((z + r) / this.size);
    for (let i = k0x; i <= k1x; i++)
      for (let j = k0z; j <= k1z; j++) {
        const list = this.cells.get(`${i},${j}`);
        if (list) out.push(...list);
      }
    return out;
  }
}
