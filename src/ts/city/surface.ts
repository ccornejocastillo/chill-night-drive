import type { Foot, Road } from '../types';
import { bridgeHeight, footbridgeHeight, type Height, lineHeight } from './drape';
import type { Terrain } from './terrain';

// What is under a point (docs/design.md §4.6): a road (level across, on its own profile), a bridge's
// deck, or else the ground. The car drives on it and the props stand on it. Elevated roads and
// tunnels (later steps) add their decks here, and the car's own height then picks between surfaces
// stacked at one point.

/** Something with a height and a slope at every point: the ground (`Terrain`) or the `Surface`. */
export interface Ground {
  height(x: number, z: number): number;
  normal(x: number, z: number): [number, number, number];
}

interface Deck {
  flat: number[];
  half: number;
  height: Height;
}

/** Grid cell size for finding the roads near a point, meters. */
const CELL = 40;

/** How far past a road's edge its sidewalks reach, meters (`Surface.street`). */
export const SIDEWALK_REACH = 6;

export class Surface implements Ground {
  private readonly cells = new Map<string, Deck[]>();

  constructor(
    private readonly terrain: Terrain,
    roads: Road[] = [],
    foot: Foot[] = [],
    roadY: (number[] | 0)[] = [],
  ) {
    if (terrain.isFlat) return;
    roads.forEach((r, i) => {
      const ys = roadY[i];
      if (ys) this.add(r[1], r[0], lineHeight(r[1], ys));
      else if (r[7]) this.add(r[1], r[0], bridgeHeight(r[1], terrain));
    });
    for (const [w, flat, bridge] of foot) if (bridge) this.add(flat, w, footbridgeHeight(flat, terrain));
  }

  private add(flat: number[], w: number, height: Height) {
    const deck: Deck = { flat, half: w / 2 + 0.5, height };
    const seen = new Set<string>();
    // registered as far as a sidewalk beside it reaches (`street`)
    const pad = deck.half + SIDEWALK_REACH;
    for (let i = 0; i + 3 < flat.length; i += 2) {
      const [x0, x1] = [Math.min(flat[i], flat[i + 2]) - pad, Math.max(flat[i], flat[i + 2]) + pad];
      const [z0, z1] = [Math.min(flat[i + 1], flat[i + 3]) - pad, Math.max(flat[i + 1], flat[i + 3]) + pad];
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
        for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
          const k = `${cx},${cz}`;
          if (seen.has(k)) continue;
          seen.add(k);
          const list = this.cells.get(k);
          if (list) list.push(deck);
          else this.cells.set(k, [deck]);
        }
    }
  }

  /** Height of what is under (x, z): the road or deck whose middle line is nearest, if one covers the point, else the ground. */
  height(x: number, z: number): number {
    const list = this.cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
    if (list) {
      let best: Deck | null = null;
      let near = Infinity;
      for (const d of list) {
        const dd = distance(d.flat, x, z);
        if (dd <= d.half && dd < near) {
          near = dd;
          best = d;
        }
      }
      if (best) return best.height(x, z);
    }
    return this.terrain.height(x, z);
  }

  /**
   * The street level at (x, z), for a sidewalk: the heights of the roads whose edges are within
   * `reach` m, blended by how near each is (so at a corner the sidewalk turns smoothly from one road's
   * height to the other's), or the ground if there is none.
   */
  street(x: number, z: number, reach: number): number {
    const list = this.cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
    let sum = 0;
    let weights = 0;
    if (list)
      for (const d of list) {
        const dd = Math.max(0, distance(d.flat, x, z) - d.half);
        if (dd >= reach) continue;
        const w = (1 - dd / reach) ** 4;
        sum += w * d.height(x, z);
        weights += w;
      }
    return weights > 0 ? sum / weights : this.terrain.height(x, z);
  }

  /** Unit normal of what is under (x, z), from heights 1 m around it. */
  normal(x: number, z: number): [number, number, number] {
    const dx = (this.height(x + 0.5, z) - this.height(x - 0.5, z)) / 1;
    const dz = (this.height(x, z + 0.5) - this.height(x, z - 0.5)) / 1;
    const l = Math.hypot(dx, 1, dz);
    return [-dx / l, 1 / l, -dz / l];
  }
}

/** Distance from (x, z) to a polyline. */
function distance(f: number[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i + 3 < f.length; i += 2) {
    const [ax, az, dx, dz] = [f[i], f[i + 1], f[i + 2] - f[i], f[i + 3] - f[i + 1]];
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    best = Math.min(best, (ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2);
  }
  return Math.sqrt(best);
}
