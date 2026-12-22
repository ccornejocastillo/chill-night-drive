import { closestOnSegment, dist, lerp, type P } from './geom';
import type { Network, Way } from './network';

// Interchanges on an elevated road (docs/design.md §4.6, step 2): at a few avenues that meet the
// street under the deck, four one-way ramps join the deck to that junction, an exit and an entrance
// for each direction. Traffic keeps right, so each direction's ramps leave from its own side of the
// deck: on the land side they come down beside the deck, on the bay side they run out over the
// water. Either way they end at the junction, the bay side's passing under the deck to reach it.

export const RAMP = {
  /** One lane and its edges, meters. */
  width: 5,
  lanes: 1,
  maxspeed: 50,
  /** Grade down from the deck. */
  grade: 0.07,
  /** At grade for this long at the junction. */
  flat: 20,
  /** Along the deck over this long where it leaves it, sharing its surface. */
  taper: 60,
  /** From the junction out to beside the deck over this long. */
  curve: 45,
  /** Ramp's middle line from the deck's: on the land side, and on the bay side (past the seawall). */
  land: 10,
  bay: 12.5,
  /** A ramp lower than this over its junction is a road on the ground (or a low bridge over the water); higher, it is elevated. */
  elevated: 1.5,
  /** Streets meeting the street under the deck where a ramp is too low to pass over (within this of the junction) lose their last block. */
  clear: 90,
  /** Points every this many meters. */
  step: 5,
  /** The junction stands this close to the deck's middle line at most (the street is right under it). */
  under: 1.5,
  /** An avenue: a street at least this wide. */
  avenue: 9.5,
};

/** The way of a ramp: one lane, one way, off the autopilot's main roads. */
export function rampWay(name: string): Way {
  return { name, lanes: RAMP.lanes, width: RAMP.width, oneway: true, maxspeed: RAMP.maxspeed, main: false, rank: 1, sidewalks: 'none', grade: RAMP.grade };
}

/** A polyline walked by distance. */
class Line {
  readonly at: number[] = [0];
  constructor(readonly pts: P[]) {
    for (let i = 1; i < pts.length; i++) this.at.push(this.at[i - 1] + dist(pts[i - 1], pts[i]));
  }
  get length() {
    return this.at[this.at.length - 1];
  }
  /** The point at `s` and the unit direction there. */
  point(s: number): { p: P; d: P } {
    const { pts, at } = this;
    let i = 1;
    while (i < at.length - 1 && at[i] < s) i++;
    const l = at[i] - at[i - 1] || 1;
    const t = Math.min(1, Math.max(0, (s - at[i - 1]) / l));
    return { p: lerp(pts[i - 1], pts[i], t), d: [(pts[i][0] - pts[i - 1][0]) / l, (pts[i][1] - pts[i - 1][1]) / l] };
  }
  /** Distance along the line of the point nearest `p`, and how far `p` is from it. */
  project(p: P): { s: number; d: number } {
    let best = { s: 0, d: Infinity };
    for (let i = 1; i < this.pts.length; i++) {
      const c = closestOnSegment(p, this.pts[i - 1], this.pts[i]);
      if (c.d < best.d) best = { s: this.at[i - 1] + c.t * (this.at[i] - this.at[i - 1]), d: c.d };
    }
    return best;
  }
  /** The line with a point inserted at each of `ss` (unless one is already within a meter). */
  withPoints(ss: number[]): P[] {
    const out = this.pts.slice();
    for (const s of ss) {
      const { p } = this.point(s);
      let i = 1;
      while (i < this.at.length - 1 && this.at[i] < s) i++;
      if (Math.min(Math.abs(this.at[i] - s), Math.abs(this.at[i - 1] - s)) < 1) continue;
      out.splice(out.indexOf(this.pts[i]), 0, p);
    }
    return out;
  }
}

/** The height of a laid road (`pts`, heights `y`) at the point of it nearest `p`. */
export function heightOn(pts: P[], y: number[], p: P): number {
  const line = new Line(pts);
  const { s } = line.project(p);
  let i = 1;
  while (i < line.at.length - 1 && line.at[i] < s) i++;
  const t = Math.min(1, Math.max(0, (s - line.at[i - 1]) / (line.at[i] - line.at[i - 1] || 1)));
  return y[i - 1] + (y[i] - y[i - 1]) * t;
}

/** The length of a ramp, from the junction to where it meets the deck's middle line. */
export const rampLength = (deck: number) => RAMP.flat + (deck + 1) / RAMP.grade + RAMP.taper;

export interface Interchange {
  /** The junction (a node of the network). */
  p: P;
  /** Where it is along the deck, meters. */
  s: number;
  /** The avenue meeting there. */
  avenue: string;
}

/**
 * Picks `count` interchanges along a deck: junctions on the street under it (`under`, the way's
 * name) where an avenue (`minWidth` wide or more) meets it, right under the deck, far enough from
 * its ends for the ramps to fit, nearest even spacing along it. Cuts the last block of the streets
 * that meet the street under the deck where a land-side ramp is too low to pass over them.
 */
export function interchanges(deckPts: P[], deck: number, under: string, net: Network, count: number, minWidth: number): Interchange[] {
  const line = new Line(deckPts);
  const L = rampLength(deck);
  // where the deck stands at its full height: past its own ramps at both ends
  const margin = 30 + 60 + deck / 0.05;
  const u = net.ways.findIndex((w) => w.name === under);
  if (u < 0) return [];
  const onUnder = net
    .junctions()
    .filter((j) => j.ways.includes(u))
    .map((j) => ({ ...j, ...line.project(j.p) }))
    .filter((j) => j.d < RAMP.under);
  const candidates = onUnder.filter(
    (j) => j.s - L > margin && j.s + L < line.length - margin && j.ways.some((w) => w !== u && net.ways[w].width >= minWidth),
  );
  const picked: typeof candidates = [];
  for (let k = 1; k <= count; k++) {
    const target = (line.length * k) / (count + 1);
    const best = candidates
      .filter((c) => picked.every((p) => Math.abs(p.s - c.s) > 2 * L))
      .sort((a, b) => Math.abs(a.s - target) - Math.abs(b.s - target))[0];
    if (best) picked.push(best);
  }
  for (const j of picked)
    for (const o of onUnder) {
      const gap = Math.abs(o.s - j.s);
      if (o.node !== j.node && gap < RAMP.clear) net.cutBranches(o.node, u);
    }
  return picked
    .sort((a, b) => a.s - b.s)
    .map((j) => ({ p: j.p, s: j.s, avenue: net.ways[j.ways.find((w) => w !== u && net.ways[w].width >= minWidth)!].name }));
}

export interface Ramp {
  name: string;
  /** Its points, in the direction of travel, and each one's distance from the junction (`u`). */
  pts: P[];
  u: number[];
  /** Where it meets the deck, meters along the deck. */
  s: number;
  /** On the side of the water. */
  bay: boolean;
  /** An exit (from the deck to the junction: its first point is on the deck) or an entrance (its last). */
  exit: boolean;
}

/**
 * The four ramps of an interchange on a deck (`deckPts`, its middle line). `onLand` says which side
 * of the deck is land. Each ramp runs from its junction (at the interchange) to the deck's middle
 * line `rampLength(deck)` meters along it: an exit from the deck to the junction, an entrance from
 * the junction to the deck.
 */
export function rampsAt(deckPts: P[], ic: Interchange, deck: number, onLand: (p: P) => boolean): Ramp[] {
  const line = new Line(deckPts);
  const L = rampLength(deck);
  const { p, d } = line.point(ic.s);
  // the right of travel along the deck's direction is (−dz, dx) with x east and z south
  const right: P = [-d[1], d[0]];
  const landRight = onLand([p[0] + right[0] * 15, p[1] + right[1] * 15]);
  const out: Ramp[] = [];
  // traffic along the deck's direction keeps right, so its ramps are on the right; the other way, on the left
  for (const along of [1, -1]) {
    const side = along; // +1: right of the deck's direction
    const bay = (side > 0) !== landRight;
    const reach = bay ? RAMP.bay : RAMP.land;
    for (const exit of [true, false]) {
      // an exit leaves the deck before the junction (in the direction of travel), an entrance after it
      const dir = exit ? -along : along;
      const n = Math.ceil(L / RAMP.step);
      const pts: P[] = [];
      const us: number[] = [];
      for (let k = 0; k <= n; k++) {
        const u = (L * k) / n;
        const { p: q, d: t } = line.point(ic.s + dir * u);
        const nrm: P = [-t[1], t[0]];
        const ease = (x: number) => {
          const c = Math.min(1, Math.max(0, x));
          return c * c * (3 - 2 * c);
        };
        const o = side * reach * ease(u / RAMP.curve) * (1 - ease((u - (L - RAMP.taper)) / RAMP.taper));
        pts.push([q[0] + nrm[0] * o, q[1] + nrm[1] * o]);
        us.push(u);
      }
      // the junction end exactly on the junction
      pts[0] = ic.p;
      if (exit) {
        pts.reverse();
        us.reverse();
      }
      out.push({ name: `${ic.avenue} ${exit ? 'Exit' : 'Entrance'}`, pts, u: us, s: ic.s + dir * L, bay, exit });
    }
  }
  return out;
}

/** The deck's middle line with a point where each ramp meets it (so the ramps share a vertex with it). */
export function deckWithRamps(deckPts: P[], ramps: Ramp[]): P[] {
  const line = new Line(deckPts);
  const withPts = line.withPoints(ramps.map((r) => r.s).sort((a, b) => a - b));
  // each ramp's deck end onto the deck's point there
  for (const r of ramps) {
    const end = r.exit ? 0 : r.pts.length - 1;
    const q = line.point(r.s).p;
    const near = withPts.reduce((b, x) => (dist(x, q) < dist(b, q) ? x : b), withPts[0]);
    r.pts[end] = near;
  }
  return withPts;
}

/**
 * A ramp's heights at its points: at grade (`yJ`, the junction's height) for `RAMP.flat` meters,
 * then up at `RAMP.grade` until it meets the deck (`deckY`, the deck's height at each point's place
 * along it), and on the deck's surface from there.
 */
export function rampProfile(u: number[], yJ: number, deckY: number[]): number[] {
  return u.map((x, k) => Math.min(deckY[k], yJ + RAMP.grade * Math.max(0, x - RAMP.flat)));
}

/**
 * A ramp cut into pieces by what each stands on: the ground near the junction, a low bridge where
 * that is over the water, and an elevated road where it is `RAMP.elevated` meters or more over the
 * junction. Consecutive pieces share their end point.
 */
export function rampPieces(r: Ramp, wet: (p: P) => boolean): { pts: P[]; u: number[]; deck: 0 | 1 | 2 }[] {
  const pieces: { pts: P[]; u: number[]; deck: 0 | 1 | 2 }[] = [];
  const high = RAMP.flat + RAMP.elevated / RAMP.grade;
  const kindAt = (p: P, u: number): 0 | 1 | 2 => (u >= high ? 2 : wet(p) ? 1 : 0);
  r.pts.forEach((p, k) => {
    const kind = kindAt(p, r.u[k]);
    const last = pieces[pieces.length - 1];
    if (last && last.deck === kind) {
      last.pts.push(p);
      last.u.push(r.u[k]);
    } else {
      if (last) pieces.push({ pts: [last.pts[last.pts.length - 1], p], u: [last.u[last.u.length - 1], r.u[k]], deck: kind });
      else pieces.push({ pts: [p], u: [r.u[k]], deck: kind });
    }
  });
  // a piece of a single point is no road: fold it into its neighbor
  return pieces.filter((piece) => piece.pts.length > 1);
}

