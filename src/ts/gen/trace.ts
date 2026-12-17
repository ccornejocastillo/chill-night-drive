import type { CrossField } from './field';
import { dist, Grid, type P } from './geom';

// Streets traced along the cross field (docs/design.md §4.5, "Street network"), as evenly spaced
// streamlines (Jobard and Lefer, "Creating Evenly-Spaced Streamlines of Arbitrary Density", 1997),
// the way Chen et al. (2008) trace streets on their tensor fields. A street starts from a road
// already there, follows the field, and stops at the edge of the built area or where it would run
// too close beside another street (the field's directions converge there); then it carries on a
// little to meet the nearest street across its way, so it ends in a T-junction rather than nowhere.

export const TRACE = {
  /** Integration step, meters. */
  step: 4,
  /** A street stops when another one runs beside it closer than this share of its spacing. */
  test: 0.65,
  /** A new street starts only where no street runs beside it closer than this share of its spacing. */
  start: 0.9,
  /** Streets shorter than this share of their spacing are dropped. */
  min: 0.6,
  /** At most this long, meters. */
  max: 2500,
  /** Directions within this (|cos|) count as running beside each other. */
  parallel: 0.8,
  /** A street that stops carries on up to this share of its spacing to meet a street across its way. */
  reach: 1.1,
  /** A street turning more than this in all (radians) stops: it would curl round a point where the field has no direction. */
  turn: 2.2,
  /** Lines are simplified to within this, meters. */
  tolerance: 0.4,
};

export interface TraceInput {
  field: CrossField;
  /** Where streets may run (built districts, on land). */
  inside: (p: P) => boolean;
  /**
   * Spacing between neighbouring streets starting at `p` in direction `angle` (meters): the
   * district's spacing along or across its grid.
   */
  spacing: (p: P, angle: number) => number;
  /** Roads already there: streets start from them and keep their distance from them. */
  roads: P[][];
  /** Streets shorter than this share of their spacing are dropped (default `TRACE.min`). */
  min?: number;
}

interface Sample {
  p: P;
  /** Unit direction. */
  d: P;
  line: number;
}

/** Of the four street directions at angle θ (θ + k·90°), the one nearest `dir`. */
function nearest(theta: number, dir: P): P {
  let best: P = [Math.cos(theta), Math.sin(theta)];
  let bestDot = -Infinity;
  for (let k = 0; k < 4; k++) {
    const a = theta + (k * Math.PI) / 2;
    const v: P = [Math.cos(a), Math.sin(a)];
    const dot = v[0] * dir[0] + v[1] * dir[1];
    if (dot > bestDot) {
      bestDot = dot;
      best = v;
    }
  }
  return best;
}

/** Douglas–Peucker simplification. */
export function simplifyLine(pts: P[], tol: number): P[] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    const [a, b] = [pts[i], pts[j]];
    const l = dist(a, b) || 1;
    let worst = -1;
    let far = tol;
    for (let k = i + 1; k < j; k++) {
      const off = Math.abs((b[0] - a[0]) * (pts[k][1] - a[1]) - (b[1] - a[1]) * (pts[k][0] - a[0])) / l;
      if (off > far) {
        far = off;
        worst = k;
      }
    }
    if (worst >= 0) {
      keep[worst] = 1;
      stack.push([i, worst], [worst, j]);
    }
  }
  return pts.filter((_, k) => keep[k]);
}

/** Traces the streets; returns their polylines. */
export function traceStreets(input: TraceInput): P[][] {
  const { field, inside, spacing, roads } = input;
  const samples = new Grid<Sample>(20);
  const addSamples = (pts: P[], line: number) => {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      const l = dist(a, b) || 1;
      samples.add(pts[i][0], pts[i][1], { p: pts[i], d: [(b[0] - a[0]) / l, (b[1] - a[1]) / l], line });
    }
  };
  // roads are sampled densely, so streets measure their distance from them
  const dense = (pts: P[]) => {
    const out: P[] = [];
    for (let i = 1; i < pts.length; i++) {
      const n = Math.max(1, Math.ceil(dist(pts[i - 1], pts[i]) / TRACE.step));
      for (let k = i === 1 ? 0 : 1; k <= n; k++) out.push([pts[i - 1][0] + ((pts[i][0] - pts[i - 1][0]) * k) / n, pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * k) / n]);
    }
    return out;
  };
  /** Is a street running beside direction `d` within `r` of `p` (not line `own`, or its last `skip` meters)? */
  const crowded = (p: P, d: P, r: number, own: number, ownFrom = Infinity) => {
    for (const s of samples.near(p[0], p[1], r)) {
      if (s.line === own && ownFrom === Infinity) continue;
      if (Math.abs(s.d[0] * d[0] + s.d[1] * d[1]) < TRACE.parallel) continue;
      if (dist(s.p, p) >= r) continue;
      if (s.line === own && dist(s.p, p) < ownFrom) continue;
      return true;
    }
    return false;
  };
  /** The first street crossing ahead of `p` along `d` within `reach` meters, if any. */
  const meet = (p: P, d: P, reach: number, own: number): P | null => {
    for (let t = TRACE.step / 2; t <= reach; t += TRACE.step / 2) {
      const q: P = [p[0] + d[0] * t, p[1] + d[1] * t];
      for (const s of samples.near(q[0], q[1], TRACE.step)) {
        if (s.line === own) continue;
        if (Math.abs(s.d[0] * d[0] + s.d[1] * d[1]) > TRACE.parallel) continue;
        if (dist(s.p, q) < TRACE.step * 0.75) return s.p;
      }
    }
    return null;
  };

  const lines: P[][] = [];
  let id = 0;
  const seeds: { p: P; d: P }[] = [];
  const seedAlong = (pts: P[], gap: (p: P) => number, across: boolean) => {
    let next = 0;
    let run = 0;
    for (let i = 1; i < pts.length; i++) {
      run += dist(pts[i - 1], pts[i]);
      if (run < next) continue;
      const p = pts[i];
      const a = pts[i - 1];
      const l = dist(a, p) || 1;
      const t: P = [(p[0] - a[0]) / l, (p[1] - a[1]) / l];
      const n: P = [-t[1], t[0]];
      if (across) seeds.push({ p, d: n }, { p, d: [-n[0], -n[1]] });
      else {
        const g = gap(p);
        seeds.push({ p: [p[0] + n[0] * g, p[1] + n[1] * g], d: t }, { p: [p[0] - n[0] * g, p[1] - n[1] * g], d: t });
      }
      next = run + gap(p);
    }
  };
  for (const r of roads) {
    const pts = dense(r);
    addSamples(pts, id++);
    seedAlong(pts, (p) => spacing(p, Math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0]) + Math.PI / 2), true);
  }

  /** Traces one way from `p`, first towards `d`; returns the points after `p`. */
  const half = (p: P, d: P, gap: number, line: number): P[] => {
    const out: P[] = [];
    let cur = p;
    let dir = d;
    let run = 0;
    let turned = 0;
    let stopped = false;
    while (run < TRACE.max / 2) {
      const t0 = field.angle(cur);
      if (t0 === null) break;
      const v0 = nearest(t0, dir);
      const mid: P = [cur[0] + (v0[0] * TRACE.step) / 2, cur[1] + (v0[1] * TRACE.step) / 2];
      const t1 = field.angle(mid);
      if (t1 === null) break;
      const v = nearest(t1, v0);
      const next: P = [cur[0] + v[0] * TRACE.step, cur[1] + v[1] * TRACE.step];
      if (!inside(next)) {
        // one step out of the area: it reaches the road along the edge, and the bit past it is cut off
        out.push(next);
        break;
      }
      // too close beside another street (or itself, coming back round)
      if (crowded(next, v, gap * TRACE.test, line, run > gap * 2 ? gap * 2 : Infinity)) {
        stopped = true;
        dir = v;
        cur = next;
        break;
      }
      turned += Math.abs(Math.atan2(dir[0] * v[1] - dir[1] * v[0], dir[0] * v[0] + dir[1] * v[1]));
      if (turned > TRACE.turn) break;
      out.push(next);
      cur = next;
      dir = v;
      run += TRACE.step;
    }
    if (stopped) {
      const q = meet(out.length ? out[out.length - 1] : p, dir, gap * TRACE.reach, line);
      if (q) out.push(q);
    }
    return out;
  };

  while (seeds.length) {
    const seed = seeds.shift()!;
    if (!inside(seed.p)) continue;
    const theta = field.angle(seed.p);
    if (theta === null) continue;
    const d = nearest(theta, seed.d);
    const gap = spacing(seed.p, Math.atan2(d[1], d[0]));
    if (crowded(seed.p, d, gap * TRACE.start, -1)) continue;
    const line = id++;
    const fwd = half(seed.p, d, gap, line);
    const back = half(seed.p, [-d[0], -d[1]], gap, line);
    const pts = [...back.reverse(), seed.p, ...fwd];
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += dist(pts[i - 1], pts[i]);
    if (len < gap * (input.min ?? TRACE.min)) continue;
    addSamples(pts, line);
    lines.push(simplifyLine(pts, TRACE.tolerance));
    // new streets across this one, and beside it at its spacing
    seedAlong(pts, (p) => spacing(p, Math.atan2(d[0], -d[1])), true);
    seedAlong(pts, () => gap, false);
  }
  return lines;
}
