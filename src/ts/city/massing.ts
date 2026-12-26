import { MASSING } from '../config';
import { seeded } from '../props/random';
import type { Building, Flat, NeonSign } from '../types';

// The shape of a building over its footprint (docs/design.md §5.2). `city.json` gives a footprint and
// a height; the setbacks of the tall ones are worked out here, from the building's own place, so
// the same building always has the same shape and the data does not change.

/** A part of a building: its footprint and where it starts and ends, meters over the building's foot. */
export interface Tier {
  flat: Flat;
  from: number;
  to: number;
}

/** A number that belongs to the building (from where it stands), to seed its variations; `salt` gives another. */
export function buildingSeed(flat: Flat, salt = 0): number {
  const [x, z] = [Math.round(flat[0] * 10), Math.round(flat[1] * 10)];
  return (Math.imul(x, 73856093) ^ Math.imul(z, 19349663) ^ Math.imul(salt + 1, 83492791)) >>> 0;
}

/** A point of a four-cornered footprint: `u` of the way along its first side and `v` across it, 0…1. */
export function inQuad(f: Flat, u: number, v: number): [number, number] {
  const at = (k: 0 | 1) => {
    const a = f[k] + (f[2 + k] - f[k]) * u;
    const b = f[6 + k] + (f[4 + k] - f[6 + k]) * u;
    return a + (b - a) * v;
  };
  return [at(0), at(1)];
}

/** Width (along the first side) and depth of a four-cornered footprint, meters. */
export const quadSize = (f: Flat): [number, number] => [Math.hypot(f[2] - f[0], f[3] - f[1]), Math.hypot(f[6] - f[0], f[7] - f[1])];

/** The footprint pulled in by `in0…in3` meters on its sides (first side, second, third, fourth). */
function inset(f: Flat, [a, b, c, d]: number[]): Flat {
  const [w, h] = quadSize(f);
  const [u0, u1, v0, v1] = [d / w, 1 - b / w, a / h, 1 - c / h];
  return [...inQuad(f, u0, v0), ...inQuad(f, u1, v0), ...inQuad(f, u1, v1), ...inQuad(f, u0, v1)];
}

/**
 * The parts of a building `h` meters high, from the ground up: one for most; tall ones may step
 * back once or twice, evenly or on one or two sides only. Footprints that are not four-cornered
 * (an old OSM city) stay in one piece.
 */
export function tiers(h: number, flat: Flat): Tier[] {
  const whole: Tier[] = [{ flat, from: 0, to: h }];
  if (h < MASSING.minHeight || flat.length !== 8) return whole;
  const random = seeded(buildingSeed(flat));
  if (random() < MASSING.plain) return whole;
  const steps = h >= MASSING.twoSteps && random() < 0.6 ? 2 : 1;
  const out: Tier[] = [];
  let part = flat;
  let from = 0;
  for (let s = 0; s < steps; s++) {
    const [w, d] = quadSize(part);
    // how much each pair of sides can give up and still leave a tower on top
    const give = (size: number) => Math.min(size * MASSING.inset[1], (size - MASSING.minWidth) / 2);
    if (give(w) < MASSING.minInset || give(d) < MASSING.minInset) break;
    const by = (size: number) => Math.max(MASSING.minInset, give(size) * (MASSING.inset[0] / MASSING.inset[1] + random() * (1 - MASSING.inset[0] / MASSING.inset[1])));
    const [across, along] = [by(d), by(w)];
    // evenly all round, or pushed to a corner: twice the step on two sides and none on the others
    let sides = [across, along, across, along];
    if (random() < MASSING.offset) sides = random() < 0.5 ? [2 * across, 2 * along, 0, 0] : [0, 0, 2 * across, 2 * along];
    const [lo, hi] = steps === 1 ? MASSING.oneStep : MASSING.step[s];
    const to = h * (lo + (hi - lo) * random());
    out.push({ flat: part, from, to });
    part = inset(part, sides);
    from = to;
  }
  out.push({ flat: part, from, to: h });
  return out;
}

/** The buildings a roof sign of `city.json` stands on: the sign is on the edge of their roof, so it must stay where it is. */
export function underSigns(blds: Building[], signs: NeonSign[]): Set<number> {
  const out = new Set<number>();
  for (const [x, z, , y, , sh, , , kind] of signs) {
    if (kind !== 1) continue;
    let best = -1;
    let near = 3;
    blds.forEach(([h, f], i) => {
      if (Math.abs(f[0] - x) > 80 || Math.abs(f[1] - z) > 80 || Math.abs(y - sh / 2 - h) > 2) return;
      for (let k = 0; k < f.length; k += 2) {
        const [ax, az, bx, bz] = [f[k], f[k + 1], f[(k + 2) % f.length], f[(k + 3) % f.length]];
        const l2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2));
        const d = Math.hypot(ax + (bx - ax) * t - x, az + (bz - az) * t - z);
        if (d < near) [near, best] = [d, i];
      }
    });
    if (best >= 0) out.add(best);
  }
  return out;
}
