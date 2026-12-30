import type { Road } from '../types';

const CELL = 20;

/** Squared distance from (px, pz) to the segment (ax, az)–(bx, bz). */
function segmentDistance2(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  const ex = ax + dx * t - px;
  const ez = az + dz * t - pz;
  return ex * ex + ez * ez;
}

/**
 * The roads for driving: whether a point is on a carriageway,
 * and which road is under it (for its speed limit and street name). Segments are bucketed in a
 * 20 m grid; roads wider than 2 × 20 m minus the margin would need a bigger search.
 */
export class RoadFinder {
  private readonly grid = new Map<string, [road: number, i: number][]>();

  constructor(private readonly roads: Road[]) {
    roads.forEach(([, flat], r) => {
      for (let i = 0; i + 3 < flat.length; i += 2) {
        const x0 = Math.floor(Math.min(flat[i], flat[i + 2]) / CELL);
        const x1 = Math.floor(Math.max(flat[i], flat[i + 2]) / CELL);
        const z0 = Math.floor(Math.min(flat[i + 1], flat[i + 3]) / CELL);
        const z1 = Math.floor(Math.max(flat[i + 1], flat[i + 3]) / CELL);
        for (let cx = x0; cx <= x1; cx++)
          for (let cz = z0; cz <= z1; cz++) {
            const k = `${cx},${cz}`;
            const list = this.grid.get(k);
            if (list) list.push([r, i]);
            else this.grid.set(k, [[r, i]]);
          }
      }
    });
  }

  /**
   * Whether (x, z) is on a carriageway: within half its width plus `margin` of some road's
   * centerline. Exact (no raster), so the edge is smooth at any angle.
   */
  onRoad(x: number, z: number, margin: number): boolean {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const [r, k] of this.grid.get(`${cx + i},${cz + j}`) ?? []) {
          const [w, f] = this.roads[r];
          const reach = w / 2 + margin;
          if (segmentDistance2(x, z, f[k], f[k + 1], f[k + 2], f[k + 3]) <= reach * reach) return true;
        }
    return false;
  }

  /** Meters from (x, z) to the edge of the nearest carriageway (0 on one), or `max` if none is that near. */
  distance(x: number, z: number, max: number): number {
    const r = this.nearest(x, z, max);
    if (r < 0) return max;
    const [w, f] = this.roads[r];
    let best = Infinity;
    for (let k = 0; k + 3 < f.length; k += 2) best = Math.min(best, segmentDistance2(x, z, f[k], f[k + 1], f[k + 2], f[k + 3]));
    return Math.max(0, Math.sqrt(best) - w / 2);
  }

  /** The nearest point on the edge of a carriageway to (x, z), and how far it is; null if none is within `max` meters, or (x, z) is on one. */
  edge(x: number, z: number, max: number, only?: (road: number) => boolean): { x: number; z: number; d: number } | null {
    const r = this.nearest(x, z, max, only);
    if (r < 0) return null;
    const [w, f] = this.roads[r];
    let [best, bx, bz] = [Infinity, 0, 0];
    for (let k = 0; k + 3 < f.length; k += 2) {
      const [dx, dz] = [f[k + 2] - f[k], f[k + 3] - f[k + 1]];
      const t = Math.max(0, Math.min(1, ((x - f[k]) * dx + (z - f[k + 1]) * dz) / (dx * dx + dz * dz || 1)));
      const [px, pz] = [f[k] + dx * t, f[k + 1] + dz * t];
      const d = Math.hypot(px - x, pz - z);
      if (d < best) [best, bx, bz] = [d, px, pz];
    }
    const d = best - w / 2;
    if (d <= 0) return null;
    return { x: bx + ((x - bx) * w) / 2 / best, z: bz + ((z - bz) * w) / 2 / best, d };
  }

  /** Index of the road whose centerline is nearest to (x, z) within `max` meters (of those `only` accepts), or -1. */
  nearest(x: number, z: number, max: number, only: (road: number) => boolean = () => true): number {
    let best = -1;
    let bd = max * max;
    const reach = Math.ceil(max / CELL);
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    for (let i = -reach; i <= reach; i++)
      for (let j = -reach; j <= reach; j++)
        for (const [r, k] of this.grid.get(`${cx + i},${cz + j}`) ?? []) {
          const f = this.roads[r][1];
          const d = segmentDistance2(x, z, f[k], f[k + 1], f[k + 2], f[k + 3]);
          if (d < bd && only(r)) {
            bd = d;
            best = r;
          }
        }
    return best;
  }
}
