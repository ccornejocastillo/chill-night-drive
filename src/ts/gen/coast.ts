import type { Boat } from '../types';
import { closestOnSegment, dist, inPolygon, lerp, length, offsetLine, type P } from './geom';
import type { Skeleton } from './skeleton';

// Beaches, piers and boats for a generated city (docs/design.md §7, Phase C.5).

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Where `p` falls on a closed ring: the segment index plus the fraction along it, and the point. */
function onRing(p: P, ring: P[]): { at: number; q: P; d: number } {
  let best = { at: 0, q: ring[0], d: Infinity };
  for (let i = 0; i < ring.length; i++) {
    const c = closestOnSegment(p, ring[i], ring[(i + 1) % ring.length]);
    if (c.d < best.d) best = { at: i + c.t, q: c.q, d: c.d };
  }
  return best;
}

/**
 * The stretch of a closed ring from position `a` to position `b` (positions as `onRing` gives
 * them), going the shorter way round (counted in vertices; the coast is sampled evenly).
 */
function ringStretch(ring: P[], a: number, b: number): P[] {
  const n = ring.length;
  const wrap = (i: number) => ((i % n) + n) % n;
  const at = (s: number): P => {
    const i = Math.floor(s);
    return lerp(ring[wrap(i)], ring[wrap(i + 1)], s - i);
  };
  const fwd = wrap(b - a);
  const out: P[] = [at(a)];
  if (fwd <= n / 2) {
    for (let i = Math.floor(a) + 1; i < a + fwd; i++) out.push(ring[wrap(i)]);
  } else {
    for (let i = Math.ceil(a) - 1; i > a - (n - fwd); i--) out.push(ring[wrap(i)]);
  }
  out.push(at(b));
  return out.filter((p, i) => i === 0 || dist(p, out[i - 1]) > 0.5);
}

/**
 * A beach as a flat polygon: the coast between the points nearest to the line's ends, and the same
 * stretch `width` meters inland. The land ring is the one the line lies along.
 */
export function beachPolygon(line: P[], width: number, lands: P[][]): P[] | null {
  if (!lands.length) return null;
  const land = lands.reduce((best, r) => (onRing(line[0], r).d < onRing(line[0], best).d ? r : best));
  const a = onRing(line[0], land);
  const b = onRing(line[line.length - 1], land);
  const coast = ringStretch(land, a.at, b.at);
  if (coast.length < 2 || length(coast) < 10) return null;
  // inland is the side whose offset midpoint is on the land
  const mid = Math.floor(coast.length / 2);
  let inner = offsetLine(coast, width);
  if (!inPolygon(inner[mid], land)) inner = offsetLine(coast, -width);
  return [...coast, ...inner.reverse()];
}

/**
 * Boats: moored along both sides of each pier, bow to the shore, every few meters where there is
 * water; and a few at anchor around its end, at random headings. `wet` says where the water is.
 */
export function boatsAlong(sk: Skeleton, wet: (p: P) => boolean, random: () => number): Boat[] {
  const boats: Boat[] = [];
  const free = (p: P, r: number) => boats.every(([x, z, , len]) => Math.hypot(x - p[0], z - p[1]) > r + len / 2);
  for (const pier of sk.piers) {
    const pts = pier.pts;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const len = dist(a, b);
      const ux = (b[0] - a[0]) / (len || 1);
      const uz = (b[1] - a[1]) / (len || 1);
      for (const side of [1, -1]) {
        for (let t = 6; t < len - 4; t += 7 + random() * 5) {
          if (random() < 0.3) continue;
          const boatLen = 5.5 + random() * 5;
          const beam = boatLen * 0.34;
          const o = pier.width / 2 + beam / 2 + 0.6;
          const c: P = [a[0] + ux * t - side * uz * o, a[1] + uz * t + side * ux * o];
          if (!wet(c) || !free(c, boatLen / 2)) continue;
          boats.push([r1(c[0]), r1(c[1]), Math.round(Math.atan2(-uz, -ux) * 1000) / 1000, r1(boatLen)]);
        }
      }
    }
    // at anchor off the end of the pier
    const end = pts[pts.length - 1];
    for (let k = 0; k < 8; k++) {
      const ang = random() * Math.PI * 2;
      const r = 25 + random() * 90;
      const c: P = [end[0] + Math.cos(ang) * r, end[1] + Math.sin(ang) * r];
      const boatLen = 6 + random() * 8;
      if (!wet(c) || !free(c, boatLen)) continue;
      boats.push([r1(c[0]), r1(c[1]), Math.round(random() * Math.PI * 2000) / 1000, r1(boatLen)]);
    }
  }
  return boats;
}

/** A pier's line from the edge of the street it starts on, if it is drawn from the middle of one (`roads`: their lines and widths). */
export function pierFrom(pts: P[], roads: { pts: P[]; width: number }[]): P[] {
  const [a, b] = pts;
  const len = dist(a, b);
  const at = (s: number): P => [a[0] + ((b[0] - a[0]) * s) / len, a[1] + ((b[1] - a[1]) * s) / len];
  const onRoad = (p: P) => roads.some((r) => r.pts.some((q, i) => i > 0 && closestOnSegment(p, r.pts[i - 1], q).d < r.width / 2));
  let from = 0;
  // (no farther out than a street's width or two: past that it would be another street, over the water)
  for (let s = 0; s < Math.min(len, 20); s += 0.25) if (onRoad(at(s))) from = s + 0.25;
  return from > 0 ? [at(from), ...pts.slice(1)] : pts;
}

/** Is `p` on any of the beaches? */
export const onBeach = (beaches: P[][]) => (p: P) => beaches.some((b) => inPolygon(p, b));
