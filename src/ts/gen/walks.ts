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
  /** An elevated deck: it cuts no sidewalk under it. */
  over?: boolean;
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

/** A road for the seafront: its center line, width and whether it is a bridge (which has railings). */
export interface ShoreStreet {
  pts: P[];
  width: number;
  bridge: boolean;
  /** An elevated deck: no seafront of its own, and the seafront of the street under it may run beneath it. */
  over?: boolean;
  /** How far past the road's edge the sea must come (default `SEAFRONT.reach`). */
  reach?: number;
}

/** The seafront's sidewalk width (m), how far past the road's edge the sea must come to make one, and the sampling step. */
const SEAFRONT = { walk: 3, reach: 9, step: 3, minRun: 6 };

/**
 * The seafront (a malecón): wherever a road without sidewalks runs with the sea a few meters past
 * its edge, a sidewalk on that side and a low wall along the sidewalk's outer edge, between the
 * street and the water. Cut where it would cross another road. `sea` says where the sea is.
 */
export function seafront(streets: ShoreStreet[], sea: (p: P) => boolean): { walks: Walk[]; walls: number[][] } {
  const grid = new Grid<[P, P, number, number]>(20);
  streets.forEach((s, i) => {
    if (s.over) return;
    for (let k = 1; k < s.pts.length; k++) grid.addSegment(s.pts[k - 1], s.pts[k], [s.pts[k - 1], s.pts[k], s.width, i]);
  });
  const onOther = (p: P, own: number) => {
    for (const [a, b, w, i] of grid.near(p[0], p[1], 20)) if (i !== own && closestOnSegment(p, a, b).d < w / 2 + 0.4) return true;
    return false;
  };
  const walks: Walk[] = [];
  const walls: number[][] = [];
  streets.forEach((s, i) => {
    if (s.bridge || s.over || s.pts.length < 2) return;
    // the center line every few meters, so the three offset lines below stay side by side
    const center: P[] = [s.pts[0]];
    for (let k = 1; k < s.pts.length; k++) {
      const n = Math.max(1, Math.round(dist(s.pts[k - 1], s.pts[k]) / SEAFRONT.step));
      for (let j = 1; j <= n; j++) center.push(lerp(s.pts[k - 1], s.pts[k], j / n));
    }
    for (const side of [-1, 1]) {
      const walk = offsetLine(center, side * (s.width / 2 + SEAFRONT.walk / 2));
      const wall = offsetLine(center, side * (s.width / 2 + SEAFRONT.walk));
      const probe = offsetLine(center, side * (s.width / 2 + (s.reach ?? SEAFRONT.reach)));
      let run: number[] = [];
      const flush = () => {
        if (run.length >= SEAFRONT.minRun) {
          walks.push([SEAFRONT.walk, flat(run.map((k) => walk[k]))]);
          walls.push(flat(run.map((k) => wall[k])));
        }
        run = [];
      };
      for (let k = 0; k < center.length; k++) {
        if (sea(probe[k]) && !onOther(walk[k], i) && !onOther(wall[k], i)) run.push(k);
        else flush();
      }
      flush();
    }
  });
  return { walks, walls };
}
