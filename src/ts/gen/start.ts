import type { Start, Welcome } from '../types';
import { closestOnSegment, dist, lerp, type P } from './geom';

/** How far the welcome sign stands from the road's edge, meters. */
const SIGN_SIDE = 3;

/**
 * Where the game starts (docs/design.md §4.5): the skeleton's `start` line, from where the car
 * stands towards where it faces, snapped to the nearest road (`roads`: each road's width and
 * polyline). The car faces along that road, the way the line points. The welcome sign stands `ahead`
 * meters further along the same road, `SIGN_SIDE` meters off its right edge (Chile drives on the
 * right) or, with `onLeft`, off its left edge (where the right side is built up), facing the car.
 * Returns null without roads.
 */
export function startOn(
  roads: { width: number; pts: P[] }[],
  line: P[],
  ahead: number,
  onLeft = false,
): { start: Start; welcome: Welcome } | null {
  const from = line[0];
  const toward = line[line.length - 1];
  let best: { road: number; seg: number; q: P; d: number } | null = null;
  roads.forEach((r, road) => {
    for (let seg = 0; seg + 1 < r.pts.length; seg++) {
      const { q, d } = closestOnSegment(from, r.pts[seg], r.pts[seg + 1]);
      if (!best || d < best.d) best = { road, seg, q, d };
    }
  });
  if (!best) return null;
  const { road, seg, q } = best as { road: number; seg: number; q: P; d: number };
  const pts = roads[road].pts;
  const a = pts[seg];
  const b = pts[seg + 1];
  // the way the line points decides which way along the road the car faces
  const forward = (b[0] - a[0]) * (toward[0] - from[0]) + (b[1] - a[1]) * (toward[1] - from[1]) >= 0;
  const heading = forward ? Math.atan2(b[1] - a[1], b[0] - a[0]) : Math.atan2(a[1] - b[1], a[0] - b[0]);

  // walk `ahead` meters along the road from q, the way the car faces (stopping at the road's end)
  const path: P[] = forward ? [q, ...pts.slice(seg + 1)] : [q, ...pts.slice(0, seg + 1).reverse()];
  let left = ahead;
  let at: P = path[path.length - 1];
  let dir = heading;
  for (let i = 0; i + 1 < path.length; i++) {
    const l = dist(path[i], path[i + 1]);
    if (l === 0) continue;
    dir = Math.atan2(path[i + 1][1] - path[i][1], path[i + 1][0] - path[i][0]);
    if (l >= left) {
      at = lerp(path[i], path[i + 1], left / l);
      break;
    }
    left -= l;
  }
  // right of travel is (−sin h, cos h): x east, z south, a heading turning right as it grows
  const side = (roads[road].width / 2 + SIGN_SIDE) * (onLeft ? -1 : 1);
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  return {
    start: [r1(q[0]), r1(q[1]), r3(heading), road],
    // the panel faces back along the road, towards the coming car
    welcome: [r1(at[0] - Math.sin(dir) * side), r1(at[1] + Math.cos(dir) * side), r3(dir + Math.PI)],
  };
}
