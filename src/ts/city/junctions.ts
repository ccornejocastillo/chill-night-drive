import * as THREE from 'three';
import type { Road } from '../types';

const key = (x: number, z: number) => `${x.toFixed(1)},${z.toFixed(1)}`;

/**
 * Where each road meets another (a vertex they share, as OSM ways share their junction nodes), and
 * how far from that point its lane markings must stop: half the widest other road there, plus
 * `margin`. One list per road: [vertex index, clearance in meters].
 */
export function junctionClearances(roads: Road[], margin: number): [number, number][][] {
  const at = new Map<string, { road: number; w: number }[]>();
  roads.forEach(([w, flat], r) => {
    for (let i = 0; i + 1 < flat.length; i += 2) {
      const k = key(flat[i], flat[i + 1]);
      const list = at.get(k);
      if (list) list.push({ road: r, w });
      else at.set(k, [{ road: r, w }]);
    }
  });
  return roads.map(([, flat], r) => {
    const out: [number, number][] = [];
    for (let i = 0; i + 1 < flat.length; i += 2) {
      let widest = 0;
      for (const o of at.get(key(flat[i], flat[i + 1])) ?? []) if (o.road !== r) widest = Math.max(widest, o.w);
      if (widest > 0) out.push([i / 2, widest / 2 + margin]);
    }
    return out;
  });
}

/**
 * The parts of a polyline that stay after removing `clear` meters (measured along it) around some
 * of its vertices. Pieces shorter than `minLength` are dropped.
 */
export function clearAround(pts: THREE.Vector2[], cuts: [number, number][], minLength = 1): THREE.Vector2[][] {
  if (!cuts.length) return [pts];
  // distance along the line of every vertex
  const s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + pts[i].distanceTo(pts[i - 1]));
  const total = s[s.length - 1];
  const holes = cuts.map(([i, c]): [number, number] => [s[i] - c, s[i] + c]).sort((a, b) => a[0] - b[0]);
  // the stretches between the holes
  const keep: [number, number][] = [];
  let from = 0;
  for (const [a, b] of holes) {
    if (a > from) keep.push([from, a]);
    from = Math.max(from, b);
  }
  if (from < total) keep.push([from, total]);
  const point = (d: number) => {
    let i = 1;
    while (i < s.length - 1 && s[i] < d) i++;
    const t = s[i] > s[i - 1] ? (d - s[i - 1]) / (s[i] - s[i - 1]) : 0;
    return new THREE.Vector2().lerpVectors(pts[i - 1], pts[i], Math.min(1, Math.max(0, t)));
  };
  const pieces: THREE.Vector2[][] = [];
  for (const [a, b] of keep) {
    if (b - a < minLength) continue;
    const piece = [point(a)];
    for (let i = 0; i < pts.length; i++) if (s[i] > a && s[i] < b) piece.push(pts[i]);
    piece.push(point(b));
    pieces.push(piece);
  }
  return pieces;
}
