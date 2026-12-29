import { underLine } from './decks';
import { CrossField } from './field';
import { closestOnSegment, dist, inPolygon, length, lerp, type P } from './geom';
import { Network, type Way } from './network';
import { GRADE } from './relief';
import { type District, type DistrictKind, isSky, type Skeleton, type SkeletonRoad } from './skeleton';
import { traceStreets } from './trace';

// The street network of a generated city: the skeleton's roads plus streets traced along a cross
// field in the built districts (collectors first, then local streets), joined into one closed
// network (docs/design.md §4.5, "Street network").

/** Streets per district kind: spacing of the streets along and across the district's grid angle, and their width, in meters. */
export const GRID: Record<Exclude<DistrictKind, 'park'>, { along: number; across: number; width: number }> = {
  downtown: { along: 130, across: 92, width: 9 },
  neon: { along: 105, across: 75, width: 6.5 },
  residential: { along: 130, across: 92, width: 7.4 },
  harbor: { along: 150, across: 108, width: 9 },
};

/** Local streets closer than their half widths plus this to a street already there are dropped. */
const PARALLEL_GAP = 16;
/** Share of local street segments dropped at random, for longer blocks and some variety. */
const THIN = 0.04;
/**
 * Collectors are spaced this many times the local streets, this wide, and at least `min` times their
 * spacing long (shorter ones are left to the local streets); a stretch shorter than `keep` meters left
 * after the clean-up becomes a local street.
 */
const COLLECTOR = { spacing: 3.2, width: 10, maxspeed: 40, min: 1.2, keep: 160 };
/** A district edge stays a street only where no other built district lies within this many meters past it. */
const SHARED_EDGE = 14;
/** District edges are rounded with this many passes of corner cutting, and stretches shorter than `min` meters dropped. */
const EDGE = { rounding: 3, min: 60 };
/** A street that ends nowhere is joined to the nearest street within `reach` meters, at most `cone` radians off its way. */
const DEAD_END = { reach: 110, cone: 0.9 };
/** Junctions joined by less than this much local street become one (meters). */
const MERGE = 28;
/** A local street between two junctions within `near` meters that takes `times` that distance to join them goes nowhere, and is dropped. */
const HAIRPIN = { near: 170, times: 2.2 };
/** Where a local street turns more than `angle` radians with no junction there, it bends over up to `cut` meters on each side of the corner instead. */
const CORNER = { angle: 0.6, cut: 32 };

/** Chaikin corner cutting of a closed ring: each pass replaces every corner with two points a quarter of the way along its sides. */
export function roundRing(ring: P[], passes: number): P[] {
  let r = ring;
  for (let k = 0; k < passes; k++) {
    const out: P[] = [];
    for (let i = 0; i < r.length; i++) {
      const a = r[i];
      const b = r[(i + 1) % r.length];
      out.push(lerp(a, b, 0.25), lerp(a, b, 0.75));
    }
    r = out;
  }
  return r;
}

/** Width of a skeleton road: 3.3 m per lane plus the gutters, as in the OSM pipeline (docs/design.md §4.3). */
export const laneWidth = (lanes: number) => Math.round((lanes * 3.3 + 0.8) * 10) / 10;

const RANK: Record<SkeletonRoad['kind'], number> = { expressway: 3, ring: 3, coastal: 3, avenue: 2, mountain: 2 };
const LIMIT: Record<SkeletonRoad['kind'], number> = { expressway: GRADE.expressway, ring: GRADE.main, coastal: GRADE.main, avenue: GRADE.main, mountain: GRADE.mountain };

export function skeletonWay(r: SkeletonRoad): Way {
  return {
    name: r.name,
    lanes: r.lanes,
    width: laneWidth(r.lanes),
    oneway: r.oneway,
    maxspeed: r.maxspeed,
    main: true,
    rank: RANK[r.kind],
    sidewalks: r.kind === 'avenue' ? 'district' : 'none',
    grade: LIMIT[r.kind],
    ...(r.clearance !== undefined ? { clearance: r.clearance } : {}),
    ...(r.towers !== undefined ? { towers: r.towers } : {}),
    ...(r.roundabout ? { roundabout: true } : {}),
  };
}

/** The street at grade under an elevated road: two lanes with the deck's pillars in the middle, like a median. */
export const UNDER = { lanes: 2, median: 3, maxspeed: 50 };

/** The way of the street under an elevated road. */
export function underWay(r: SkeletonRoad): Way {
  return {
    name: r.under ?? `${r.name} Underpass`,
    lanes: UNDER.lanes,
    width: laneWidth(UNDER.lanes) + UNDER.median,
    median: UNDER.median,
    oneway: false,
    maxspeed: UNDER.maxspeed,
    main: true,
    rank: RANK.avenue,
    // like the expressway it replaces: on the sea side the seafront walk and wall (walks.ts)
    sidewalks: 'none',
    grade: LIMIT.avenue,
  };
}

/**
 * The line of the street under an elevated road: beside the ramps on whichever side is more on
 * dry land, under the deck in between (`underLine`).
 */
export function underPath(r: SkeletonRoad, dry: (p: P) => boolean): P[] {
  const deckWidth = laneWidth(r.lanes);
  const width = laneWidth(UNDER.lanes) + UNDER.median;
  const right = underLine(r.pts, deckWidth, width, 1);
  const left = underLine(r.pts, deckWidth, width, -1);
  const dryShare = (line: P[]) => line.filter(dry).length;
  return dryShare(right) >= dryShare(left) ? right : left;
}

/**
 * The stretches of a polyline where `dry` holds, cut where it stops holding (checked every ~4 m).
 * Stretches shorter than `min` meters (along them) are dropped.
 */
export function dryRuns(pts: P[], dry: (p: P) => boolean, min = 8): P[][] {
  const runs: P[][] = [];
  let run: P[] = dry(pts[0]) ? [pts[0]] : [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const n = Math.max(1, Math.ceil(dist(a, b) / 4));
    for (let k = 1; k <= n; k++) {
      const p = k === n ? b : lerp(a, b, k / n);
      if (dry(p)) run.push(p);
      else if (run.length) {
        runs.push(run);
        run = [];
      }
    }
  }
  if (run.length) runs.push(run);
  // keep the original vertices where possible: drop the in-between samples on straight stretches;
  // measured along the run, not end to end, so a closed ring kept whole is not dropped
  return runs.filter((r) => r.length > 1 && length(r) >= min).map(simplify);
}

/** Drops points that lie on the straight line between their neighbors (within 5 cm). */
function simplify(pts: P[]): P[] {
  const out: P[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = out[out.length - 1];
    const b = pts[i + 1];
    const p = pts[i];
    const l = dist(a, b) || 1;
    const off = Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / l;
    if (off > 0.05) out.push(p);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** The district a point is in, or else the nearest one. */
function districtAt(built: District[], p: P): District {
  let best = built[0];
  let near = Infinity;
  for (const d of built) {
    if (inPolygon(p, d.ring)) return d;
    for (let i = 0; i < d.ring.length; i++) {
      const e = closestOnSegment(p, d.ring[i], d.ring[(i + 1) % d.ring.length]).d;
      if (e < near) {
        near = e;
        best = d;
      }
    }
  }
  return best;
}

/** Is `p` within `r` meters of (or inside) one of `rings`? */
function nearRing(p: P, rings: P[][], r: number): boolean {
  for (const ring of rings) {
    if (inPolygon(p, ring)) return true;
    for (let i = 0; i < ring.length; i++) if (closestOnSegment(p, ring[i], ring[(i + 1) % ring.length]).d < r) return true;
  }
  return false;
}

/** What shapes the streets besides the skeleton: the coast and the ground. */
export interface Shape {
  coast: (p: P, max: number) => { d: number; angle: number } | null;
  height: ((x: number, z: number) => number) | null;
}

/**
 * Builds the network: skeleton roads first (they always stay), then the outer edges of the built
 * districts, then collectors and local streets traced along the cross field, only where `dry` holds
 * (a district drawn into the sea gets no streets on the water; rivers are crossed on bridges).
 * Local streets that hug another street or end nowhere are dropped, so the result has no dead
 * ends. `names` supplies local street names in order.
 */
export function buildStreets(sk: Skeleton, random: () => number, names: () => string, dry: (p: P) => boolean = () => true, shape: Shape = { coast: () => null, height: null }): Network {
  const net = new Network();
  const addDry = (pts: P[], way: Way) => {
    for (const run of dryRuns(pts, dry)) net.addLine(run, way);
  };
  // an elevated road leaves the network: the street under it takes its place, and the deck is added
  // to the city as a road of its own, joined only at its ends (city.ts)
  // a skyway (an elevated road with no street under it) is no part of the street network at all
  for (const r of sk.roads) {
    if (isSky(r)) continue;
    if (r.elevated) net.addLine(underPath(r, dry), underWay(r));
    else net.addLine(r.pts, skeletonWay(r));
  }
  const built = sk.districts.filter((d) => d.kind !== 'park');
  if (!built.length) return net;
  const local = (kind: Exclude<DistrictKind, 'park'>, name: string, collector = false): Way => ({
    name,
    lanes: 2,
    width: collector ? COLLECTOR.width : GRID[kind].width,
    oneway: false,
    maxspeed: collector ? COLLECTOR.maxspeed : kind === 'harbor' ? 40 : 30,
    main: false,
    rank: 0,
    sidewalks: kind === 'harbor' ? 'none' : 'all',
  });
  // the outer edges of the built districts close the network, with their corners rounded; where two
  // districts meet there is no street along the seam: the streets run on from one into the other
  const edges: P[][] = [];
  for (const d of built) {
    const kind = d.kind as Exclude<DistrictKind, 'park'>;
    const others = built.filter((o) => o !== d).map((o) => o.ring);
    const way = local(kind, names());
    const round = roundRing(d.ring, EDGE.rounding);
    // whether a stretch is shared is decided on the original outline, which the rounding pulls away from
    const shared = (p: P) => {
      let q = d.ring[0];
      let best = Infinity;
      for (let i = 0; i < d.ring.length; i++) {
        const c = closestOnSegment(p, d.ring[i], d.ring[(i + 1) % d.ring.length]);
        if (c.d < best) {
          best = c.d;
          q = c.q;
        }
      }
      return nearRing(q, others, SHARED_EDGE);
    };
    for (const run of dryRuns([...round, round[0]], (p) => dry(p) && !shared(p), EDGE.min)) {
      net.addLine(run, way);
      edges.push(run);
    }
  }

  const field = new CrossField({ districts: sk.districts, roads: sk.roads.filter((r) => !isSky(r)).map((r) => r.pts), coast: shape.coast, height: shape.height });
  const inside = (p: P) => dry(p) && built.some((d) => inPolygon(p, d.ring));
  const spacing = (scale: number) => (p: P, angle: number) => {
    const d = districtAt(built, p);
    const g = GRID[d.kind as Exclude<DistrictKind, 'park'>];
    const u = ((d.grid ?? 0) * Math.PI) / 180;
    // a street along the district's grid angle is spaced `across` from the next; one across it, `along`
    return (Math.abs(Math.cos(angle - u)) > Math.SQRT1_2 ? g.across : g.along) * (d.blocks ?? 1) * scale;
  };
  const kindAt = (pts: P[]) => districtAt(built, pts[Math.floor(pts.length / 2)]).kind as Exclude<DistrictKind, 'park'>;
  const main = sk.roads.filter((r) => !isSky(r)).map((r) => (r.elevated ? underPath(r, dry) : r.pts));
  // collectors: few, long, from the main roads
  const collectors = traceStreets({ field, inside, spacing: spacing(COLLECTOR.spacing), roads: [...main, ...edges], min: COLLECTOR.min });
  for (const pts of collectors) addDry(pts, local(kindAt(pts), names().replace(/ (Street|Lane|Way)/, ' Avenue'), true));
  // local streets, between the collectors
  const streets = traceStreets({ field, inside, spacing: spacing(1), roads: [...main, ...edges, ...collectors] });
  for (const pts of streets) addDry(pts, local(kindAt(pts), names()));

  net.splitCrossings();
  // streets that stop where the field turns are joined to the street ahead, not pruned
  net.closeDeadEnds(DEAD_END.reach, DEAD_END.cone);
  net.splitCrossings();
  net.collapseShort();
  net.mergeJunctions(MERGE);
  net.dropParallel(PARALLEL_GAP);
  net.thin(THIN, random);
  // the clean-up leaves streets cut short: they go on to the next one ahead too
  net.closeDeadEnds(DEAD_END.reach, DEAD_END.cone);
  net.splitCrossings();
  net.collapseShort();
  net.mergeJunctions(MERGE);
  net.dropParallel(PARALLEL_GAP);
  net.clearRoundabouts();
  net.pruneDeadEnds();
  net.dropHairpins(HAIRPIN.near, HAIRPIN.times);
  net.pruneDeadEnds();
  net.keepLargestComponent();
  net.roundCorners(CORNER.angle, CORNER.cut);
  // what is left of a collector after the clean-up, if short, is just a local street
  const isCollector = new Set(net.ways.filter((w) => w.width === COLLECTOR.width && w.rank === 0));
  for (const line of net.polylines()) {
    const way = net.ways[line.way];
    if (!isCollector.has(way)) continue;
    let len = 0;
    for (let i = 1; i < line.pts.length; i++) len += dist(line.pts[i - 1], line.pts[i]);
    if (len < COLLECTOR.keep) net.setWay(line.edges, local(kindAt(line.pts), names()));
  }
  return net;
}
