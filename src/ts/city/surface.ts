import type { Foot, Road } from '../types';
import { bridgeHeight, footbridgeHeight, type Height } from './drape';
import type { Terrain } from './terrain';

// What the car drives on (docs/design.md §4.6): the ground, or a bridge's deck where a bridge
// passes. Elevated roads and tunnels (later steps) add their decks here, and the car's own height
// then picks between surfaces stacked at one point.

interface Deck {
  flat: number[];
  half: number;
  height: Height;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export class Surface {
  private readonly decks: Deck[] = [];

  constructor(
    private readonly terrain: Terrain,
    roads: Road[] = [],
    foot: Foot[] = [],
  ) {
    if (terrain.isFlat) return;
    const add = (flat: number[], w: number, height: Height) => {
      let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (let i = 0; i + 1 < flat.length; i += 2) [x0, z0, x1, z1] = [Math.min(x0, flat[i]), Math.min(z0, flat[i + 1]), Math.max(x1, flat[i]), Math.max(z1, flat[i + 1])];
      const half = w / 2 + 1;
      this.decks.push({ flat, half, height, x0: x0 - half, z0: z0 - half, x1: x1 + half, z1: z1 + half });
    };
    for (const r of roads) if (r[7]) add(r[1], r[0], bridgeHeight(r[1], terrain));
    for (const [w, flat, bridge] of foot) if (bridge) add(flat, w, footbridgeHeight(flat, terrain));
  }

  /** Height of what is under (x, z): a bridge's deck if one passes there, else the ground. */
  height(x: number, z: number): number {
    for (const d of this.decks) {
      if (x < d.x0 || x > d.x1 || z < d.z0 || z > d.z1) continue;
      if (near(d.flat, x, z, d.half)) return d.height(x, z);
    }
    return this.terrain.height(x, z);
  }

  /** The ground's slope at (x, z), rise over run (bridges are never too steep). */
  slope(x: number, z: number): number {
    return this.terrain.slope(x, z);
  }
}

/** Whether (x, z) is within `r` of the polyline. */
function near(f: number[], x: number, z: number, r: number): boolean {
  for (let i = 0; i + 3 < f.length; i += 2) {
    const [ax, az, dx, dz] = [f[i], f[i + 1], f[i + 2] - f[i], f[i + 3] - f[i + 1]];
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    if ((ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2 <= r * r) return true;
  }
  return false;
}
