import { closestOnSegment, dist, type P } from './geom';

// The dirt tracks of a generated city (docs/design.md §4.5): from the edge of a road to a place off the streets.

/** A smooth line through `pts`, a point every `step` meters or so (a Catmull-Rom spline). */
export function smooth(pts: P[], step: number): P[] {
  const out: P[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [b, c] = [pts[i], pts[i + 1]];
    const [a, d] = [pts[i - 1] ?? b, pts[i + 2] ?? c];
    const n = Math.max(1, Math.round(dist(b, c) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const at = (q: 0 | 1) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t);
      out.push([at(0), at(1)]);
    }
  }
  return [...out, pts[pts.length - 1]];
}

/** A track's line: from the edge of the nearest of the `roads` to its first point (never a bridge: leave those out), smoothed to its end. */
export function trackFrom(pts: P[], roads: { pts: P[]; width: number }[]): P[] {
  let best = { d: Infinity, q: pts[0], half: 0 };
  for (const { pts: r, width } of roads)
    for (let i = 0; i + 1 < r.length; i++) {
      const { q, d } = closestOnSegment(pts[0], r[i], r[i + 1]);
      if (d < best.d) best = { d, q, half: width / 2 };
    }
  const line = smooth([best.q, ...pts.slice(1)], 2);
  // what of it is on the road is the road's
  const first = line.findIndex((p) => dist(p, best.q) >= best.half);
  if (first < 1) throw new Error('skeleton: a track is shorter than half its road');
  const [a, b] = [line[first - 1], line[first]];
  const t = (best.half - dist(a, best.q)) / (dist(b, best.q) - dist(a, best.q) || 1);
  return [[a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], ...line.slice(first)];
}
