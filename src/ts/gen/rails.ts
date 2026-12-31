import { closestOnSegment, dist, type P, segmentCross } from './geom';
import { smooth } from './tracks';

// The railway of a generated city (docs/design.md §4.5): one line, along the coast, crossing the streets at grade.

/**
 * How far from the middle of the line each thing keeps (its nearest point), meters. The ground is leveled for it
 * up to `bed`, and never above it up to `clear` past that; a dirt track is level up to `level` on each side of it.
 */
export const RAIL = { half: 1.9, bed: 4.4, clear: 9, level: 3, building: 5.5, tree: 5, walk: 2.6, grade: 0.025 };

/**
 * The hill the line goes into at each end, meters: `from` past the end the ground begins to rise (the portal's own
 * walls hold it back until there), `high` more than it was, `flat` to each side of the line before it falls, and
 * `long` from the end to its foot at the back. It falls `slope` (rise over run); at the front, `front`.
 */
export const HILL = { from: 8, high: 8.6, flat: 6, long: 66, slope: 0.5, front: 1.1 };

/** How much the hill past a line's end adds to the ground at `p`; `ends` are those ends, with the way into the hill (a unit vector). */
export function hill(ends: { p: P; into: P }[]): (p: P) => number {
  const { from, high, flat, long, slope, front } = HILL;
  return ([x, z]) => {
    let best = 0;
    for (const { p, into } of ends) {
      const [dx, dz] = [x - p[0], z - p[1]];
      const along = dx * into[0] + dz * into[1];
      const aside = Math.max(0, Math.abs(dx * into[1] - dz * into[0]) - flat);
      best = Math.max(best, Math.min(high, (along - from) * front, (long - along) * slope) - aside * slope);
    }
    // (its top rounded off)
    return best <= 0 ? 0 : high * (1 - (1 - best / high) ** 1.35);
  };
}

/** Both ends of a line, and the way it would go on past each. */
export function lineEnds(line: P[]): { p: P; into: P }[] {
  const way = (p: P, from: P) => {
    const l = dist(p, from) || 1;
    return { p, into: [(p[0] - from[0]) / l, (p[1] - from[1]) / l] as P };
  };
  return [way(line[0], line[1]), way(line[line.length - 1], line[line.length - 2])];
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Where the railway crosses a street: the point, the line's direction there and the street (its index). */
export interface RailCrossing {
  p: P;
  angle: number;
  road: number;
}

/**
 * The railway's line, smoothed through its points, and its crossings with the `roads` (their lines). The crossing
 * is a point of both lines (the roads', changed in place), as a junction is, so both get the same height there.
 */
export function layRail(drawn: P[], roads: (P[] | null)[]): { line: P[]; crossings: RailCrossing[] } {
  const line = smooth(drawn, 10).map(([x, z]): P => [r1(x), r1(z)]);
  const crossings: RailCrossing[] = [];
  const out: P[] = [line[0]];
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i], line[i + 1]];
    const here: { t: number; p: P }[] = [];
    roads.forEach((road, r) => {
      if (!road) return;
      for (let k = 0; k + 1 < road.length; k++) {
        const hit = segmentCross(a, b, road[k], road[k + 1]);
        if (!hit) continue;
        const p: P = [r1(a[0] + (b[0] - a[0]) * hit[0]), r1(a[1] + (b[1] - a[1]) * hit[0])];
        // (at a point of the road already there, no other is made)
        const near = [road[k], road[k + 1]].find((q) => dist(p, q) < 0.5);
        const at = near ?? p;
        if (crossings.some((c) => c.road === r && dist(c.p, at) < 1)) continue;
        if (!near) road.splice(k + 1, 0, p);
        here.push({ t: hit[0], p: at });
        crossings.push({ p: at, angle: Math.atan2(b[1] - a[1], b[0] - a[0]), road: r });
        break;
      }
    });
    here.sort((q, s) => q.t - s.t);
    for (const { p } of here) if (dist(p, out[out.length - 1]) > 0.05) out.push(p);
    if (dist(b, out[out.length - 1]) > 0.05) out.push(b);
  }
  return { line: out, crossings };
}

/** How far a point is from any of the `lines`, up to `max` meters. */
export function railDistance(lines: P[][]): (p: P, max: number) => number {
  const CELL = 40;
  const grid = new Map<string, [P, P][]>();
  for (const line of lines)
    for (let i = 0; i + 1 < line.length; i++) {
      const [a, b] = [line[i], line[i + 1]];
      for (let x = Math.floor(Math.min(a[0], b[0]) / CELL); x <= Math.floor(Math.max(a[0], b[0]) / CELL); x++)
        for (let z = Math.floor(Math.min(a[1], b[1]) / CELL); z <= Math.floor(Math.max(a[1], b[1]) / CELL); z++) grid.set(`${x},${z}`, [...(grid.get(`${x},${z}`) ?? []), [a, b]]);
    }
  return (p, max) => {
    let best = max;
    const n = Math.ceil(max / CELL);
    const [cx, cz] = [Math.floor(p[0] / CELL), Math.floor(p[1] / CELL)];
    for (let x = cx - n; x <= cx + n; x++) for (let z = cz - n; z <= cz + n; z++) for (const [a, b] of grid.get(`${x},${z}`) ?? []) best = Math.min(best, closestOnSegment(p, a, b).d);
    return best;
  };
}

/** The parts of a line where `keep` holds, looked at every half meter; short scraps are dropped. */
export function partsWhere(line: P[], keep: (p: P) => boolean): P[][] {
  // (most lines are whole)
  const dense: { p: P; own: boolean }[] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const n = Math.max(1, Math.ceil(dist(line[i], line[i + 1]) / 0.5));
    for (let k = 0; k < n; k++) dense.push({ p: [line[i][0] + ((line[i + 1][0] - line[i][0]) * k) / n, line[i][1] + ((line[i + 1][1] - line[i][1]) * k) / n], own: k === 0 });
  }
  dense.push({ p: line[line.length - 1], own: true });
  const ok = dense.map(({ p }) => keep(p));
  if (ok.every(Boolean)) return [line];
  const parts: P[][] = [];
  let run: P[] = [];
  dense.forEach(({ p, own }, i) => {
    if (ok[i] && (own || !run.length || !ok[i + 1])) run.push(p);
    if ((!ok[i] || i === dense.length - 1) && run.length) {
      if (run.length > 1 && dist(run[0], run[run.length - 1]) > 1) parts.push(run);
      run = [];
    }
  });
  return parts;
}
