import * as THREE from 'three';
import type { Flat } from '../types';

/**
 * A drivable path: a polyline sampled every ~2 m, measured by distance `s` from its start.
 * Also knows the street name and the OSM road under each sample.
 */
export class Route {
  readonly points: THREE.Vector2[] = [];
  /** Cumulative distance at each point. */
  private readonly cum: number[] = [0];
  readonly length: number;

  constructor(
    flat: Flat,
    /** Street-name changes: [sample index, name]. */
    private readonly names: [number, string][],
    /** Index into city.roads for each sample. */
    private readonly roadIdx: number[],
  ) {
    for (let i = 0; i + 1 < flat.length; i += 2) this.points.push(new THREE.Vector2(flat[i], flat[i + 1]));
    for (let i = 1; i < this.points.length; i++) this.cum.push(this.cum[i - 1] + this.points[i].distanceTo(this.points[i - 1]));
    this.length = this.cum[this.cum.length - 1] || 1;
  }

  /** Index of the sample at or just before distance `s` (binary search). */
  indexAt(s: number): number {
    let lo = 0;
    let hi = this.cum.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (this.cum[m] <= s) lo = m;
      else hi = m;
    }
    return lo;
  }

  /** Position at distance `s` (clamped to the route). x = east, y = z (south). */
  at(s: number, out = new THREE.Vector2()): THREE.Vector2 {
    const c = Math.max(0, Math.min(this.length - 0.01, s));
    const i = this.indexAt(c);
    const t = (c - this.cum[i]) / (this.cum[i + 1] - this.cum[i] || 1);
    return out.lerpVectors(this.points[i], this.points[Math.min(i + 1, this.points.length - 1)], t);
  }

  /** Direction of travel at `s`, in radians (atan2 of z over x), averaged over ±3 m. */
  heading(s: number): number {
    const a = this.at(s - 3);
    const b = this.at(s + 3);
    return Math.atan2(b.y - a.y, b.x - a.x);
  }

  /** Street name at `s`. */
  nameAt(s: number): string {
    const i = this.indexAt(s);
    let name = '';
    for (const [k, n] of this.names) if (k <= i) name = n;
    return name;
  }

  /** Index into city.roads of the road under `s`, or -1 if unknown. */
  roadAt(s: number): number {
    return this.roadIdx[this.indexAt(Math.max(0, Math.min(this.length - 0.01, s)))] ?? -1;
  }
}
