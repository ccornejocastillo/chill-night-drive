import { Terrain } from '../city/terrain';
import { closestOnSegment, dist, inPolygon, lerp, type P } from './geom';
import type { Skeleton } from './skeleton';
import type { Water } from './water';

// The relief (docs/design.md §4.6): the natural ground from the skeleton's ridges, peaks and
// plateaus, then each road's height profile within its grade limit, then the ground carved so that
// it is flat across every road. Deterministic: the noise is hashed, it draws no random numbers.

export const RELIEF = {
  /** Grid spacing, meters, and how far past the land it reaches. */
  cell: 10,
  margin: 300,
  /** The coastal plain: from `shore` at the water to `inland` meters, rising over about `reach` meters. */
  plain: { shore: 1.5, inland: 12, reach: 400 },
  /** The sea floor: falls from the shore to `depth` (below the water, so the shore has no seam). */
  sea: { depth: -10, slope: 0.036 },
  /** The coastal belt stays low: relief fades in over this many meters from the shore. */
  belt: 350,
  /** Relief features fall off as (1 − t)^power; they are combined with a smooth maximum this soft. */
  power: 1.6,
  blend: 12,
  /** A plateau blends into its surroundings over this many meters. */
  plateauBlend: 150,
  /** Noise on the slopes: amplitude (m) per scale (m); none below 15 m, full from 55 m up. */
  noise: [
    [6, 400],
    [2.5, 160],
    [0.8, 60],
  ] as [number, number][],
  /** Downtown, the neon district and the harbor keep this share of the slopes, around `base` meters, easing out over `fade` m. */
  flat: { keep: 0.15, base: 3, fade: 200 },
  /** Lakes are this deep under their level. */
  lakeDepth: 4,
  /**
   * Profiles: sampled every `step` m and smoothed over `window` m, along a shared street surface: the
   * ground blurred `blur` grid cells around (three box passes), over land only, so streets that cross
   * meet at the same height and keep an even grade between corners.
   */
  step: 5,
  window: 60,
  blur: 4,
  /**
   * A junction is level as far as the widest road meeting there reaches, plus this margin, meters
   * (CityEngine's flat nodes). Wider makes the corners' sidewalks level too, but leaves less of each
   * block for the grade, and the streets bumpier.
   */
  levelMargin: 1,
  /** Passes of averaging that round off the bends of a profile (each spreads a bend over about 5 m more). */
  rounding: 8,
  /**
   * Districts on hills are settled (`settleTowns`): their ground is never steeper than `town` (rise
   * over run), however steep the hill, easing back to it over `townFade` m outside them.
   */
  town: 0.09,
  townFade: 200,
  /**
   * Carving: flat across the road plus `shoulder` grid cells (1.5: every corner of every cell the road
   * touches, so the mesh is flat under it), then a 1:`embankment` slope, at most `reach` m wide.
   */
  shoulder: 1.5,
  /**
   * How far below its road (and the road's sidewalks) the carved ground lies: the road and its
   * sidewalks sit on a bed, and their edges reach down past it (`ROADS.skirt`), so where two roads
   * meet at slightly different heights the ground does not show through, nor leave a gap.
   */
  sink: 0.25,
  /** The ground is never above a road within this many meters past its edges (where the mesh could pull it up through the asphalt). */
  footprint: 4,
  embankment: 2,
  reach: 60,
  /** Passes of averaging over the embankments, to soften the creases between them. */
  soften: 4,
  /** A beach lies `edge` m over the sea at the water and rises gently inland; behind it the ground climbs no steeper than `bank` (`settleBeaches`). */
  beach: { edge: 0.5, slope: 0.07, bank: 0.5 },
  /** Past the coast the ground is down on the sea floor within `reach` m, starting `road` m from any road's edge (`clearSea`). */
  bluff: { reach: 18, road: 6 },
};

/** Grade limits by kind of road (rise over run). */
export const GRADE = { expressway: 0.05, main: 0.08, mountain: 0.1, local: 0.12, rail: 0.025 };

const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Smooth maximum (polynomial): never above max(a, b) + k/4, so a plain stays where it is. */
const smax = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + (h * h * k) / 4;
};

/** The height of the sea floor `d` m from the coast. */
const seaFloor = (d: number) => Math.max(RELIEF.sea.depth, -1 - d * RELIEF.sea.slope);

/** Hashed value noise in −1…1, smooth between integer lattice points. */
export function noise(x: number, z: number): number {
  const i = Math.floor(x);
  const j = Math.floor(z);
  const hash = (a: number, b: number) => {
    let h = Math.imul(a, 374761393) + Math.imul(b, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 2147483647.5 - 1;
  };
  const fx = x - i;
  const fz = z - j;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const top = hash(i, j) + (hash(i + 1, j) - hash(i, j)) * sx;
  const bottom = hash(i, j + 1) + (hash(i + 1, j + 1) - hash(i, j + 1)) * sx;
  return top + (bottom - top) * sz;
}

/** Distance from `p` to a polyline, and the parameter along it (point index + fraction). */
function toLine(p: P, pts: P[], closed = false): { d: number; at: number } {
  let best = { d: Infinity, at: 0 };
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const c = closestOnSegment(p, pts[i], pts[(i + 1) % pts.length]);
    if (c.d < best.d) best = { d: c.d, at: i + c.t };
  }
  return best;
}

const bbox = (pts: P[], pad: number) => {
  let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, z] of pts) [x0, z0, x1, z1] = [Math.min(x0, x), Math.min(z0, z), Math.max(x1, x), Math.max(z1, z)];
  return { x0: x0 - pad, z0: z0 - pad, x1: x1 + pad, z1: z1 + pad };
};

/** A grid covering the land with a margin, every height 0. */
function emptyGrid(sk: Skeleton): Terrain {
  const land = sk.sea.length > 1 ? sk.sea.slice(1).flat() : sk.roads.flatMap((r) => r.pts);
  const b = bbox(land, RELIEF.margin);
  const cell = RELIEF.cell;
  const x0 = Math.floor(b.x0 / cell) * cell;
  const z0 = Math.floor(b.z0 / cell) * cell;
  const cols = Math.ceil((b.x1 - x0) / cell) + 1;
  const rows = Math.ceil((b.z1 - z0) / cell) + 1;
  return new Terrain(x0, z0, cell, cols, rows, new Float32Array(cols * rows));
}

/** Visits every grid point inside a box: (index, point). */
function each(t: Terrain, box: { x0: number; z0: number; x1: number; z1: number }, fn: (i: number, p: P) => void) {
  const c0 = Math.max(0, Math.floor((box.x0 - t.x0) / t.cell));
  const c1 = Math.min(t.cols - 1, Math.ceil((box.x1 - t.x0) / t.cell));
  const r0 = Math.max(0, Math.floor((box.z0 - t.z0) / t.cell));
  const r1 = Math.min(t.rows - 1, Math.ceil((box.z1 - t.z0) / t.cell));
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) fn(r * t.cols + c, [t.x0 + c * t.cell, t.z0 + r * t.cell]);
}

/**
 * The natural ground, before any road: the coastal plain and the sea floor, the relief features
 * (smooth maximum), noise on the slopes, the coastal belt held low, the flat districts eased down
 * and the lakes dug out. Null for a skeleton without relief (the city stays flat).
 */
export function naturalTerrain(sk: Skeleton, water: Water): Terrain | null {
  const { ridges, peaks, plateaus } = sk.relief;
  if (!ridges.length && !peaks.length && !plateaus.length) return null;
  const t = emptyGrid(sk);
  const coast = new Float32Array(t.h.length);
  const all = { x0: -Infinity, z0: -Infinity, x1: Infinity, z1: Infinity };
  // the plain and the sea floor, by distance to the coast
  each(t, all, (i, p) => {
    const land = water.onLand(p);
    const d = water.coastDistance(p, RELIEF.plain.reach * 2);
    coast[i] = land ? d : -d;
    t.h[i] = land
      ? RELIEF.plain.shore + (RELIEF.plain.inland - RELIEF.plain.shore) * (1 - Math.exp(-d / RELIEF.plain.reach))
      : seaFloor(d);
  });
  // the relief features, each over its own box
  const relief = new Float32Array(t.h.length).fill(-Infinity);
  const add = (i: number, v: number) => (relief[i] = relief[i] === -Infinity ? v : smax(relief[i], v, RELIEF.blend));
  for (const r of ridges)
    each(t, bbox(r.pts, r.width), (i, p) => {
      const { d, at } = toLine(p, r.pts, false);
      if (d >= r.width) return;
      const k = Math.min(Math.floor(at), r.alt.length - 2);
      const alt = r.alt[k] + (r.alt[k + 1] - r.alt[k]) * (at - k);
      add(i, alt * (1 - d / r.width) ** RELIEF.power);
    });
  for (const pk of peaks)
    each(t, bbox([pk.p], pk.radius), (i, p) => {
      const d = dist(p, pk.p);
      if (d < pk.radius) add(i, pk.height * (1 - d / pk.radius) ** RELIEF.power);
    });
  for (const pl of plateaus)
    each(t, bbox(pl.ring, RELIEF.plateauBlend), (i, p) => {
      if (inPolygon(p, pl.ring)) return add(i, pl.height);
      const { d } = toLine(p, pl.ring, true);
      if (d < RELIEF.plateauBlend) add(i, pl.height * (1 - d / RELIEF.plateauBlend) ** RELIEF.power);
    });
  // combined with the plain inside the coastal belt, plus noise on the slopes
  const floors = plateaus.map((pl) => pl.ring);
  each(t, all, (i, p) => {
    if (coast[i] <= 0 || relief[i] === -Infinity) return;
    const base = t.h[i];
    let h = base + Math.max(0, relief[i] - base) * smoothstep(0, RELIEF.belt, coast[i]);
    const n = RELIEF.noise.reduce((s, [amp, scale]) => s + amp * noise(p[0] / scale, p[1] / scale), 0);
    const calm = floors.some((f) => inPolygon(p, f)) ? 0.2 : 1;
    h += n * smoothstep(15, 55, h) * calm;
    t.h[i] = Math.max(base, h);
  });
  // downtown, the neon district and the harbor: nearly flat
  const { keep, base, fade } = RELIEF.flat;
  for (const d of sk.districts.filter((d) => d.kind === 'downtown' || d.kind === 'neon' || d.kind === 'harbor'))
    each(t, bbox(d.ring, fade), (i, p) => {
      if (coast[i] <= 0) return;
      const w = inPolygon(p, d.ring) ? 1 : 1 - Math.min(1, toLine(p, d.ring, true).d / fade);
      const h = t.h[i];
      if (h > base) t.h[i] = h + (base + (h - base) * keep - h) * smoothstep(0, 1, w);
    });
  // lakes: a bed under their level
  sk.lakes.forEach((ring, k) =>
    each(t, bbox(ring, 0), (i, p) => {
      if (inPolygon(p, ring)) t.h[i] = Math.min(t.h[i], (sk.lakeLevels[k] ?? 0) - RELIEF.lakeDepth);
    }),
  );
  return t;
}

/** Points every ~`step` m along a polyline, keeping its own points; `own[k]` is the dense index of point k. */
function densify(pts: P[], step: number): { pts: P[]; own: number[] } {
  const out: P[] = [pts[0]];
  const own = [0];
  for (let i = 1; i < pts.length; i++) {
    const n = Math.max(1, Math.ceil(dist(pts[i - 1], pts[i]) / step));
    for (let k = 1; k <= n; k++) out.push(lerp(pts[i - 1], pts[i], k / n));
    own.push(out.length - 1);
  }
  return { pts: out, own };
}

/** A line to carve the ground for: dense points, a height at each, and half its width. */
export interface Carve {
  pts: P[];
  y: number[];
  half: number;
  /** How far past its edges the ground is never above it, if not `RELIEF.footprint`, meters. */
  footprint?: number;
}

/**
 * Carves the ground along lines: flat at the line's height across its width plus 1.5 grid cells,
 * then a 1:2 embankment or cutting back to the ground as it was. Each grid point follows the
 * nearest line, `RELIEF.sink` below it, and never lies above a road within `RELIEF.footprint` m of
 * its edges: roads are drawn from their own profiles and the ground stays just under them (where two
 * roads meet, the junction is level, so they agree).
 */
export function carve(t: Terrain, lines: Carve[]) {
  const best = new Float32Array(t.h.length).fill(Infinity);
  const target = new Float32Array(t.h.length);
  // under a road's own footprint (and `RELIEF.footprint` m past it) the ground is never above that road
  const under = new Float32Array(t.h.length).fill(Infinity);
  const shoulder = t.cell * RELIEF.shoulder;
  for (const line of lines) {
    const pad = line.half + shoulder + RELIEF.reach;
    for (let s = 0; s + 1 < line.pts.length; s++) {
      const a = line.pts[s];
      const b = line.pts[s + 1];
      each(t, bbox([a, b], pad), (i, p) => {
        const c = closestOnSegment(p, a, b);
        const score = c.d - line.half;
        const y = line.y[s] + (line.y[s + 1] - line.y[s]) * c.t;
        if (score <= (line.footprint ?? RELIEF.footprint)) under[i] = Math.min(under[i], y);
        if (score < best[i]) {
          best[i] = score;
          target[i] = y;
        }
      });
    }
  }
  const flat = new Uint8Array(t.h.length);
  for (let i = 0; i < t.h.length; i++) {
    if (best[i] === Infinity) continue;
    if (best[i] <= shoulder) {
      t.h[i] = Math.min(target[i], under[i]) - RELIEF.sink;
      flat[i] = 1;
      continue;
    }
    const natural = t.h[i];
    const extra = best[i] - shoulder;
    const reach = Math.min(Math.abs(natural - target[i]) * RELIEF.embankment + 4, RELIEF.reach);
    t.h[i] = natural + (target[i] - natural) * (1 - smoothstep(0, reach, extra));
  }
  // soften the creases where two roads' embankments meet (mid-block on a slope): a few passes of
  // averaging over the embankments only, never under a road
  for (let pass = 0; pass < RELIEF.soften; pass++) {
    const h = t.h.slice();
    for (let r = 1; r < t.rows - 1; r++)
      for (let c = 1; c < t.cols - 1; c++) {
        const i = r * t.cols + c;
        if (flat[i] || best[i] === Infinity) continue;
        t.h[i] = (h[i] * 4 + h[i - 1] + h[i + 1] + h[i - t.cols] + h[i + t.cols]) / 8;
      }
  }
}

/**
 * Brings the beaches down to the sea: a coast that is a cliff left its sand hanging on it. The ground behind
 * them comes down too, to a bank up to where it was. It only ever lowers the ground.
 */
export function settleBeaches(t: Terrain, beaches: P[][], coastDistance: (p: P, max: number) => number) {
  const { edge, slope, bank } = RELIEF.beach;
  const most = t.h.reduce((a, b) => Math.max(a, b), 0);
  for (const ring of beaches) {
    // (the back of the sand: how high it gets)
    const back = edge + slope * Math.max(...ring.map((p) => coastDistance(p, 100)));
    each(t, bbox(ring, (most - back) / bank), (i, p) => {
      let far = Infinity;
      if (inPolygon(p, ring)) far = 0;
      else ring.forEach((a, k) => (far = Math.min(far, closestOnSegment(p, a, ring[(k + 1) % ring.length]).d)));
      const top = far === 0 ? edge + slope * coastDistance(p, 100) : back + bank * far;
      if (t.h[i] > top) t.h[i] = top;
    });
  }
}

/**
 * Takes the ground back to the sea floor past the coast. Settling the towns and carving the roads push it out
 * over the sea, where it hid the water (up to 80 m off the coves). It falls over `RELIEF.bluff.reach` m, and
 * stays as it was under the roads at the water's edge.
 */
export function clearSea(t: Terrain, water: Pick<Water, 'onLand' | 'coastDistance'>, roads: { pts: P[]; half: number }[]) {
  const { reach, road } = RELIEF.bluff;
  // how far each point is from the nearest road's edge, as far as it matters
  const clear = new Float32Array(t.h.length).fill(Infinity);
  for (const { pts, half } of roads)
    for (let s = 0; s + 1 < pts.length; s++)
      each(t, bbox([pts[s], pts[s + 1]], half + road + reach), (i, p) => {
        clear[i] = Math.min(clear[i], closestOnSegment(p, pts[s], pts[s + 1]).d - half - road);
      });
  const slope: number[] = [];
  each(t, { x0: -Infinity, z0: -Infinity, x1: Infinity, z1: Infinity }, (i, p) => {
    const d = water.onLand(p) ? 0 : water.coastDistance(p, RELIEF.plain.reach * 2);
    const floor = seaFloor(d);
    if (d <= 0 || t.h[i] <= floor) return;
    const k = smoothstep(0, reach, Math.min(d, clear[i]));
    t.h[i] += (floor - t.h[i]) * k;
    if (k > 0) slope.push(i);
  });
  // the slope down softened, as the embankments are, so it has no spikes; the land and the roads stay
  for (let pass = 0; pass < RELIEF.soften; pass++) {
    const h = t.h.slice();
    for (const i of slope) {
      const c = i % t.cols;
      if (c === 0 || c === t.cols - 1 || i < t.cols || i >= t.h.length - t.cols) continue;
      // (never up: the water stays clear)
      t.h[i] = Math.min(h[i], (h[i] * 2 + h[i - 1] + h[i + 1] + h[i - t.cols] + h[i + t.cols]) / 6);
    }
  }
}

/** A river's banks: the ground along it, falling steadily from its higher end to its lower end. */
export function riverProfile(t: Terrain, pts: P[]): Carve & { half: number } {
  const d = densify(pts, RELIEF.step).pts;
  const y = d.map(([x, z]) => t.height(x, z));
  const down = y[0] >= y[y.length - 1];
  const order = down ? y.map((_, i) => i) : y.map((_, i) => y.length - 1 - i);
  for (let k = 1; k < order.length; k++) y[order[k]] = Math.min(y[order[k]], y[order[k - 1]]);
  return { pts: d, y, half: 0 };
}

/** A road for the profile solver: its points and grade limit. */
export interface ProfileRoad {
  pts: P[];
  grade: number;
  /** Half the road's width, meters: a junction is level as far as the widest road meeting there reaches (plus `RELIEF.levelMargin`). */
  half?: number;
  /** Halfway between cutting everything its grade does not allow and filling it, as a railway is laid; a road follows the ground more closely, cutting the crests. */
  balanced?: boolean;
}

/** The solved profile of a road: dense points, heights, the natural ground under each, and where the road's own points are among them. */
export interface Profile {
  pts: P[];
  y: number[];
  natural: number[];
  own: number[];
}

/**
 * A profile with only the points it needs: the road's own points, plus wherever the height bends
 * away from a straight grade by more than `tolerance` meters. Between them the road is a straight
 * grade, which is exactly how the game draws it (`roadY`).
 */
export function simplifyProfile(p: Profile, tolerance = 0.02): { pts: P[]; y: number[] } {
  const at = [0];
  for (let i = 1; i < p.pts.length; i++) at.push(at[i - 1] + dist(p.pts[i - 1], p.pts[i]));
  const keep = new Set(p.own);
  const split = (a: number, b: number) => {
    let worst = -1;
    let most = tolerance;
    for (let i = a + 1; i < b; i++) {
      const line = p.y[a] + ((p.y[b] - p.y[a]) * (at[i] - at[a])) / (at[b] - at[a] || 1);
      const off = Math.abs(p.y[i] - line);
      if (off > most) {
        most = off;
        worst = i;
      }
    }
    if (worst < 0) return;
    keep.add(worst);
    split(a, worst);
    split(worst, b);
  };
  for (let k = 1; k < p.own.length; k++) split(p.own[k - 1], p.own[k]);
  const idx = [...keep].sort((a, b) => a - b);
  return { pts: idx.map((i) => p.pts[i]), y: idx.map((i) => p.y[i]) };
}

const key = ([x, z]: P) => `${Math.round(x * 10)},${Math.round(z * 10)}`;

/**
 * The ground inside `mask` made no steeper than `g` (rise over run): the mean of its highest and
 * lowest such envelopes, each found by sweeping the box both ways (chamfer distances), and only
 * through the mask, so nothing outside it (a hill next door) reaches in. The mean of two functions
 * that never rise faster than `g` does not either, and it stays close to the ground.
 */
function gentle(
  h: Float32Array,
  cols: number,
  mask: Uint8Array,
  box: { c0: number; c1: number; r0: number; r1: number },
  cell: number,
  g: number,
): Float32Array {
  const step = [g * cell, g * cell, g * cell * Math.SQRT2, g * cell * Math.SQRT2];
  const envelope = (sign: 1 | -1) => {
    // sign 1: the highest gentle surface under the ground (min of h_j + g d); -1: the lowest over it
    const e = Float32Array.from(h);
    const relax = (i: number, j: number, d: number) => {
      if (!mask[j]) return;
      const v = e[j] + sign * d;
      if (sign * (v - e[i]) < 0) e[i] = v;
    };
    for (let sweep = 0; sweep < 3; sweep++) {
      for (let r = box.r0; r <= box.r1; r++)
        for (let c = box.c0; c <= box.c1; c++) {
          const i = r * cols + c;
          if (!mask[i]) continue;
          if (c > box.c0) relax(i, i - 1, step[0]);
          if (r > box.r0) relax(i, i - cols, step[1]);
          if (r > box.r0 && c > box.c0) relax(i, i - cols - 1, step[2]);
          if (r > box.r0 && c < box.c1) relax(i, i - cols + 1, step[3]);
        }
      for (let r = box.r1; r >= box.r0; r--)
        for (let c = box.c1; c >= box.c0; c--) {
          const i = r * cols + c;
          if (!mask[i]) continue;
          if (c < box.c1) relax(i, i + 1, step[0]);
          if (r < box.r1) relax(i, i + cols, step[1]);
          if (r < box.r1 && c < box.c1) relax(i, i + cols + 1, step[2]);
          if (r < box.r1 && c > box.c0) relax(i, i + cols - 1, step[3]);
        }
    }
    return e;
  };
  const low = envelope(1);
  const high = envelope(-1);
  return low.map((v, i) => (v + high[i]) / 2);
}

/**
 * The street surface every road follows: the ground blurred over about `RELIEF.blur` grid cells
 * around (three passes of a box blur, ~45 m), with the sea floor raised to the shore first so
 * coastal roads are not pulled under the water. One surface for every road, so streets that cross
 * meet without a bump.
 */
function streetSurface(t: Terrain): Terrain {
  const { cols, rows } = t;
  let a = Float32Array.from(t.h, (v) => Math.max(v, RELIEF.plain.shore));
  const r = RELIEF.blur;
  const pass = (src: Float32Array, horizontal: boolean) => {
    const out = new Float32Array(src.length);
    const [n, m] = horizontal ? [rows, cols] : [cols, rows];
    for (let line = 0; line < n; line++) {
      const at = (k: number) => (horizontal ? line * cols + k : k * cols + line);
      for (let k = 0; k < m; k++) {
        let sum = 0;
        let count = 0;
        for (let j = Math.max(0, k - r); j <= Math.min(m - 1, k + r); j++, count++) sum += src[at(j)];
        out[at(k)] = sum / count;
      }
    }
    return out;
  };
  for (let i = 0; i < 3; i++) a = pass(pass(a, true), false);
  return new Terrain(t.x0, t.z0, t.cell, cols, rows, a);
}

/** Chamfer sweeps over the whole grid: each cell takes `relax(i, j, d)` from its 8 neighbours, both ways, `n` times. */
function sweep(cols: number, rows: number, cell: number, n: number, relax: (i: number, j: number, d: number) => void) {
  const [a, b] = [cell, cell * Math.SQRT2];
  for (let k = 0; k < n; k++) {
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (c > 0) relax(i, i - 1, a);
        if (r > 0) relax(i, i - cols, a);
        if (r > 0 && c > 0) relax(i, i - cols - 1, b);
        if (r > 0 && c < cols - 1) relax(i, i - cols + 1, b);
      }
    for (let r = rows - 1; r >= 0; r--)
      for (let c = cols - 1; c >= 0; c--) {
        const i = r * cols + c;
        if (c < cols - 1) relax(i, i + 1, a);
        if (r < rows - 1) relax(i, i + cols, a);
        if (r < rows - 1 && c < cols - 1) relax(i, i + cols + 1, b);
        if (r < rows - 1 && c > 0) relax(i, i + cols - 1, b);
      }
  }
}

/**
 * Settles the districts on hills (`hills`) into one town with the flat districts (`flats`, already
 * flattened): the hills' ground becomes the blurred ground made no steeper than `RELIEF.town`
 * (worked out over all the hill districts together, never through a flat one), and rising from a
 * flat district at no more than that, so a hill district starts level with the flat center next to
 * it. Outside the districts it eases back to the ground as it was over `RELIEF.townFade` m, so every
 * street in a district, the ones at its edge too, lies on gentle ground. The streets keep an even
 * grade and the blocks lie level with them.
 */
export function settleTowns(t: Terrain, hills: P[][], flats: P[][]) {
  const { cols, rows, cell } = t;
  const blurred = streetSurface(t).h;
  const core = new Uint8Array(t.h.length);
  const flat = new Uint8Array(t.h.length);
  for (const ring of hills) each(t, bbox(ring, 0), (i, p) => inPolygon(p, ring) && (core[i] = 1));
  for (const ring of flats) each(t, bbox(ring, 0), (i, p) => inPolygon(p, ring) && !core[i] && (flat[i] = 1));
  if (!core.some((v) => v)) return;
  // the settled area: the hill districts and a margin around them (never into a flat district)
  const out = Float32Array.from(core, (c) => (c ? 0 : Infinity));
  sweep(cols, rows, cell, 2, (i, j, d) => {
    if (out[j] + d < out[i]) out[i] = out[j] + d;
  });
  const hill = Uint8Array.from(out, (d, i) => (d < RELIEF.townFade && !flat[i] ? 1 : 0));
  // gentle over it
  const calm = gentle(blurred, cols, hill, { c0: 0, c1: cols - 1, r0: 0, r1: rows - 1 }, cell, RELIEF.town);
  // within the cone that rises (and falls) at `town` from the flat districts' own ground
  const up = Float32Array.from(t.h, (h, i) => (flat[i] ? h : Infinity));
  const down = Float32Array.from(t.h, (h, i) => (flat[i] ? h : -Infinity));
  const g = RELIEF.town;
  sweep(cols, rows, cell, 2, (i, j, d) => {
    if (flat[i]) return;
    if (up[j] + g * d < up[i]) up[i] = up[j] + g * d;
    if (down[j] - g * d > down[i]) down[i] = down[j] - g * d;
  });
  for (let i = 0; i < t.h.length; i++) {
    if (!hill[i]) continue;
    const settled = Math.max(down[i], Math.min(up[i], calm[i]));
    t.h[i] += (settled - t.h[i]) * (1 - smoothstep(0, RELIEF.townFade, out[i]));
  }
}

/**
 * Height profiles for roads on the ground, along the street surface (`streetSurface`): every end and
 * every point two roads share (a junction) is pinned to it, and a junction is level as far as the
 * widest road there reaches (as CityEngine's nodes are: the segments between take the grade); pins
 * too steep for the roads between them are eased toward each other. The bends are rounded off. Between pins, each road follows the surface smoothed over
 * ~60 m, clamped to its grade limit. `natural` in the result is the ground as it was.
 */
export function profiles(ground: Terrain, roads: ProfileRoad[]): Profile[] {
  const t = streetSurface(ground);
  const dense = roads.map((r) => densify(r.pts, RELIEF.step));
  // pins: ends, and points shared by two roads
  const uses = new Map<string, number>();
  // how many ways leave each point (an end counts once, a point a road passes through twice), and the
  // widest road there: a junction (three ways or more) is level as far as that road reaches
  const ways = new Map<string, number>();
  const reach = new Map<string, number>();
  for (const r of roads)
    r.pts.forEach((p, k) => {
      const kp = key(p);
      uses.set(kp, (uses.get(kp) ?? 0) + 1);
      ways.set(kp, (ways.get(kp) ?? 0) + (k === 0 || k === r.pts.length - 1 ? 1 : 2));
      reach.set(kp, Math.max(reach.get(kp) ?? 0, (r.half ?? 0) + RELIEF.levelMargin));
    });
  const levelOf = (kp: string) => ((ways.get(kp) ?? 0) >= 3 ? (reach.get(kp) ?? 0) : 0);
  const pinY = new Map<string, number>();
  const pinsOf = roads.map((r, ri) =>
    r.pts.flatMap((p, k) => {
      if (k !== 0 && k !== r.pts.length - 1 && (uses.get(key(p)) ?? 0) < 2) return [];
      if (!pinY.has(key(p))) pinY.set(key(p), t.height(p[0], p[1]));
      return [{ at: dense[ri].own[k], key: key(p), level: levelOf(key(p)) }];
    }),
  );
  // ease pins that are too steep for the road between them (a few sweeps over every pair)
  for (let sweep = 0; sweep < 400; sweep++) {
    let moved = 0;
    roads.forEach((r, ri) => {
      const pins = pinsOf[ri];
      for (let k = 1; k < pins.length; k++) {
        const a = pins[k - 1];
        const b = pins[k];
        // the run between them, less the level stretch of each junction
        const run = Math.max(1, pathLength(dense[ri].pts, a.at, b.at) - a.level - b.level);
        const ya = pinY.get(a.key)!;
        const yb = pinY.get(b.key)!;
        const excess = Math.abs(yb - ya) - r.grade * run * 0.95;
        if (excess <= 0.01) continue;
        const s = Math.sign(yb - ya) * excess * 0.5;
        pinY.set(a.key, ya + s);
        pinY.set(b.key, yb - s);
        moved++;
      }
    });
    if (!moved) break;
  }
  return roads.map((r, ri) => {
    const pts = dense[ri].pts;
    const natural = pts.map(([x, z]) => ground.height(x, z));
    const surface = pts.map(([x, z]) => t.height(x, z));
    // smoothed ground
    const half = Math.round(RELIEF.window / RELIEF.step / 2);
    const y = surface.map((_, i) => {
      let s = 0;
      let n = 0;
      for (let k = Math.max(0, i - half); k <= Math.min(pts.length - 1, i + half); k++, n++) s += surface[k];
      return s / n;
    });
    if (r.balanced) {
      const [cut, fill] = [y.slice(), y.slice()];
      const g = (i: number, j: number) => r.grade * 0.98 * dist(pts[i], pts[j]);
      for (let i = 1; i < pts.length; i++) [cut[i], fill[i]] = [Math.min(cut[i], cut[i - 1] + g(i, i - 1)), Math.max(fill[i], fill[i - 1] - g(i, i - 1))];
      for (let i = pts.length - 2; i >= 0; i--) [cut[i], fill[i]] = [Math.min(cut[i], cut[i + 1] + g(i, i + 1)), Math.max(fill[i], fill[i + 1] - g(i, i + 1))];
      for (let i = 0; i < pts.length; i++) y[i] = (cut[i] + fill[i]) / 2;
    }
    // pinned: each junction's height, level as far as the widest road there reaches
    const fixed = new Map<number, number>();
    for (const pin of pinsOf[ri]) {
      const v = pinY.get(pin.key)!;
      fixed.set(pin.at, v);
      for (const dir of [-1, 1])
        for (let i = pin.at + dir, run = 0; i >= 0 && i < pts.length; i += dir) {
          run += dist(pts[i], pts[i - dir]);
          if (run > pin.level) break;
          if (!fixed.has(i)) fixed.set(i, v);
        }
    }
    for (const [at, v] of fixed) y[at] = v;
    // clamp the grade, forward and backward, until it holds
    const clampAll = () => {
      for (let pass = 0; pass < 50; pass++) {
        let changed = false;
        const clamp = (i: number, j: number) => {
          if (fixed.has(i)) return;
          const g = r.grade * dist(pts[i], pts[j]);
          const v = Math.max(y[j] - g, Math.min(y[j] + g, y[i]));
          if (Math.abs(v - y[i]) > 1e-4) {
            y[i] = v;
            changed = true;
          }
        };
        for (let i = 1; i < pts.length; i++) clamp(i, i - 1);
        for (let i = pts.length - 2; i >= 0; i--) clamp(i, i + 1);
        if (!changed) break;
      }
    };
    clampAll();
    // round off the bends (where a level junction meets the grade, where the clamp held): a few
    // passes of averaging over the free points, then the grade clamped again
    for (let pass = 0; pass < RELIEF.rounding; pass++) {
      const prev = y.slice();
      for (let i = 1; i + 1 < pts.length; i++) if (!fixed.has(i)) y[i] = (prev[i - 1] + 2 * prev[i] + prev[i + 1]) / 4;
    }
    clampAll();
    return { pts, y, natural, own: dense[ri].own };
  });
}

/** Length along a dense polyline between two of its indices. */
function pathLength(pts: P[], a: number, b: number): number {
  let s = 0;
  for (let i = a + 1; i <= b; i++) s += dist(pts[i - 1], pts[i]);
  return s;
}

/** The steepest grade along a profile, over runs of at least `run` meters (so one short step does not count). */
export function steepest(p: Profile, run = 20): number {
  const at = [0];
  for (let i = 1; i < p.pts.length; i++) at.push(at[i - 1] + dist(p.pts[i - 1], p.pts[i]));
  let worst = 0;
  for (let i = 0, j = 0; i < p.pts.length; i++) {
    while (j < p.pts.length - 1 && at[j] - at[i] < run) j++;
    const len = at[j] - at[i];
    if (len >= run * 0.99) worst = Math.max(worst, Math.abs(p.y[j] - p.y[i]) / len);
  }
  return worst;
}
