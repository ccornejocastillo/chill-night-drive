import type { CityData } from '../types';

// The names of the main avenues on the big map (docs/design.md §5.7): written along each one, following its
// bends, on the straightest stretch that no other name covers. Pure geometry, tested on its own; bigmap.ts draws them.

/** The main roads with at least this many lanes are the avenues that get a name. */
const LANES = 4;

/** A line's points, [x0, y0, x1, y1, …]. */
type Line = number[];

/** A rectangle that names keep off: its middle and half its sizes. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where a letter goes: its middle and the angle it is turned. */
export interface Letter {
  x: number;
  y: number;
  angle: number;
}

/** The city's avenues, each with its longest run: its pieces are joined where one ends and another starts. */
export function avenues(city: Pick<CityData, 'roads' | 'streetNames'>): { name: string; line: Line }[] {
  const pieces = new Map<string, Line[]>();
  for (const [, f, name, lanes, , main] of city.roads) {
    if (!main || lanes < LANES || !city.streetNames[name]) continue;
    const list = pieces.get(city.streetNames[name]);
    if (list) list.push(f);
    else pieces.set(city.streetNames[name], [f]);
  }
  return [...pieces].map(([name, list]) => ({ name, line: longest(list) }));
}

/** The longest line that joining `pieces` end to end gives. */
function longest(pieces: Line[]): Line {
  const left = [...pieces];
  const lines: Line[] = [];
  while (left.length) {
    let line = left.pop()!;
    for (let i = 0; i < left.length; i++) {
      const joined = join(line, left[i]);
      if (!joined) continue;
      line = joined;
      left.splice(i, 1);
      i = -1;
    }
    lines.push(line);
  }
  return lines.reduce((a, b) => (length(b) > length(a) ? b : a));
}

/** Two lines as one, whichever ends of theirs meet (within a meter); null if none do. */
function join(a: Line, b: Line): Line | null {
  const meet = (p: Line, q: Line) => Math.hypot(p[p.length - 2] - q[0], p[p.length - 1] - q[1]) < 1;
  for (const p of [a, reversed(a)]) for (const q of [b, reversed(b)]) if (meet(p, q)) return [...p, ...q.slice(2)];
  return null;
}

function reversed(f: Line): Line {
  const out: Line = [];
  for (let i = f.length - 2; i >= 0; i -= 2) out.push(f[i], f[i + 1]);
  return out;
}

function length(f: Line): number {
  let sum = 0;
  for (let i = 0; i + 3 < f.length; i += 2) sum += Math.hypot(f[i + 2] - f[i], f[i + 3] - f[i + 1]);
  return sum;
}

/** The point `s` along a line (held at its ends). */
function along(f: Line, s: number): [number, number] {
  let left = Math.max(0, s);
  for (let i = 0; i + 3 < f.length; i += 2) {
    const d = Math.hypot(f[i + 2] - f[i], f[i + 3] - f[i + 1]);
    if (left <= d && d > 0) return [f[i] + ((f[i + 2] - f[i]) * left) / d, f[i + 1] + ((f[i + 3] - f[i + 1]) * left) / d];
    left -= d;
  }
  return [f[f.length - 2], f[f.length - 1]];
}

/**
 * Where each letter of a name goes on `line` (on the screen, y down), reading from left to right: `widths` are the
 * letters' widths and `size` their height. It takes the stretch that turns least, the nearer the line's middle the
 * better, clear of every box in `taken`. Null where none is clear, or the line is too short.
 */
export function letters(line: Line, widths: number[], size: number, taken: readonly Box[]): Letter[] | null {
  const total = widths.reduce((sum, w) => sum + w, 0);
  const run = length(line);
  let best: Letter[] | null = null;
  let cost = Infinity;
  for (let from = size; from + total <= run - size; from += size / 2) {
    const [a, b] = [along(line, from), along(line, from + total)];
    const flip = b[0] < a[0];
    let s = flip ? from + total : from;
    const way = flip ? -1 : 1;
    const placed = widths.map((w) => {
      const mid = s + (way * w) / 2;
      s += way * w;
      const [x, y] = along(line, mid);
      // turned as the line runs around it, not only right under it, so a corner turns the letters little by little
      const [p, q] = [along(line, mid - way * size), along(line, mid + way * size)];
      return { x, y, angle: Math.atan2(q[1] - p[1], q[0] - p[0]) };
    });
    if (placed.some((l) => taken.some((t) => Math.abs(l.x - t.x) < t.w + size / 2 && Math.abs(l.y - t.y) < t.h + size / 2))) continue;
    let turn = 0;
    for (let i = 1; i < placed.length; i++) {
      const d = placed[i].angle - placed[i - 1].angle;
      turn += Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
    }
    const c = turn + (0.6 * Math.abs(from + total / 2 - run / 2)) / run;
    if (c < cost) [best, cost] = [placed, c];
  }
  return best;
}
