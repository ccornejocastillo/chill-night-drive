import { SEAFRONT } from '../config';
import type { Flat } from '../types';

// Where the parts of the seafront go (docs/design.md §7, Phase C). Pure geometry, tested on its own; seafront.ts draws them.

/** Whether something can stand at (x, z). */
type Free = (x: number, z: number) => boolean;

/**
 * Points (x, z each) one every `every` m along the rail, the first `first` m in, `inward` m from it on the street's
 * side: where `distance` to the nearest road is shorter. One that is not `free` goes on to the first place that is.
 */
export function along(rail: Flat, every: number, first: number, inward: number, distance: (x: number, z: number) => number, free: Free = () => true): Flat {
  const out: Flat = [];
  let next = first;
  let s = 0;
  for (let i = 0; i + 3 < rail.length; i += 2) {
    const [ax, az, bx, bz] = rail.slice(i, i + 4);
    const l = Math.hypot(bx - ax, bz - az);
    if (!l) continue;
    const [nx, nz] = [-(bz - az) / l, (bx - ax) / l];
    const side = distance(ax + nx, az + nz) < distance(ax - nx, az - nz) ? inward : -inward;
    while (next <= s + l) {
      const t = (next - s) / l;
      const [x, z] = [ax + (bx - ax) * t + nx * side, az + (bz - az) * t + nz * side];
      if (free(x, z)) {
        out.push(x, z);
        next += every;
      } else next += 1;
    }
    s += l;
  }
  return out;
}

/** Whether (x, z) is within `reach` m of any of a line's points. */
export function near(line: Flat, x: number, z: number, reach: number): boolean {
  for (let i = 0; i < line.length; i += 2) if (Math.hypot(line[i] - x, line[i + 1] - z) < reach) return true;
  return false;
}

/** The rail as thin footprints, one per segment, for collisions. */
export function railFootprints(rails: Flat[]): Flat[] {
  const out: Flat[] = [];
  const t = SEAFRONT.base.thickness / 2;
  for (const f of rails)
    for (let i = 0; i + 3 < f.length; i += 2) {
      const [ax, az, bx, bz] = [f[i], f[i + 1], f[i + 2], f[i + 3]];
      const l = Math.hypot(bx - ax, bz - az) || 1;
      const nx = (-(bz - az) / l) * t;
      const nz = ((bx - ax) / l) * t;
      out.push([ax + nx, az + nz, bx + nx, bz + nz, bx - nx, bz - nz, ax - nx, az - nz]);
    }
  return out;
}
