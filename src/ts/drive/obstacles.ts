import type { Flat, Road } from '../types';
import type { CarBounds } from './car';

const CELL = 20;

const key = (cx: number, cz: number) => `${cx},${cz}`;

/** Whether (x, z) is inside the closed polygon `flat` (even-odd rule). */
function inside(x: number, z: number, flat: Flat): boolean {
  let hit = false;
  const n = flat.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const xi = flat[i];
    const zi = flat[i + 1];
    const xj = flat[j];
    const zj = flat[j + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}

/** Whether the circle (x, z, r) touches an edge of the closed polygon `flat`. */
function touchesEdge(x: number, z: number, r: number, flat: Flat): boolean {
  const n = flat.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const ax = flat[j];
    const az = flat[j + 1];
    const dx = flat[i] - ax;
    const dz = flat[i + 1] - az;
    const l2 = dx * dx + dz * dz;
    const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    const ex = ax + dx * t - x;
    const ez = az + dz * t - z;
    if (ex * ex + ez * ez < r * r) return true;
  }
  return false;
}

/** Points (trunks, poles) bucketed in the grid, each with its own radius. */
class Points {
  private readonly grid = new Map<string, number[]>();
  private readonly xzr: number[] = [];

  add(flat: Flat, radius: number) {
    for (let i = 0; i + 1 < flat.length; i += 2) {
      const n = this.xzr.length / 3;
      this.xzr.push(flat[i], flat[i + 1], radius);
      const k = key(Math.floor(flat[i] / CELL), Math.floor(flat[i + 1] / CELL));
      const list = this.grid.get(k);
      if (list) list.push(n);
      else this.grid.set(k, [n]);
    }
  }

  /** Whether the circle (x, z, r) overlaps any point's circle. Radii are well under a cell. */
  hits(x: number, z: number, r: number): boolean {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const n of this.grid.get(key(cx + i, cz + j)) ?? []) {
          const dx = this.xzr[n * 3] - x;
          const dz = this.xzr[n * 3 + 1] - z;
          const reach = this.xzr[n * 3 + 2] + r;
          if (dx * dx + dz * dz < reach * reach) return true;
        }
    return false;
  }
}

/** The rectangle the car may drive in: the end of the map. */
export interface Extent {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** The end of the map: the box around every street (the OSM crop ends a little past it). */
export function cityExtent(roads: Road[], margin = 0): Extent {
  const e: Extent = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const [, flat] of roads)
    for (let i = 0; i + 1 < flat.length; i += 2) {
      e.minX = Math.min(e.minX, flat[i]);
      e.maxX = Math.max(e.maxX, flat[i]);
      e.minZ = Math.min(e.minZ, flat[i + 1]);
      e.maxZ = Math.max(e.maxZ, flat[i + 1]);
    }
  return { minX: e.minX - margin, maxX: e.maxX + margin, minZ: e.minZ - margin, maxZ: e.maxZ + margin };
}

/**
 * What the car can hit (docs/design.md §7, Phase D.5): building footprints and water
 * (ponds, lakes, the sea) as polygons, trunks and poles as small circles, holes in the ground
 * (channels) and the end of the map. Water and holes are open where a bridge spans them. Everything
 * else, streets, sidewalks, squares and parks, is open. Pure geometry with no three.js, so it is
 * tested on its own.
 */
/**
 * Where an elevated deck covers a point: the height of the one something at height `y` is on or
 * under (decks can be stacked) and the first layer's under it (the street, the ground), or null
 * (`Surface.deckNear`).
 */
export type Overhead = (x: number, z: number, y: number) => { deck: number; below: number } | null;

/** How decks act on a car (docs/design.md §4.6): what counts as being on one, and how low one may be to pass under. */
export const DECKS = { on: 0.6, off: 1.5, headroom: 4.5 };

export class Obstacles {
  /** The elevated decks, for a car whose height is known (`free` with `y`). */
  overhead: Overhead | null = null;
  /** Whether a circle touches one of the other cars on the streets. */
  cars: ((x: number, z: number, r: number) => boolean) | null = null;
  private readonly polygons: Flat[] = [];
  private readonly boxes: number[] = [];
  private readonly polyGrid = new Map<string, number[]>();
  /** Which polygons are water (open on a bridge). */
  private readonly wet: boolean[] = [];
  private readonly fixed = new Points();
  /** Points that move with the car (the street lamps around it), replaced as a whole. */
  private moving = new Points();

  constructor(
    polygons: Flat[],
    private readonly extent: Extent,
    private readonly hole: (x: number, z: number) => boolean = () => false,
    water: Flat[] = [],
    private readonly bridged: (x: number, z: number) => boolean = () => false,
  ) {
    for (const [flat, wet] of [...polygons.map((f): [Flat, boolean] => [f, false]), ...water.map((f): [Flat, boolean] => [f, true])]) {
      if (flat.length < 6) continue;
      let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (let i = 0; i + 1 < flat.length; i += 2) {
        x0 = Math.min(x0, flat[i]);
        x1 = Math.max(x1, flat[i]);
        z0 = Math.min(z0, flat[i + 1]);
        z1 = Math.max(z1, flat[i + 1]);
      }
      const n = this.polygons.length;
      this.polygons.push(flat);
      this.wet.push(wet);
      this.boxes.push(x0, z0, x1, z1);
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
        for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
          const list = this.polyGrid.get(key(cx, cz));
          if (list) list.push(n);
          else this.polyGrid.set(key(cx, cz), [n]);
        }
    }
  }

  /** Adds fixed round obstacles (tree trunks, signal and sign poles) of the given radius. */
  addPoints(flat: Flat, radius: number) {
    this.fixed.add(flat, radius);
  }

  /** Replaces the moving round obstacles (the lamps placed around the car). */
  setMoving(flat: Flat, radius: number) {
    this.moving = new Points();
    this.moving.add(flat, radius);
  }

  /**
   * Whether a circle of radius `r` centered at (x, z) is clear of every obstacle, for a car whose
   * wheels are at height `y` (NaN: unknown, the first layer). Up on an elevated deck (where it stands
   * more than `DECKS.off` m over the street) the car must stay on the deck, between its railings, and
   * nothing below it counts; under one, a deck lower than `DECKS.headroom` m stops it.
   */
  free(x: number, z: number, r: number, y = NaN): boolean {
    if (this.cars?.(x, z, r)) return false;
    const deck = this.overhead && !Number.isNaN(y) ? this.overhead(x, z, y) : null;
    if (deck && deck.deck - deck.below > DECKS.off) {
      if (y >= deck.deck - DECKS.on) {
        // on the deck: the circle's rim must be on it too
        for (const [px, pz] of [
          [x + r, z],
          [x - r, z],
          [x, z + r],
          [x, z - r],
        ]) {
          const rim = this.overhead!(px, pz, y);
          if (!rim || Math.abs(rim.deck - deck.deck) > DECKS.off) return false;
        }
        return true;
      }
      if (deck.deck - deck.below < DECKS.headroom) return false;
    }
    return this.freeBelow(x, z, r);
  }

  /** `free` on the first layer: the ground, the streets and the bridges. */
  private freeBelow(x: number, z: number, r: number): boolean {
    const { minX, maxX, minZ, maxZ } = this.extent;
    if (x - r < minX || x + r > maxX || z - r < minZ || z + r > maxZ) return false;
    // the hole is sampled at the center and four points on the rim
    if (this.hole(x, z) || this.hole(x + r, z) || this.hole(x - r, z) || this.hole(x, z + r) || this.hole(x, z - r)) return false;
    if (this.fixed.hits(x, z, r) || this.moving.hits(x, z, r)) return false;
    const seen = new Set<number>();
    let onBridge: boolean | null = null;
    for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++)
      for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++)
        for (const n of this.polyGrid.get(key(cx, cz)) ?? []) {
          if (seen.has(n)) continue;
          seen.add(n);
          const b = n * 4;
          if (x + r < this.boxes[b] || x - r > this.boxes[b + 2] || z + r < this.boxes[b + 1] || z - r > this.boxes[b + 3]) continue;
          const flat = this.polygons[n];
          if (!(inside(x, z, flat) || touchesEdge(x, z, r, flat))) continue;
          // water under a bridge is no obstacle, if the bridge is under the whole circle: a car on a
          // bridge keeps between its railings (asked once, and only when it matters)
          if (this.wet[n] && (onBridge ??= [[x, z], [x + r, z], [x - r, z], [x, z + r], [x, z - r]].every(([px, pz]) => this.bridged(px, pz)))) continue;
          return false;
        }
    return true;
  }
}

/**
 * The car's body as three circles along its length (rear, middle, front), each as wide as the car:
 * the pose (x, z, heading) is allowed when all three are clear.
 */
export function carBody(obstacles: Obstacles, length: number, width: number, level: { y: number } = { y: NaN }): CarBounds {
  const r = width / 2;
  const reach = length / 2 - r;
  return (x, z, heading) => {
    const fx = Math.cos(heading) * reach;
    const fz = Math.sin(heading) * reach;
    const y = level.y;
    return obstacles.free(x, z, r, y) && obstacles.free(x + fx, z + fz, r, y) && obstacles.free(x - fx, z - fz, r, y);
  };
}
