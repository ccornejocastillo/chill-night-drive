import { ELEVATED, type Foot, type Road } from '../types';
import { bridgeHeights, footbridgeHeight } from './drape';
import type { Terrain } from './terrain';

// What is under a point (docs/design.md §4.6): a road (level across, on its own profile), a bridge's
// deck, or else the ground; and, over them, the elevated decks (`ELEVATED` roads), a second layer.
// The props stand on the first layer. The car drives on either: its own height picks between the
// surfaces stacked at one point (`under`).

/** Something with a height and a slope at every point: the ground (`Terrain`) or the `Surface`. */
export interface Ground {
  height(x: number, z: number): number;
  normal(x: number, z: number): [number, number, number];
}

interface Deck {
  flat: number[];
  half: number;
  /** 0: on the ground (roads, bridges, footbridges); 1: an elevated deck, over them. */
  layer: number;
  /** The deck's height at each point of `flat`; between points it changes evenly. */
  ys: number[];
}

/** A deck and those of its segments (by first point) that come near a grid cell. */
interface Near {
  deck: Deck;
  segs: number[];
}

/** A car (or anything going up a ramp) steps onto a surface up to this far above it, meters. */
const STEP = 1;

/** Elevated decks over one point this far apart or more are separate levels (a spiral over itself), meters. */
const STACK = 3;

/** Grid cell size for finding the roads near a point, meters. */
const CELL = 40;

/**
 * The key of grid cell (cx, cz): a number, as the headlights alone look up hundreds of cells a frame
 * and making a string for each cost more than the lookup. Good for cities within ±32,768 cells.
 */
const cellKey = (cx: number, cz: number) => (cx + 0x8000) * 0x10000 + (cz + 0x8000);

/** How far past a road's edge its sidewalks reach, meters (`Surface.street`). */
export const SIDEWALK_REACH = 6;

export class Surface implements Ground {
  // each cell lists only the segments near it, not whole roads: a long road would otherwise be
  // measured end to end at every query, which made building the sidewalks take seconds
  private readonly cells = new Map<number, Near[]>();

  /** Whether there is any elevated deck: without one (Lowlight) nothing looks for the levels over a point. */
  private elevated = false;

  constructor(
    private readonly terrain: Terrain,
    roads: Road[] = [],
    foot: Foot[] = [],
    roadY: (number[] | 0)[] = [],
  ) {
    if (terrain.isFlat) return;
    roads.forEach((r, i) => {
      const ys = roadY[i];
      const layer = r[7] === ELEVATED ? 1 : 0;
      if (ys) this.add(r[1], r[0], ys, layer);
      else if (r[7]) this.add(r[1], r[0], bridgeHeights(r[1], terrain), layer);
    });
    for (const [w, flat, bridge] of foot) if (bridge) this.add(flat, w, new Array<number>(flat.length / 2).fill(footbridgeHeight(flat, terrain)), 0);
  }

  /** Adds a deck of its own (a wooden pier's), `ys` high at each of its line's points. */
  lay(flat: number[], w: number, ys: number[]) {
    if (!this.terrain.isFlat) this.add(flat, w, ys, 0);
  }

  private add(flat: number[], w: number, ys: number[], layer: number) {
    const deck: Deck = { flat, half: w / 2 + 0.5, ys, layer };
    if (layer === 1) this.elevated = true;
    const mine = new Map<number, Near>();
    // each segment is registered as far as a sidewalk beside it reaches (`street`), so the segment
    // nearest a point it covers or borders is always listed in the point's cell
    const pad = deck.half + SIDEWALK_REACH;
    for (let i = 0; i + 3 < flat.length; i += 2) {
      const [x0, x1] = [Math.min(flat[i], flat[i + 2]) - pad, Math.max(flat[i], flat[i + 2]) + pad];
      const [z0, z1] = [Math.min(flat[i + 1], flat[i + 3]) - pad, Math.max(flat[i + 1], flat[i + 3]) + pad];
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
        for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
          const k = cellKey(cx, cz);
          let near = mine.get(k);
          if (!near) {
            near = { deck, segs: [] };
            mine.set(k, near);
            const list = this.cells.get(k);
            if (list) list.push(near);
            else this.cells.set(k, [near]);
          }
          near.segs.push(i / 2);
        }
    }
  }

  /** Height of what is under (x, z) on the first layer: the roads or bridges that cover the point (`deck`), else the ground. */
  height(x: number, z: number): number {
    return this.deck(x, z) ?? this.terrain.height(x, z);
  }

  /** Height of the ground itself at (x, z), under any road. */
  ground(x: number, z: number): number {
    return this.terrain.height(x, z);
  }

  /**
   * Height of the surface under something at height `y` at (x, z): of the layers there (the first,
   * and an elevated deck if one covers the point), the highest no more than `STEP` m above `y`, or
   * the lowest if none is. A car on a deck keeps to the deck, one under it to the street; NaN (not
   * known yet) takes the first layer.
   */
  under(x: number, z: number, y: number): number {
    const low = this.height(x, z);
    if (Number.isNaN(y)) return low;
    // elevated decks can be stacked (a spiral passing over itself): the highest the car can step onto
    let best: number | null = null;
    for (const h of this.levels(x, z)) if (h <= y + STEP && h > low && (best === null || h > best)) best = h;
    return best === null ? low : this.deck(x, z, 1, best)!;
  }

  /**
   * The elevated deck at (x, z) that something at height `y` is on or under: the highest no more than
   * `STEP` m above `y`, else the lowest (NaN: the lowest); null if no deck covers the point.
   */
  deckNear(x: number, z: number, y: number): number | null {
    const levels = this.levels(x, z);
    if (!levels.length) return null;
    let best = levels[0];
    if (!Number.isNaN(y)) for (const h of levels) if (h <= y + STEP) best = h;
    return this.deck(x, z, 1, best);
  }

  /** Whether an elevated deck covers (x, z) at least `clear` m over the first layer (a car under it, or a lamp, would hit it). */
  overhead(x: number, z: number, clear = 0): number | null {
    const high = this.deck(x, z, 1);
    if (high === null) return null;
    const gap = high - this.height(x, z);
    return gap > clear ? gap : null;
  }

  /** The heights of the separate elevated decks over (x, z), lowest first (one per stack, `STACK` m apart or more). */
  private levels(x: number, z: number): number[] {
    if (!this.elevated) return [];
    const list = this.cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return [];
    const ys: number[] = [];
    for (const n of list) {
      if (n.deck.layer !== 1) continue;
      const at = nearest(n, x, z);
      if (at.d <= n.deck.half) ys.push(at.y);
    }
    ys.sort((a, b) => a - b);
    return ys.filter((y, i) => i === 0 || y - ys[i - 1] >= STACK);
  }

  /**
   * Height of the roads and decks covering (x, z), or null if none does. Each road is level across,
   * on its own profile; where two overlap (a junction) their heights are blended, each weighing more
   * the nearer the point is to its middle line and nothing at its edge. Every road drawn with this
   * meets the others without a step wherever they overlap, and the car drives on the same surface.
   */
  deck(x: number, z: number, layer = 0, near?: number): number | null {
    if (layer === 1 && !this.elevated) return null;
    const list = this.cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return null;
    // where elevated decks are stacked, only those at one level blend (the lowest, unless `near` says)
    if (layer === 1 && near === undefined) near = this.levels(x, z)[0];
    let sum = 0;
    let weights = 0;
    let only: number | null = null;
    let covering = 0;
    for (const n of list) {
      if (n.deck.layer !== layer) continue;
      const at = nearest(n, x, z);
      if (at.d > n.deck.half) continue;
      if (near !== undefined && Math.abs(at.y - near) >= STACK) continue;
      covering++;
      only = at.y;
      const w = (1 - at.d / n.deck.half) ** 2;
      sum += w * at.y;
      weights += w;
    }
    if (!covering) return null;
    // on its own road's edge (no weight) the point takes that road's height
    return weights > 1e-9 ? sum / weights : only;
  }

  /**
   * The street level at (x, z), for a sidewalk: the heights of the roads whose edges are within
   * `reach` m, blended by how near each is (so at a corner the sidewalk turns smoothly from one road's
   * height to the other's), or the ground if there is none.
   */
  street(x: number, z: number, reach: number): number {
    const list = this.cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    let sum = 0;
    let weights = 0;
    if (list)
      for (const n of list) {
        // sidewalks are on the first layer: the decks over them do not lift them
        if (n.deck.layer !== 0) continue;
        const at = nearest(n, x, z);
        const dd = Math.max(0, at.d - n.deck.half);
        if (dd >= reach) continue;
        const w = (1 - dd / reach) ** 4;
        sum += w * at.y;
        weights += w;
      }
    return weights > 0 ? sum / weights : this.terrain.height(x, z);
  }

  /** The elevated decks as a `Ground` of their own (null where there is none): for what stands on them, like their lamps. */
  get decks(): Ground {
    return {
      height: (x, z) => this.deck(x, z, 1) ?? this.height(x, z),
      normal: (x, z) => {
        const h = (px: number, pz: number) => this.deck(px, pz, 1) ?? this.height(px, pz);
        const dx = h(x + 0.5, z) - h(x - 0.5, z);
        const dz = h(x, z + 0.5) - h(x, z - 0.5);
        const l = Math.hypot(dx, 1, dz);
        return [-dx / l, 1 / l, -dz / l];
      },
    };
  }

  /** Unit normal of what is under (x, z), from heights 1 m around it. */
  normal(x: number, z: number): [number, number, number] {
    const dx = (this.height(x + 0.5, z) - this.height(x - 0.5, z)) / 1;
    const dz = (this.height(x, z + 0.5) - this.height(x, z - 0.5)) / 1;
    const l = Math.hypot(dx, 1, dz);
    return [-dx / l, 1 / l, -dz / l];
  }
}

/** The point of a deck's listed segments nearest (x, z): its distance and the deck's height there. */
function nearest({ deck: { flat: f, ys }, segs }: Near, x: number, z: number): { d: number; y: number } {
  let best = Infinity;
  let y = ys[0];
  for (const s of segs) {
    const i = 2 * s;
    const ax = f[i];
    const az = f[i + 1];
    const dx = f[i + 2] - ax;
    const dz = f[i + 3] - az;
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    const d = (ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2;
    if (d < best) {
      best = d;
      y = ys[s] + (ys[s + 1] - ys[s]) * t;
    }
  }
  return { d: Math.sqrt(best), y };
}
