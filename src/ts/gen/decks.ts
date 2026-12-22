import { dist, lerp, type P } from './geom';
import type { Profile } from './relief';

// Roads over roads and bridges that arch (docs/design.md §4.6, step 2). An elevated road leaves the
// street network: a street at grade takes its place along the same line (`underLine`), and the
// deck itself is a road of its own, joined to the network only at its two ends, rising from them on
// ramps (`deckProfile`). A bridge over the sea arches to its clearance (`archProfile`), and a
// cable-stayed one gets its towers (`towersOn`).

export const DECK = {
  /** Deck height over the ground, meters, when the skeleton gives none. */
  height: 9,
  /** Grade of the ramps (and of an arched bridge's rise). */
  grade: 0.05,
  /** At each end the deck stays at grade this long, while the street under it turns aside. */
  fork: 60,
  /** Space between the deck's edge and the street beside its ramp, meters. */
  gap: 1.5,
  /** The street tucks under the deck once the deck is this high over it, over `tuck` meters. */
  tuckAt: 6.5,
  tuck: 90,
  /** Points every this many meters along a deck or an arch. */
  step: 5,
  /** Rounding passes over a profile, so its grade changes ease in. */
  rounding: 12,
  /** A cable-stayed bridge's towers stand this high over its deck, on stretches at least `cableSpan` long. */
  tower: 70,
  cableSpan: 400,
};

/** Distance along a polyline at each of its points. */
function along(pts: P[]): number[] {
  const at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + dist(pts[i - 1], pts[i]));
  return at;
}

/** Points every ~`step` m along a polyline, keeping its own points (`own`: their dense indices). */
export function densePoints(pts: P[], step: number): { pts: P[]; own: number[] } {
  const out: P[] = [pts[0]];
  const own = [0];
  for (let i = 1; i < pts.length; i++) {
    const n = Math.max(1, Math.ceil(dist(pts[i - 1], pts[i]) / step));
    for (let k = 1; k <= n; k++) out.push(lerp(pts[i - 1], pts[i], k / n));
    own.push(out.length - 1);
  }
  return { pts: out, own };
}

const smoothstep = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/**
 * The street under an elevated road: the same line, except beside the ramps, where the deck is too
 * low to pass under. From each end it turns aside over `DECK.fork` meters (to `side`, +1 the
 * right of the line's direction, −1 its left) to run past the ramp's edge, and tucks back under the
 * deck once the deck stands `DECK.tuckAt` meters above it. `deckWidth` and `width` are the deck's
 * and the street's.
 */
export function underLine(pts: P[], deckWidth: number, width: number, side: 1 | -1): P[] {
  const d = densePoints(pts, DECK.step).pts;
  const at = along(d);
  const total = at[at.length - 1];
  const aside = deckWidth / 2 + DECK.gap + width / 2;
  // where the street is back under the deck: the ramp has risen `tuckAt` past the fork
  const under = DECK.fork + DECK.tuckAt / DECK.grade;
  // too short a deck to tuck under at all: the street stays beside it
  const full = total < 2 * (under + DECK.tuck) ? Infinity : under;
  const offset = (s: number) => {
    const e = Math.min(s, total - s);
    const out = smoothstep(e / DECK.fork);
    const back = full === Infinity ? 0 : smoothstep((e - full) / DECK.tuck);
    return side * aside * out * (1 - back);
  };
  return d.map((p, i) => {
    const a = d[Math.max(0, i - 1)];
    const b = d[Math.min(d.length - 1, i + 1)];
    const l = dist(a, b) || 1;
    // right of the direction of travel is (−dz, dx) with x east and z south
    const nx = -(b[1] - a[1]) / l;
    const nz = (b[0] - a[0]) / l;
    const o = offset(at[i]);
    return [p[0] + nx * o, p[1] + nz * o];
  });
}

/** Clamps a profile's grade to `grade`, forward and back, keeping its two ends. */
function clampGrade(y: number[], at: number[], grade: number) {
  for (let i = 1; i < y.length; i++) y[i] = Math.min(y[i], y[i - 1] + grade * (at[i] - at[i - 1]));
  for (let i = y.length - 2; i >= 0; i--) y[i] = Math.min(y[i], y[i + 1] + grade * (at[i + 1] - at[i]));
}

/** Rounds a profile's bends off (its ends stay), then holds the grade again. */
function round(y: number[], at: number[], grade: number, passes: number, keep: (i: number) => boolean = () => false) {
  for (let pass = 0; pass < passes; pass++) {
    const prev = y.slice();
    for (let i = 1; i + 1 < y.length; i++) if (!keep(i)) y[i] = (prev[i - 1] + 2 * prev[i] + prev[i + 1]) / 4;
  }
  clampGrade(y, at, grade);
}

/**
 * An elevated road's profile: at grade for `DECK.fork` meters at each end (at the heights `yA` and
 * `yB` of the junctions there), then up ramps at `DECK.grade` to `deck` meters over the ground
 * (`ground`, already smooth under a town by the bay), and down again. Never below the ground. An end
 * that is `high` (on another deck, or a bridge's high end) has no ramp: the deck meets it at its
 * height, easing to and from its own `deck` height at `DECK.grade`.
 */
export function deckProfile(pts: P[], ground: (p: P) => number, yA: number, yB: number, deck = DECK.height, high: { a?: boolean; b?: boolean } = {}): Profile {
  const { pts: d, own } = densePoints(pts, DECK.step);
  const at = along(d);
  const total = at[at.length - 1];
  const natural = d.map(ground);
  const ease = (y: number, end: number, run: number) => end + Math.max(-DECK.grade * run, Math.min(DECK.grade * run, y - end));
  const y = d.map((p, i) => {
    const s = at[i];
    let top = natural[i] + deck;
    if (high.a) top = ease(top, yA, s);
    if (high.b) top = ease(top, yB, total - s);
    const up = high.a ? Infinity : yA + DECK.grade * Math.max(0, s - DECK.fork);
    const down = high.b ? Infinity : yB + DECK.grade * Math.max(0, total - s - DECK.fork);
    return Math.min(top, up, down);
  });
  y[0] = yA;
  y[y.length - 1] = yB;
  round(y, at, DECK.grade, DECK.rounding, (i) => i === 0 || i === y.length - 1);
  // the ends meet their junctions exactly (the grade clamp can pull a high end down by centimeters)
  y[0] = yA;
  y[y.length - 1] = yB;
  // the at-grade forks follow their ends exactly
  for (let i = 0; i < y.length; i++) {
    if (!high.a && at[i] <= DECK.fork * 0.5) y[i] = yA;
    if (!high.b && total - at[i] <= DECK.fork * 0.5) y[i] = yB;
  }
  return { pts: d, y, natural, own };
}

/**
 * A bridge over the sea, arching from its ends (at `yA` and `yB`) up to `top` at `DECK.grade`,
 * with the crest and the feet rounded.
 */
export function archProfile(pts: P[], yA: number, yB: number, top: number): Profile {
  const { pts: d, own } = densePoints(pts, DECK.step);
  const at = along(d);
  const total = at[at.length - 1];
  const y = at.map((s) => Math.min(top, yA + DECK.grade * s, yB + DECK.grade * (total - s)));
  round(y, at, DECK.grade, DECK.rounding * 2, (i) => i === 0 || i === y.length - 1);
  return { pts: d, y, natural: y.map(() => 0), own };
}

/**
 * Towers of a cable-stayed bridge: `count` along it (one in the middle, or two at a third and two
 * thirds), each `height` meters over the deck. Returns each tower's place, the bridge's direction
 * there and the top's height.
 */
export function towersOn(pts: P[], y: number[], count: number, height: number): { p: P; angle: number; top: number }[] {
  const at = along(pts);
  const total = at[at.length - 1];
  const where = count === 1 ? [0.5] : Array.from({ length: count }, (_, k) => 0.3 + (0.4 * k) / (count - 1));
  return where.map((f) => {
    const s = f * total;
    let i = 1;
    while (i < at.length - 1 && at[i] < s) i++;
    const t = (s - at[i - 1]) / (at[i] - at[i - 1] || 1);
    const p = lerp(pts[i - 1], pts[i], t);
    const deckY = y[i - 1] + (y[i] - y[i - 1]) * t;
    return { p, angle: Math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0]), top: deckY + height };
  });
}

/**
 * Where to cut a road that passes over itself (a spiral) into pieces that do not: the indices of the
 * points where a new piece starts, each piece ending where it would come back within `2 × width` m
 * of itself (farther than `3 × width` along it), so no two parts of a piece cover one point.
 */
export function selfOverlaps(pts: P[], width: number): number[] {
  const at = along(pts);
  const cuts: number[] = [];
  let start = 0;
  for (let k = 1; k < pts.length; k++)
    for (let j = start; j < k; j++)
      if (at[k] - at[j] > 3 * width && dist(pts[j], pts[k]) < 2 * width) {
        start = k - 1;
        cuts.push(start);
        break;
      }
  return cuts;
}
