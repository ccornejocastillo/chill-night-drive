import { RAILWAY } from '../config';
import type { CityData, Flat, Rail } from '../types';

// Where the parts of the railway go (docs/design.md §5.7). Pure geometry, tested on its own; railway.ts draws them.

/** A point of the line: there, its height, the way the line goes (a unit vector) and how far along it is, meters. */
export interface Station {
  x: number;
  z: number;
  y: number;
  ux: number;
  uz: number;
  s: number;
}

/** The line's own points and enough between them for one every `step` m or closer. */
export function stations([, f, ys]: Rail, step: number): Station[] {
  const out: Station[] = [];
  let s = 0;
  for (let i = 0; i + 1 < ys.length; i++) {
    const [x, z, qx, qz] = f.slice(i * 2, i * 2 + 4);
    const l = Math.hypot(qx - x, qz - z);
    if (!l) continue;
    const n = Math.ceil(l / step);
    for (let k = 0; k < n; k++) out.push({ x: x + ((qx - x) * k) / n, z: z + ((qz - z) * k) / n, y: ys[i] + ((ys[i + 1] - ys[i]) * k) / n, ux: (qx - x) / l, uz: (qz - z) / l, s: s + (l * k) / n });
    s += l;
  }
  const last = out[out.length - 1];
  out.push({ ...last, x: f[f.length - 2], z: f[f.length - 1], y: ys[ys.length - 1], s });
  // at a bend the line goes halfway between its two sides, so what is beside it has no gaps or folds
  return out.map((p, i) => {
    if (!i || i === out.length - 1) return p;
    const [ux, uz] = [out[i - 1].ux + p.ux, out[i - 1].uz + p.uz];
    const l = Math.hypot(ux, uz) || 1;
    return { ...p, ux: ux / l, uz: uz / l };
  });
}

/** A mast beside the line: where it stands, its height there, and the way to the line (a unit vector). */
export interface Mast {
  x: number;
  z: number;
  y: number;
  tx: number;
  tz: number;
}

/**
 * The masts, on the sea's side (the right of who goes along the line): the farthest apart that keeps the wire
 * between two of them over the track, and none where it is `taken` (a street, a dirt track), but a little before.
 */
export function masts(line: Station[], taken: (x: number, z: number) => boolean): Mast[] {
  const { every, off, stray } = RAILWAY.mast;
  const at = (p: Station): Mast => ({ x: p.x - p.uz * off, z: p.z + p.ux * off, y: p.y, tx: p.uz, tz: -p.ux });
  const free = (i: number) => {
    const m = at(line[i]);
    return !taken(m.x, m.z);
  };
  let i = 0;
  while (i < line.length && !free(i)) i++;
  const out: Mast[] = [];
  while (i < line.length) {
    out.push(at(line[i]));
    if (i === line.length - 1) break;
    let next = i + 1;
    let fits = next;
    for (let k = i + 1; k < line.length && line[k].s - line[i].s <= every; k++) {
      const [dx, dz] = [line[k].x - line[i].x, line[k].z - line[i].z];
      const l = Math.hypot(dx, dz) || 1;
      if (line.slice(i, k).some((p) => Math.abs((p.x - line[i].x) * dz - (p.z - line[i].z) * dx) / l > stray)) break;
      next = k;
      if (free(k)) fits = k;
    }
    // (over a street wider than that, the first place past it)
    if (!free(fits)) while (next < line.length && !free(next)) next++;
    else next = fits;
    i = next;
  }
  return out;
}

/** Where the line is crossed on the level: the point, the way the line goes, the way over it (unit vectors), half the width of the way, and the street it is (its index in `roads`), or null for a dirt track. */
export interface Level {
  x: number;
  z: number;
  ux: number;
  uz: number;
  vx: number;
  vz: number;
  half: number;
  street: number | null;
}

const unit = (x: number, z: number): [number, number] => {
  const l = Math.hypot(x, z) || 1;
  return [x / l, z / l];
};

/** Every place where a street or a dirt track goes over the line. */
export function levels(city: Pick<CityData, 'roads' | 'rails' | 'railCross' | 'tracks'>): Level[] {
  const out: Level[] = (city.railCross ?? []).map(([x, z, angle, road]) => {
    const [w, f] = city.roads[road];
    // the street's own direction there: between its points on both sides
    let k = 0;
    for (let i = 2; i < f.length; i += 2) if (Math.hypot(f[i] - x, f[i + 1] - z) < Math.hypot(f[k] - x, f[k + 1] - z)) k = i;
    const [a, b] = [Math.max(0, k - 2), Math.min(f.length - 2, k + 2)];
    const [vx, vz] = unit(f[b] - f[a], f[b + 1] - f[a + 1]);
    return { x, z, ux: Math.cos(angle), uz: Math.sin(angle), vx, vz, half: w / 2, street: road };
  });
  for (const [, width, f] of city.tracks ?? [])
    for (const [, g] of city.rails ?? [])
      for (let i = 0; i + 3 < f.length; i += 2)
        for (let k = 0; k + 3 < g.length; k += 2) {
          const hit = meet(f, i, g, k);
          if (!hit) continue;
          const [ux, uz] = unit(g[k + 2] - g[k], g[k + 3] - g[k + 1]);
          // (over a few meters: a track's own points are close together)
          const [a, b] = [Math.max(0, i - 4), Math.min(f.length - 2, i + 6)];
          const [vx, vz] = unit(f[b] - f[a], f[b + 1] - f[a + 1]);
          out.push({ x: hit[0], z: hit[1], ux, uz, vx, vz, half: width / 2, street: null });
        }
  return out;
}

/** Where two lines' segments cross (by the index of their first point), or null. */
function meet(f: Flat, i: number, g: Flat, k: number): [number, number] | null {
  const [ax, az, bx, bz] = [f[i], f[i + 1], f[i + 2] - f[i], f[i + 3] - f[i + 1]];
  const [cx, cz, dx, dz] = [g[k], g[k + 1], g[k + 2] - g[k], g[k + 3] - g[k + 1]];
  const det = bx * dz - bz * dx;
  if (Math.abs(det) < 1e-9) return null;
  const t = ((cx - ax) * dz - (cz - az) * dx) / det;
  const u = ((cx - ax) * bz - (cz - az) * bx) / det;
  return t >= 0 && t < 1 && u >= 0 && u < 1 ? [ax + bx * t, az + bz * t] : null;
}

/** How far along the line, from the crossing's middle, the way's edges are at `aside` m to the right of the line, with `more` m on each side. */
export function reach(at: Level, aside: number, more: number): [number, number] {
  // the way goes along v; on the line's axes, v is (along, across)
  const along = at.vx * at.ux + at.vz * at.uz;
  const across = -at.vx * at.uz + at.vz * at.ux;
  // (never flatter than 25°, or a crossing at a glance would go on for ever)
  const sin = Math.sign(across || 1) * Math.max(Math.abs(across), 0.42);
  const middle = (aside * along) / sin;
  const half = (at.half + more) / Math.abs(sin);
  return [middle - half, middle + half];
}

/** Where a way stops before the line: the foot of its crossed boards, on its right, the way they look, and how far along the way that is from the line's middle. */
export interface Warning {
  x: number;
  z: number;
  nx: number;
  nz: number;
  back: number;
}

/** The two of a crossing: first for who goes along `v`, then for who comes the other way. */
export function warnings(at: Level): Warning[] {
  const { back, aside } = RAILWAY.warning;
  return [1, -1].map((k) => {
    const [dx, dz] = [at.vx * k, at.vz * k];
    const o = at.half + aside;
    // how fast the way nears the line, and how much nearer to it its right side is where it is oblique: neither
    // that side nor its middle, where a barrier ends, comes closer than `back`
    const across = -dx * at.uz + dz * at.ux;
    const nearer = Math.max(0, o * (dz * at.uz + dx * at.ux) * Math.sign(across || 1));
    const s = (back + nearer) / Math.max(0.42, Math.abs(across));
    return { x: at.x - dx * s - dz * o, z: at.z - dz * s + dx * o, nx: -dx, nz: -dz, back: s };
  });
}

/** How far along the line the nearest of its points to (x, z) is. */
export function alongLine(line: Station[], x: number, z: number): number {
  let best = Infinity;
  let s = 0;
  for (const p of line) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < best) [best, s] = [d, p.s];
  }
  return s;
}
