import * as THREE from 'three';
import type { Road } from '../types';

const key = (x: number, z: number) => `${x.toFixed(1)},${z.toFixed(1)}`;

/** Unit direction of a polyline at its vertex `i` (from the previous vertex to the next one). */
function direction(flat: number[], i: number): [number, number] {
  const a = Math.max(0, i - 1) * 2;
  const b = Math.min(flat.length / 2 - 1, i + 1) * 2;
  const dx = flat[b] - flat[a];
  const dz = flat[b + 1] - flat[a + 1];
  const l = Math.hypot(dx, dz) || 1;
  return [dx / l, dz / l];
}

/** Crossings at a shallower angle than this are treated as this angle (sin), so clearances stay bounded. */
const MIN_SIN = 0.3;
/** Roads meeting at less than this (sin, about 8°) are one street carrying on, not a crossing. */
const CONTINUES = 0.14;

/**
 * Where each road meets another (a vertex they share, as OSM ways share their junction nodes), and
 * how far from that point its lane markings must stop: far enough that none of its markings (which
 * run up to half its own width off its center line) reaches into the other road, plus `margin`. At a
 * right angle that is half the other road's width; at a slant it is more, as the other road is cut
 * at a slant too. One list per road: [vertex index, clearance in meters].
 */
export function junctionClearances(roads: Road[], margin: number): [number, number][][] {
  const at = new Map<string, { road: number; w: number; dir: [number, number] }[]>();
  roads.forEach(([w, flat], r) => {
    for (let i = 0; i + 1 < flat.length; i += 2) {
      const k = key(flat[i], flat[i + 1]);
      const entry = { road: r, w, dir: direction(flat, i / 2) };
      const list = at.get(k);
      if (list) list.push(entry);
      else at.set(k, [entry]);
    }
  });
  return roads.map(([w, flat], r) => {
    const out: [number, number][] = [];
    for (let i = 0; i + 1 < flat.length; i += 2) {
      const [ux, uz] = direction(flat, i / 2);
      let clear = 0;
      for (const o of at.get(key(flat[i], flat[i + 1])) ?? []) {
        if (o.road === r) continue;
        const raw = Math.abs(ux * o.dir[1] - uz * o.dir[0]);
        // the same street carrying on (split where a bridge starts, say): nothing to clear
        if (raw < CONTINUES) continue;
        const sin = Math.max(MIN_SIN, raw);
        const cos = Math.sqrt(1 - sin * sin);
        clear = Math.max(clear, o.w / 2 / sin + ((w / 2) * cos) / sin);
      }
      if (clear > 0) out.push([i / 2, Math.round((clear + margin) * 100) / 100]);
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
