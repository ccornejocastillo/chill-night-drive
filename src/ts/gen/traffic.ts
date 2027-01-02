import type { Crossing, Signal } from '../types';
import { closestOnSegment, dist, type P } from './geom';
import type { Network } from './network';

// Traffic lights and pedestrian crossings at the junctions of a generated city.

const r1 = (v: number) => Math.round(v * 10) / 10;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Junctions of an avenue and a local street get lights only this far from any other lit junction. */
const BUSY_SPACING = 150;

/** Where two streets meet at a sharp angle, a light and its crossing go up to this much further back, until its poles are off the other street: 1 m from the edge of their own (as props/signals.ts puts them), and `clear` from any other's. */
const POLES = { back: 10, step: 0.5, aside: 1, clear: 0.4 };

/**
 * A traffic light on each arm of every junction of two main roads, and of an avenue with a local
 * street where `busy` says so (downtown, at most one every `BUSY_SPACING` meters), with a signalized
 * crossing just ahead of it. The light stands on the arm's centerline before the junction, facing the
 * traffic that comes in, as OSM maps it.
 */
export function junctionControls(net: Network, busy: (p: P) => boolean): { signals: Signal[]; cross: Crossing[] } {
  const around = new Map<number, number[]>();
  const edges = net.liveEdges;
  for (const { a, b } of edges) {
    around.set(a, [...(around.get(a) ?? []), b]);
    around.set(b, [...(around.get(b) ?? []), a]);
  }
  /** The point `d` m from the junction `from` along the arm that leaves it to `to`, round its bends, and the heading there of the traffic coming in; null when the arm ends or meets another junction before. */
  const along = (from: number, to: number, d: number): { p: P; into: number } | null => {
    for (;;) {
      const [p, q] = [net.nodes[from], net.nodes[to]];
      const len = dist(p, q);
      if (len >= d) {
        const [ux, uz] = [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
        return { p: [p[0] + ux * d, p[1] + uz * d], into: Math.atan2(-uz, -ux) };
      }
      const ways = around.get(to)!;
      if (ways.length !== 2) return null;
      d -= len;
      [from, to] = [to, ways[0] === from ? ways[1] : ways[0]];
    }
  };
  /** Whether both poles of a light stand off every carriageway. */
  const polesClear = ({ p, into }: { p: P; into: number }, width: number) =>
    [1, -1].every((side) => {
      const off = side * (width / 2 + POLES.aside);
      const pole: P = [p[0] - Math.sin(into) * off, p[1] + Math.cos(into) * off];
      return !edges.some((e) => closestOnSegment(pole, net.nodes[e.a], net.nodes[e.b]).d < net.ways[e.way].width / 2 + POLES.clear);
    });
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
      const back = other / 2 + 5;
      // (too short an arm, with another junction right there, has neither)
      if (!along(j.node, to, back + 6)) continue;
      let light = along(j.node, to, back)!;
      let more = 0;
      for (let d = 0; d <= POLES.back; d += POLES.step) {
        const at = along(j.node, to, back + d + 6) && along(j.node, to, back + d)!;
        if (!at) break;
        if (!polesClear(at, way.width)) continue;
        [light, more] = [at, d];
        break;
      }
      const zebra = along(j.node, to, other / 2 + 2 + more)!;
      signals.push([r1(light.p[0]), r1(light.p[1]), r3(light.into), way.width, way.oneway ? 1 : 0]);
      cross.push([r1(zebra.p[0]), r1(zebra.p[1]), r3(zebra.into), way.width, 0, way.oneway ? 1 : 0]);
    }
  }
  return { signals, cross };
}
