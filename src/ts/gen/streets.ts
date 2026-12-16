import { bounds, lineInPolygon, type P } from './geom';
import { Network, type Way } from './network';
import type { DistrictKind, Skeleton, SkeletonRoad } from './skeleton';

// The street network of a generated city: the skeleton's roads plus a street grid in each built
// district, joined into one closed network (docs/design.md §7, Phase C).

/** Street grid per district kind: spacing of the streets along and across the grid angle, in meters. */
export const GRID: Record<Exclude<DistrictKind, 'park'>, { along: number; across: number; width: number }> = {
  downtown: { along: 90, across: 70, width: 9 },
  neon: { along: 60, across: 45, width: 6.5 },
  residential: { along: 75, across: 55, width: 7.4 },
  harbor: { along: 140, across: 110, width: 9 },
};

/** Local streets closer than their half widths plus this to a street already there are dropped. */
const PARALLEL_GAP = 16;
/** Share of local street segments dropped at random, for longer blocks and some variety. */
const THIN = 0.12;

/** Width of a skeleton road: 3.3 m per lane plus the gutters, as in the OSM pipeline (docs/design.md §4.3). */
export const laneWidth = (lanes: number) => Math.round((lanes * 3.3 + 0.8) * 10) / 10;

const RANK: Record<SkeletonRoad['kind'], number> = { expressway: 3, ring: 3, coastal: 3, avenue: 2, mountain: 2 };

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
  };
}

/**
 * Builds the network: skeleton roads first (they always stay), then each built district's edge and
 * its street grid. Local streets that hug another street or end nowhere are dropped, so the result
 * has no dead ends. `names` supplies local street names in order.
 */
export function buildStreets(sk: Skeleton, random: () => number, names: () => string): Network {
  const net = new Network();
  for (const r of sk.roads) net.addLine(r.pts, skeletonWay(r));
  const built = sk.districts.filter((d) => d.kind !== 'park');
  const local = (kind: Exclude<DistrictKind, 'park'>, name: string): Way => ({
    name,
    lanes: 2,
    width: GRID[kind].width,
    oneway: false,
    maxspeed: kind === 'harbor' ? 40 : 30,
    main: false,
    rank: 0,
    sidewalks: kind === 'harbor' ? 'none' : 'all',
  });
  // district edges first, so the grid lines along them are the ones dropped
  for (const d of built) {
    const kind = d.kind as Exclude<DistrictKind, 'park'>;
    net.addLine([...d.ring, d.ring[0]], local(kind, names()));
  }
  for (const d of built) {
    const kind = d.kind as Exclude<DistrictKind, 'park'>;
    const g = GRID[kind];
    const a = ((d.grid ?? 0) * Math.PI) / 180;
    const u: P = [Math.cos(a), Math.sin(a)];
    const v: P = [-u[1], u[0]];
    const b = bounds(d.ring);
    const c: P = [(b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2];
    const reach = Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) / 2;
    // lines along u, spaced across v, and lines along v, spaced across u
    for (const [dir, side, spacing] of [
      [u, v, g.across],
      [v, u, g.along],
    ] as [P, P, number][]) {
      const phase = random() * spacing;
      for (let off = -reach + phase; off < reach; off += spacing) {
        const o: P = [c[0] + side[0] * off, c[1] + side[1] * off];
        for (const [from, to] of lineInPolygon(o, dir, d.ring)) {
          if (to - from < spacing * 0.6) continue;
          const way = local(kind, names());
          net.addLine(
            [
              [o[0] + dir[0] * from, o[1] + dir[1] * from],
              [o[0] + dir[0] * to, o[1] + dir[1] * to],
            ],
            way,
          );
        }
      }
    }
  }
  net.splitCrossings();
  net.collapseShort();
  net.dropParallel(PARALLEL_GAP);
  net.thin(THIN, random);
  net.pruneDeadEnds();
  net.keepLargestComponent();
  return net;
}
