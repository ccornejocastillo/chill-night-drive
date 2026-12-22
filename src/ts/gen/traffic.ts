import type { Crossing, Signal } from '../types';
import { dist, type P } from './geom';
import type { Network } from './network';

// Traffic lights and pedestrian crossings at the junctions of a generated city.

const r1 = (v: number) => Math.round(v * 10) / 10;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Junctions of an avenue and a local street get lights only this far from any other lit junction. */
const BUSY_SPACING = 150;

/**
 * A traffic light on each arm of every junction of two main roads, and of an avenue with a local
 * street where `busy` says so (downtown, at most one every `BUSY_SPACING` meters), with a signalized
 * crossing just ahead of it. The light stands on the arm's centerline before the junction, facing the
 * traffic that comes in, as OSM maps it.
 */
export function junctionControls(net: Network, busy: (p: P) => boolean): { signals: Signal[]; cross: Crossing[] } {
  const signals: Signal[] = [];
  const cross: Crossing[] = [];
  // a roundabout's junctions give way, with no lights or crossings
  const all = net.junctions().filter((j) => !j.ways.some((w) => net.ways[w].roundabout));
  const mainsAt = (j: (typeof all)[number]) => new Set(j.ways.filter((w) => net.ways[w].main));
  const lit = all.filter((j) => mainsAt(j).size >= 2);
  for (const j of all) {
    const mains = mainsAt(j);
    if (mains.size !== 1 || !busy(j.p) || net.ways[[...mains][0]].rank !== 2) continue;
    if (lit.some((k) => dist(k.p, j.p) < BUSY_SPACING)) continue;
    lit.push(j);
  }
  for (const j of lit) {
    for (const [to, wi] of j.edges) {
      const way = net.ways[wi];
      const other = Math.max(...j.edges.filter(([, w]) => w !== wi).map(([, w]) => net.ways[w].width));
      const q = net.nodes[to];
      const len = dist(j.p, q);
      const back = other / 2 + 5;
      if (len < back + 6) continue;
      const ux = (q[0] - j.p[0]) / len;
      const uz = (q[1] - j.p[1]) / len;
      // heading of the traffic arriving along this arm, toward the junction
      const into = Math.atan2(-uz, -ux);
      signals.push([r1(j.p[0] + ux * back), r1(j.p[1] + uz * back), r3(into), way.width, way.oneway ? 1 : 0]);
      const c = other / 2 + 2;
      cross.push([r1(j.p[0] + ux * c), r1(j.p[1] + uz * c), r3(into), way.width, 0, way.oneway ? 1 : 0]);
    }
  }
  return { signals, cross };
}
