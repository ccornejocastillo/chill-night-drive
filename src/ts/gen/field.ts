import { closestOnSegment, Grid, inPolygon, type P } from './geom';
import { noise } from './relief';
import type { District, DistrictKind } from './skeleton';

// The street directions of a generated city (docs/design.md §4.5, "Street network"): a cross field,
// after Chen, Esch, Wonka, Müller and Zhang, "Interactive Procedural Street Modeling" (SIGGRAPH
// 2008). At every point it gives the direction of a street and, at a right angle to it, of the
// streets across. Near a main road or the coast the streets run along and across it; on a slope
// they follow the contour lines; elsewhere each district's own grid angle holds; between them the
// directions blend instead of meeting at a seam, and smooth noise bends them a little.
//
// Directions are kept as angles times four (cos 4θ, sin 4θ), so θ and θ + 90° are the same: two
// grids at right angles to each other add up instead of cancelling, as they would with a tensor's 2θ.

/** How each influence weighs, and how far it reaches. */
export const FIELD = {
  /** Grid size the field is computed on, meters; between grid points it is interpolated. */
  cell: 20,
  /** A district's own grid: weight inside, and how far past its edge it fades out (meters). */
  district: { weight: 1, fade: 150 },
  /** Main roads: weight at the road, falling off as a Gaussian of this width (meters). */
  road: { weight: 3, reach: 110 },
  /** The coast, likewise. */
  coast: { weight: 2.5, reach: 140 },
  /** Slopes: contour lines weigh this much once the ground is `steep`, nothing below `flat` (rise over run), measured over `span` meters. */
  slope: { weight: 2.5, flat: 0.04, steep: 0.14, span: 40 },
  /** The field is smoothed with this many passes of a 3×3 blur, so streets bend gently and do not curl. */
  smooth: 4,
  /** Noise: how far the directions bend, by district kind (degrees), and how wide a bend is (meters). */
  bend: { downtown: 3, neon: 7, harbor: 2, residential: 16, scale: 380 } as Record<Exclude<DistrictKind, 'park'>, number> & { scale: number },
};

/** What shapes the field. */
export interface FieldInput {
  districts: District[];
  /** Main roads (the skeleton's), as polylines. */
  roads: P[][];
  /** The nearest coast: distance and angle (`Water.nearestCoast`). */
  coast: (p: P, max: number) => { d: number; angle: number } | null;
  /** Ground height, for the slopes (null: flat). */
  height: ((x: number, z: number) => number) | null;
}

type Built = District & { kind: Exclude<DistrictKind, 'park'> };

/** Distance from a point to a ring's edge. */
function ringDistance(p: P, ring: P[]): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) best = Math.min(best, closestOnSegment(p, ring[i], ring[(i + 1) % ring.length]).d);
  return best;
}

export class CrossField {
  private readonly x0: number;
  private readonly z0: number;
  private readonly cols: number;
  private readonly rows: number;
  /** (cos 4θ, sin 4θ) times weight, per grid point. */
  private readonly c: Float32Array;
  private readonly s: Float32Array;

  constructor(input: FieldInput) {
    const built = input.districts.filter((d): d is Built => d.kind !== 'park');
    const { cell, district, road, coast, slope, bend } = FIELD;
    const xs = built.flatMap((d) => d.ring.map((p) => p[0]));
    const zs = built.flatMap((d) => d.ring.map((p) => p[1]));
    const pad = district.fade + cell;
    this.x0 = Math.min(...xs) - pad;
    this.z0 = Math.min(...zs) - pad;
    this.cols = Math.ceil((Math.max(...xs) + pad - this.x0) / cell) + 1;
    this.rows = Math.ceil((Math.max(...zs) + pad - this.z0) / cell) + 1;
    this.c = new Float32Array(this.cols * this.rows);
    this.s = new Float32Array(this.cols * this.rows);

    const segments = new Grid<[P, P]>(100);
    for (const line of input.roads) for (let i = 1; i < line.length; i++) segments.addSegment(line[i - 1], line[i], [line[i - 1], line[i]]);
    const roadReach = road.reach * 2.5;

    for (let r = 0; r < this.rows; r++)
      for (let k = 0; k < this.cols; k++) {
        const p: P = [this.x0 + k * cell, this.z0 + r * cell];
        let c = 0;
        let s = 0;
        const add = (angle: number, w: number) => {
          c += Math.cos(4 * angle) * w;
          s += Math.sin(4 * angle) * w;
        };
        // each district's grid, fading out past its edge; the noise amplitude blends the same way
        let amp = 0;
        let ampW = 0;
        for (const d of built) {
          const inside = inPolygon(p, d.ring);
          const e = inside ? 0 : ringDistance(p, d.ring);
          if (e > district.fade) continue;
          const w = district.weight * (1 - e / district.fade) ** 2;
          add(((d.grid ?? 0) * Math.PI) / 180, w);
          amp += bend[d.kind] * w;
          ampW += w;
        }
        // the nearest main road
        let near: { d: number; angle: number } | null = null;
        for (const [a, b] of segments.near(p[0], p[1], roadReach)) {
          const { d } = closestOnSegment(p, a, b);
          if (d < roadReach && (!near || d < near.d)) near = { d, angle: Math.atan2(b[1] - a[1], b[0] - a[0]) };
        }
        if (near) add(near.angle, road.weight * Math.exp(-((near.d / road.reach) ** 2)));
        const shore = input.coast(p, coast.reach * 2.5);
        if (shore) add(shore.angle, coast.weight * Math.exp(-((shore.d / coast.reach) ** 2)));
        // slopes: along the contour line, at a right angle to the way down
        if (input.height) {
          const h = slope.span / 2;
          const gx = (input.height(p[0] + h, p[1]) - input.height(p[0] - h, p[1])) / slope.span;
          const gz = (input.height(p[0], p[1] + h) - input.height(p[0], p[1] - h)) / slope.span;
          const g = Math.hypot(gx, gz);
          const t = Math.min(1, Math.max(0, (g - slope.flat) / (slope.steep - slope.flat)));
          if (t > 0) add(Math.atan2(gz, gx) + Math.PI / 2, slope.weight * t * t * (3 - 2 * t));
        }
        // the noise bends the blended direction
        const a = ampW > 0 ? amp / ampW : 0;
        if (a > 0 && (c || s)) {
          const n = noise(p[0] / bend.scale, p[1] / bend.scale) * 0.7 + noise(p[0] / (bend.scale / 2.3) + 31, p[1] / (bend.scale / 2.3) - 17) * 0.3;
          const turn = 4 * ((n * a * Math.PI) / 180);
          const [cc, ss] = [Math.cos(turn), Math.sin(turn)];
          [c, s] = [c * cc - s * ss, c * ss + s * cc];
        }
        this.c[r * this.cols + k] = c;
        this.s[r * this.cols + k] = s;
      }
    for (let pass = 0; pass < FIELD.smooth; pass++) {
      this.blur(this.c);
      this.blur(this.s);
    }
  }

  /** One pass of a 3×3 box blur (edges kept). */
  private blur(a: Float32Array) {
    const src = a.slice();
    const { cols, rows } = this;
    for (let r = 1; r + 1 < rows; r++)
      for (let k = 1; k + 1 < cols; k++) {
        let sum = 0;
        for (let dr = -1; dr <= 1; dr++) for (let dk = -1; dk <= 1; dk++) sum += src[(r + dr) * cols + k + dk];
        a[r * cols + k] = sum / 9;
      }
  }

  /** The street direction at `p` (radians, modulo 90°: the streets across run at θ + 90°), or null outside the field or where it has no direction. */
  angle(p: P): number | null {
    const fx = (p[0] - this.x0) / FIELD.cell;
    const fz = (p[1] - this.z0) / FIELD.cell;
    const k = Math.floor(fx);
    const r = Math.floor(fz);
    if (k < 0 || r < 0 || k + 1 >= this.cols || r + 1 >= this.rows) return null;
    const tx = fx - k;
    const tz = fz - r;
    const at = (a: Float32Array) => {
      const i = r * this.cols + k;
      const top = a[i] + (a[i + 1] - a[i]) * tx;
      const bottom = a[i + this.cols] + (a[i + this.cols + 1] - a[i + this.cols]) * tx;
      return top + (bottom - top) * tz;
    };
    const c = at(this.c);
    const s = at(this.s);
    if (Math.hypot(c, s) < 1e-6) return null;
    return Math.atan2(s, c) / 4;
  }
}
