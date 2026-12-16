import type { Walk } from '../types';
import { closestOnSegment, dist, Grid, lerp, offsetLine, type P } from './geom';

// Sidewalks on both sides of streets, cut where they would run over another carriageway or into the
// water, as the OSM pipeline does (docs/design.md §4.3 `walks`).

export interface WalkStreet {
  pts: P[];
  width: number;
  /** Sidewalk width, or 0 for none. */
  sidewalk: number;
  /** Where a sidewalk point may go (inside a built district, not in the water…). */
  allowed: (p: P) => boolean;
}

const flat = (pts: P[]) => pts.flatMap(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10]);

export function sidewalks(streets: WalkStreet[]): Walk[] {
  const grid = new Grid<[P, P, number, number]>(20);
  streets.forEach((s, i) => {
    for (let k = 1; k < s.pts.length; k++) grid.addSegment(s.pts[k - 1], s.pts[k], [s.pts[k - 1], s.pts[k], s.width, i]);
  });
  const onRoad = (p: P, own: number) => {
    for (const [a, b, w, i] of grid.near(p[0], p[1], 20)) if (i !== own && closestOnSegment(p, a, b).d < w / 2 + 0.4) return true;
    return false;
  };
  const out: Walk[] = [];
  streets.forEach((s, i) => {
    if (!s.sidewalk) return;
    for (const side of [-1, 1]) {
      const line = offsetLine(s.pts, side * (s.width / 2 + s.sidewalk / 2));
      // every 1.5 m, keeping the free stretches; every 4th point is kept in the output
      const dense: P[] = [];
      for (let k = 1; k < line.length; k++) {
        const n = Math.max(1, Math.round(dist(line[k - 1], line[k]) / 1.5));
        for (let j = 0; j < n; j++) dense.push(lerp(line[k - 1], line[k], j / n));
      }
      dense.push(line[line.length - 1]);
      let run: P[] = [];
      const flush = () => {
        if (run.length >= 3) {
          const thin = run.filter((_, j) => j % 4 === 0);
          if ((run.length - 1) % 4) thin.push(run[run.length - 1]);
          out.push([s.sidewalk, flat(thin)]);
        }
        run = [];
      };
      for (const p of dense) {
        if (s.allowed(p) && !onRoad(p, i)) run.push(p);
        else flush();
      }
      flush();
    }
  });
  return out;
}
