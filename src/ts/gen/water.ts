import { closestOnSegment, Grid, inPolygon, type P } from './geom';
import type { Skeleton } from './skeleton';

// Where the water is in a generated city, and the sea as flat polygons for city.json (which has no
// polygons with holes): a band of quads along every coast, as far out as the next land.

/** How far out the sea is drawn from the coast, at most. Beyond it the fog takes over. */
const SEA_REACH = 700;

export class Water {
  private readonly land: P[][];
  private readonly outer: P[];
  private readonly rivers = new Grid<[P, P, number]>(40);
  private readonly coast = new Grid<[P, P]>(80);

  constructor(private readonly sk: Skeleton) {
    this.outer = sk.sea[0] ?? [];
    this.land = sk.sea.slice(1);
    for (const r of sk.rivers) for (let i = 1; i < r.pts.length; i++) this.rivers.addSegment(r.pts[i - 1], r.pts[i], [r.pts[i - 1], r.pts[i], r.width]);
    for (const ring of this.land)
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length];
        this.coast.addSegment(a, b, [a, b]);
      });
  }

  /** Distance from `p` to the nearest coast, up to `max` meters (`max` if farther). */
  coastDistance(p: P, max: number): number {
    let best = max;
    for (const [a, b] of this.coast.near(p[0], p[1], max)) best = Math.min(best, closestOnSegment(p, a, b).d);
    return best;
  }

  /** The nearest coast within `max` meters: its distance and the angle of the shore there (radians), or null. */
  nearestCoast(p: P, max: number): { d: number; angle: number } | null {
    let best: { d: number; angle: number } | null = null;
    for (const [a, b] of this.coast.near(p[0], p[1], max)) {
      const { d } = closestOnSegment(p, a, b);
      if (d < max && (!best || d < best.d)) best = { d, angle: Math.atan2(b[1] - a[1], b[0] - a[0]) };
    }
    return best;
  }

  onLand(p: P): boolean {
    return !this.outer.length || !inPolygon(p, this.outer) || this.land.some((r) => inPolygon(p, r));
  }

  /** Is `p` in the sea, a lake or a river (`margin` meters wider)? */
  wet(p: P, margin = 0): boolean {
    if (!this.onLand(p)) return true;
    if (this.sk.lakes.some((r) => inPolygon(p, r))) return true;
    return this.riverDistance(p) < margin;
  }

  /** Distance from `p` to the nearest river bank (negative inside the river). */
  riverDistance(p: P): number {
    let best = Infinity;
    for (const [a, b, w] of this.rivers.near(p[0], p[1], 40)) best = Math.min(best, closestOnSegment(p, a, b).d - w / 2);
    return best;
  }

  /** The sea as quads along each coast, reaching out until the next land or `SEA_REACH`. */
  seaPolygons(): P[][] {
    const out: P[][] = [];
    for (const ring of this.land) {
      const n = ring.length;
      // outward normal of each coast segment: the side whose midpoint is not on this land
      const segNormal: P[] = [];
      for (let i = 0; i < n; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % n];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        let nx = (b[1] - a[1]) / l;
        let nz = -(b[0] - a[0]) / l;
        const m: P = [(a[0] + b[0]) / 2 + nx, (a[1] + b[1]) / 2 + nz];
        if (inPolygon(m, ring)) {
          nx = -nx;
          nz = -nz;
        }
        segNormal.push([nx, nz]);
      }
      const reach: P[] = ring.map((p, i) => {
        const a = segNormal[(i + n - 1) % n];
        const b = segNormal[i];
        const l = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1;
        const u: P = [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
        let d = 10;
        while (d < SEA_REACH && !this.onLand([p[0] + u[0] * d, p[1] + u[1] * d])) d += 10;
        d = Math.max(0, d - 10);
        return [p[0] + u[0] * d, p[1] + u[1] * d];
      });
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        out.push([ring[i], ring[j], reach[j], reach[i]]);
      }
    }
    return out;
  }
}
