import { TRAFFIC } from '../config';
import { laneOffsets } from '../drive/lanes';
import type { Road } from '../types';

// The streets as traffic drives them (docs/design.md §5.4): lanes between junctions, and the curves
// that join a lane to the next one across a junction. Lanes and curves are worked out the first time
// a car needs them. Pure geometry, no three.js.

/** Points of a path are this far apart, meters. */
const STEP = 2;

/** Two curves across a junction closer than this (between middle lines) cannot be driven at once, meters. */
const CLEARANCE = 2.6;

/** A line a car follows: a lane between two junctions, or a curve across one. */
export class Path {
  /** Distance of each point from the start. */
  readonly s: number[] = [0];
  /** The speed each point can be taken at, m/s. */
  readonly speed: number[] = [];

  constructor(
    readonly x: number[],
    readonly z: number[],
    /** The road's speed limit, m/s. */
    readonly limit: number,
    /** The lane this is (null for a curve). */
    readonly lane: Lane | null,
    /** The junction a curve crosses (null for a lane), and the path it comes from. */
    readonly junction: Junction | null = null,
    readonly from: Path | null = null,
  ) {
    for (let i = 1; i < x.length; i++) this.s.push(this.s[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]));
    for (let i = 0; i < x.length; i++) {
      let v = limit;
      if (i > 0 && i + 1 < x.length) {
        const a = Math.atan2(z[i] - z[i - 1], x[i] - x[i - 1]);
        const b = Math.atan2(z[i + 1] - z[i], x[i + 1] - x[i]);
        const turn = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
        const radius = (this.s[i + 1] - this.s[i - 1]) / 2 / Math.max(turn, 1e-4);
        v = Math.min(v, Math.max(2.5, Math.sqrt(TRAFFIC.lateral * radius)));
      }
      this.speed.push(v);
    }
  }

  get length(): number {
    return this.s[this.s.length - 1];
  }

  /** The point `d` meters along (its ends reach on straight past them). */
  at(d: number): [x: number, z: number] {
    const { s, x, z } = this;
    let lo = 0;
    let hi = s.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (s[mid] <= d) lo = mid;
      else hi = mid;
    }
    const t = (d - s[lo]) / (s[hi] - s[lo] || 1);
    return [x[lo] + (x[hi] - x[lo]) * t, z[lo] + (z[hi] - z[lo]) * t];
  }

  /** The heading `d` meters along (atan2(dz, dx)). */
  heading(d: number): number {
    const [ax, az] = this.at(d - 0.5);
    const [bx, bz] = this.at(d + 0.5);
    return Math.atan2(bz - az, bx - ax);
  }
}

/** One way along a street between two junctions; `lanes` holds the path of each of its lanes. */
export interface Lane {
  road: number;
  from: Junction;
  to: Junction;
  /** The middle line, in the way of travel. */
  middle: [number, number][];
  length: number;
  /** The same street the other way (none on one-way streets). */
  back: Lane | null;
  /** The light its traffic obeys, and how much later its cycle starts (half a cycle for a cross street with no light of its own). */
  light: { index: number; shift: number } | null;
  /** Meters from the junction's middle to where its traffic waits. */
  stop: number;
  lanes: (Path | null)[];
}

export interface Junction {
  x: number;
  z: number;
  out: Lane[];
  in: Lane[];
  /** Cars allowed to cross now, each with its curve. */
  crossing: { car: object; path: Path }[];
}

type Light = readonly [x: number, z: number, a: number];

export class StreetNetwork {
  readonly junctions: Junction[] = [];
  readonly lanes: Lane[] = [];
  private readonly curves = new Map<Path, Map<Path, Path>>();
  private readonly clashes = new Map<Path, Map<Path, boolean>>();

  /** `lights`: the traffic lights that stand (`TrafficSignals.lights`); `half`: half their cycle, seconds. */
  constructor(
    private readonly roads: Road[],
    lights: Light[] = [],
    half = 15,
  ) {
    // roads meet where they share a vertex, as in gen/check.ts; a vertex is a junction unless one
    // road just passes through it
    const key = (x: number, z: number) => `${Math.round(x)},${Math.round(z)}`;
    const degree = new Map<string, number>();
    for (const [, f] of roads)
      for (let i = 0; i + 1 < f.length; i += 2) {
        const k = key(f[i], f[i + 1]);
        degree.set(k, (degree.get(k) ?? 0) + (i > 0 ? 1 : 0) + (i + 3 < f.length ? 1 : 0));
      }
    const at = new Map<string, Junction>();
    const junction = (x: number, z: number) => {
      const k = key(x, z);
      let j = at.get(k);
      if (!j) {
        at.set(k, (j = { x, z, out: [], in: [], crossing: [] }));
        this.junctions.push(j);
      }
      return j;
    };
    roads.forEach(([, f, , , oneway], r) => {
      let run: [number, number][] = [[f[0], f[1]]];
      for (let i = 2; i + 1 < f.length; i += 2) {
        run.push([f[i], f[i + 1]]);
        const end = i + 3 >= f.length;
        if (!end && degree.get(key(f[i], f[i + 1])) === 2) continue;
        this.street(r, run, junction, !oneway);
        run = [[f[i], f[i + 1]]];
      }
    });
    for (const j of this.junctions) this.control(j, lights, half);
  }

  private street(road: number, run: [number, number][], junction: (x: number, z: number) => Junction, both: boolean) {
    let length = 0;
    for (let i = 1; i < run.length; i++) length += Math.hypot(run[i][0] - run[i - 1][0], run[i][1] - run[i - 1][1]);
    if (length < 1) return;
    const a = junction(...run[0]);
    const b = junction(...run[run.length - 1]);
    const make = (from: Junction, to: Junction, middle: [number, number][]): Lane => {
      const lane: Lane = { road, from, to, middle, length, back: null, light: null, stop: 0, lanes: laneOffsets(this.roads[road]).map(() => null) };
      from.out.push(lane);
      to.in.push(lane);
      this.lanes.push(lane);
      return lane;
    };
    const there = make(a, b, run);
    if (!both) return;
    there.back = make(b, a, [...run].reverse());
    there.back.back = there;
  }

  /**
   * How far from a junction's middle a street ends: past the edges of the ones across, which is
   * farther out where they meet at a slant.
   */
  private reach(j: Junction, lane: Lane): number {
    const away = (l: Lane) => {
      const m = l.middle;
      const [p, q] = l.from === j ? [m[0], m[1]] : [m[m.length - 1], m[m.length - 2]];
      return Math.atan2(q[1] - p[1], q[0] - p[0]);
    };
    const own = away(lane);
    const half = this.roads[lane.road][0] / 2;
    let far = 0;
    for (const l of [...j.in, ...j.out]) {
      if (l === lane || l === lane.back) continue;
      const w = this.roads[l.road][0] / 2;
      const [sin, cos] = [Math.abs(Math.sin(away(l) - own)), Math.abs(Math.cos(away(l) - own))];
      // (a street that goes straight on has no edge to clear)
      far = Math.max(far, sin < 0.35 ? w : Math.min((w + half * cos) / sin, w * 2.5));
    }
    // never more than its share of a short street
    return Math.min(far + 1.5, lane.length * 0.4);
  }

  /** Which light each street coming into `j` obeys and where its cars wait. */
  private control(j: Junction, lights: Light[], half: number) {
    const near = lights.map(([x, z, a], index) => ({ index, a, d: Math.hypot(x - j.x, z - j.z) })).filter((l) => l.d < 22);
    for (const lane of j.in) {
      const n = lane.middle.length;
      const [px, pz] = lane.middle[n - 2];
      const into = Math.atan2(j.z - pz, j.x - px);
      lane.stop = this.reach(j, lane) + 0.5;
      if (!near.length || j.in.length < 3) continue;
      // its own light heads the same way; the opposite arm's shares its phase, the cross street's is half a cycle off
      const own = near.filter((l) => Math.cos(l.a - into) > 0.8).sort((p, q) => p.d - q.d)[0];
      const axis = own ?? near.find((l) => Math.abs(Math.cos(l.a - into)) > 0.7);
      lane.light = axis ? { index: axis.index, shift: 0 } : { index: near[0].index, shift: half };
      if (own) lane.stop = Math.min(Math.max(lane.stop, own.d + 0.3), lane.length * 0.6);
    }
  }

  /** The path of lane `k` of a street (0 the innermost), between its junctions. */
  path(lane: Lane, k: number): Path {
    const known = lane.lanes[k];
    if (known) return known;
    const road = this.roads[lane.road];
    const offset = laneOffsets(road)[k];
    let pts = cut(lane.middle, this.reach(lane.from, lane), this.reach(lane.to, lane));
    // round the corners of the drawn line, then move it to the lane
    for (let i = 0; i < 2; i++) pts = soften(pts);
    pts = resample(pts);
    const x: number[] = [];
    const z: number[] = [];
    pts.forEach(([px, pz], i) => {
      const [ax, az] = pts[Math.max(0, i - 1)];
      const [bx, bz] = pts[Math.min(pts.length - 1, i + 1)];
      const l = Math.hypot(bx - ax, bz - az) || 1;
      x.push(px - ((bz - az) / l) * offset);
      z.push(pz + ((bx - ax) / l) * offset);
    });
    return (lane.lanes[k] = new Path(x, z, (road[6] || 50) / 3.6, lane));
  }

  /** The curve across the junction from the end of `a` to the start of `b`. */
  curve(a: Path, b: Path): Path {
    let from = this.curves.get(a);
    if (!from) this.curves.set(a, (from = new Map()));
    let c = from.get(b);
    if (c) return c;
    const n = a.x.length - 1;
    const [ax, az, bx, bz] = [a.x[n], a.z[n], b.x[0], b.z[0]];
    const [ha, hb] = [a.heading(a.length), b.heading(0)];
    const reach = Math.hypot(bx - ax, bz - az) * 0.42;
    const [cx, cz] = [ax + Math.cos(ha) * reach, az + Math.sin(ha) * reach];
    const [dx, dz] = [bx - Math.cos(hb) * reach, bz - Math.sin(hb) * reach];
    const pts: [number, number][] = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const u = 1 - t;
      const w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
      pts.push([w[0] * ax + w[1] * cx + w[2] * dx + w[3] * bx, w[0] * az + w[1] * cz + w[2] * dz + w[3] * bz]);
    }
    const even = resample(pts);
    c = new Path(even.map((p) => p[0]), even.map((p) => p[1]), Math.min(a.limit, b.limit), null, a.lane!.to, a);
    from.set(b, c);
    return c;
  }

  /** Whether two curves of a junction get in each other's way. Curves out of the same lane do not: one car follows the other. */
  clash(a: Path, b: Path): boolean {
    if (a.from === b.from) return false;
    const known = this.clashes.get(a)?.get(b);
    if (known !== undefined) return known;
    let hit = false;
    for (let i = 0; i < a.x.length && !hit; i++)
      for (let k = 0; k < b.x.length && !hit; k++) hit = Math.hypot(a.x[i] - b.x[k], a.z[i] - b.z[k]) < CLEARANCE;
    for (const [p, q] of [[a, b], [b, a]]) {
      let m = this.clashes.get(p);
      if (!m) this.clashes.set(p, (m = new Map()));
      m.set(q, hit);
    }
    return hit;
  }

  /** A way out of the junction `lane` runs into, at random: any street but back where it came from, main roads and straight on more often. */
  exit(lane: Lane, random: () => number): Lane {
    const ways = lane.to.out.filter((l) => l !== lane.back);
    if (!ways.length) return lane.back ?? lane;
    const n = lane.middle.length;
    const into = Math.atan2(lane.middle[n - 1][1] - lane.middle[n - 2][1], lane.middle[n - 1][0] - lane.middle[n - 2][0]);
    const weights = ways.map((l) => {
      const c = Math.cos(Math.atan2(l.middle[1][1] - l.middle[0][1], l.middle[1][0] - l.middle[0][0]) - into);
      // hairpin turns only if there is nothing else
      return (c < -0.6 ? 0.02 : c > 0.8 ? 1.6 : 1) * (this.roads[l.road][5] ? 2.5 : 1);
    });
    let pick = random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < ways.length; i++) if ((pick -= weights[i]) <= 0) return ways[i];
    return ways[ways.length - 1];
  }
}

/** The line without its first `a` and last `b` meters. */
function cut(pts: [number, number][], a: number, b: number): [number, number][] {
  const trim = (list: [number, number][], by: number) => {
    let left = by;
    for (let i = 1; i < list.length; i++) {
      const [p, q] = [list[i - 1], list[i]];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (l > left) {
        const t = left / l;
        return [[p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t] as [number, number], ...list.slice(i)];
      }
      left -= l;
    }
    return list.slice(-2);
  };
  return trim(trim(pts, a).reverse(), b).reverse();
}

/** Corner cutting (Chaikin), the ends kept; corners are cut by 4 m at most, so a long street keeps to its lane. */
function soften(pts: [number, number][]): [number, number][] {
  if (pts.length < 3) return pts;
  const out: [number, number][] = [pts[0]];
  for (let i = 1; i + 1 < pts.length; i++)
    for (const o of [pts[i - 1], pts[i + 1]]) {
      const l = Math.hypot(o[0] - pts[i][0], o[1] - pts[i][1]) || 1;
      const t = Math.min(0.25, 4 / l);
      out.push([pts[i][0] + (o[0] - pts[i][0]) * t, pts[i][1] + (o[1] - pts[i][1]) * t]);
    }
  out.push(pts[pts.length - 1]);
  return out;
}

/** The same line with points about `STEP` meters apart. */
function resample(pts: [number, number][]): [number, number][] {
  let length = 0;
  for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  const n = Math.max(2, Math.round(length / STEP));
  const out: [number, number][] = [pts[0]];
  let i = 1;
  let done = 0;
  for (let k = 1; k < n; k++) {
    const want = (length * k) / n;
    let l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    while (done + l < want && i + 1 < pts.length) {
      done += l;
      i++;
      l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    }
    const t = Math.min(1, (want - done) / (l || 1));
    out.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}
