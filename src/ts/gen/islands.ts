import type { Road, Statue, StatueKind, TreeKind } from '../types';
import type { P } from './geom';

/** How far the lawn stays inside the ring road's inner edge (a curb's width), meters. */
const CURB = 0.6;
/** The palms around the statue: how many, and where between the center (0) and the lawn's edge (1). */
const PALMS = { count: 6, at: 0.72 };
/** The lawn is a park of this kind: the brightest green of `STREETSCAPE.parks.colors`. */
const LAWN = 2;
/** Coconut palms (`TreeKind` 6). */
const PALM: TreeKind = 6;

const r1 = (v: number) => Math.round(v * 10) / 10;

/** A roundabout of the skeleton: its ring and, if it has one, the statue in the middle. */
export interface Roundabout {
  pts: P[];
  /** The ring road's width, meters. */
  width: number;
  statue?: StatueKind;
}

export interface Islands {
  /** The lawns, as `parks` entries: [kind, flat]. */
  parks: [number, number[]][];
  trees: P[];
  treeKind: TreeKind[];
  statues: Statue[];
}

/**
 * The islands of the roundabouts (docs/design.md §4.5): a lawn inside the ring, a few palms around
 * the middle and, where the skeleton asks for one, a statue in the middle. The statue faces along
 * the ring's traffic where it passes the nearest bridge, so a car coming off the bridge sees it side
 * on, walking the way it is about to go. `roads` are the city's roads, for the bridges.
 */
export function roundaboutIslands(rings: Roundabout[], roads: Road[]): Islands {
  const out: Islands = { parks: [], trees: [], treeKind: [], statues: [] };
  for (const ring of rings) {
    // a closed ring repeats its first point at its end
    const end = ring.pts[ring.pts.length - 1];
    const closed = Math.hypot(ring.pts[0][0] - end[0], ring.pts[0][1] - end[1]) < 0.5;
    const pts = ring.pts.length > 2 && closed ? ring.pts.slice(0, -1) : ring.pts;
    if (pts.length < 3) continue;
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const inset = ring.width / 2 + CURB;
    // the lawn: the ring pulled in by half the road and a curb
    const lawn: number[] = [];
    let radius = Infinity;
    for (const [x, z] of pts) {
      const d = Math.hypot(x - cx, z - cz);
      const k = Math.max(0, d - inset) / d;
      lawn.push(r1(cx + (x - cx) * k), r1(cz + (z - cz) * k));
      radius = Math.min(radius, d - inset);
    }
    if (radius < 4) continue;
    out.parks.push([LAWN, lawn]);

    // the direction of the nearest point of a bridge from the middle (east, if there is none)
    let facing = 0;
    let best = Infinity;
    for (const [, flat, , , , , , deck] of roads) {
      if (deck !== 1) continue;
      for (let i = 0; i + 1 < flat.length; i += 2) {
        const d = Math.hypot(flat[i] - cx, flat[i + 1] - cz);
        if (d < best) {
          best = d;
          facing = Math.atan2(flat[i + 1] - cz, flat[i] - cx);
        }
      }
    }
    // the ring's traffic runs along its points: there, the way round is a quarter turn from `facing`
    // (x east, z south: a positive shoelace sum runs clockwise on the map)
    let area = 0;
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[(i + 1) % pts.length];
      area += ax * bz - bx * az;
    }
    const along = facing + (area > 0 ? Math.PI / 2 : -Math.PI / 2);
    if (ring.statue) out.statues.push([r1(cx), r1(cz), Math.round(Math.atan2(Math.sin(along), Math.cos(along)) * 1000) / 1000, ring.statue]);

    // palms around the middle, evenly, the first one off the statue's line of sight
    for (let i = 0; i < PALMS.count; i++) {
      const a = facing + ((i + 0.5) / PALMS.count) * Math.PI * 2;
      out.trees.push([r1(cx + Math.cos(a) * radius * PALMS.at), r1(cz + Math.sin(a) * radius * PALMS.at)]);
      out.treeKind.push(PALM);
    }
  }
  return out;
}
