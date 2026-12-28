import * as THREE from 'three';
import { SHOPHOUSES } from '../config';
import { seeded } from '../props/random';
import type { Flat } from '../types';
import { flatPolygons } from './geometry';
import { buildingSeed, type Tier } from './massing';

// The neon district's buildings (docs/design.md §5.2). The other kinds repeat one facade over their
// walls; these are seen from the sidewalk, so each one gets a facade of its own: fronts that fit its
// width on the walls that face a street, plain walls elsewhere, and one of a few styles over them.
// The pieces are drawn once on a shared texture (an atlas), so the district is still one material.

/** Pixels per meter of the atlas, and its size. */
const PX = 20;
const [ATLAS_W, ATLAS_H] = [1024, 2048];

/** A piece at street level: 6.4 m wide and 3.4 m high, 8 in a row from the bottom of the atlas up. */
const FRONT = { w: 128, h: 68, columns: 8, height: 3.4 };

/** What the upper floors look like: cells 25.6 m wide (8 windows) and 28 m high, over the fronts. */
const UPPER = { w: 512, h: 560, columns: 2, count: 6, window: 64, base: 5 * 68, height: 28 };

/** The pieces at street level, by their number in the atlas: from the first, how many. */
export const FRONTS = {
  shop: [0, 20],
  shutter: [20, 6],
  entrance: [26, 6],
  wall: [32, 4],
  back: [36, 4],
} as const satisfies Record<string, readonly [number, number]>;

export type FrontKind = keyof typeof FRONTS;

/** A flat piece of facade: its foot from a to b (left to right seen from outside), its heights, and its part of the atlas (0…1). */
export interface Panel {
  a: [x: number, z: number];
  b: [x: number, z: number];
  y0: number;
  y1: number;
  u: [number, number];
  v: [number, number];
  /** The front it shows, or null on the upper floors and the foot of the wall. */
  front: number | null;
}

/** A dark point of the atlas (its top edge is left bare), for roofs and the buried foot of the walls. */
const DARK: [number, number] = [0.5, 1 - 4 / ATLAS_H];

const frontUv = (i: number): Pick<Panel, 'u' | 'v'> => {
  const [col, row] = [i % FRONT.columns, Math.floor(i / FRONT.columns)];
  // half a pixel in, so the neighbours do not bleed
  return {
    u: [(col * FRONT.w + 0.5) / ATLAS_W, ((col + 1) * FRONT.w - 0.5) / ATLAS_W],
    v: [(row * FRONT.h + 0.5) / ATLAS_H, ((row + 1) * FRONT.h - 0.5) / ATLAS_H],
  };
};

/** The walls of a footprint, each from left to right seen from outside. */
function walls(flat: Flat): { a: [number, number]; b: [number, number]; width: number; out: [number, number] }[] {
  let [cx, cz] = [0, 0];
  for (let i = 0; i < flat.length; i += 2) {
    cx += (2 * flat[i]) / flat.length;
    cz += (2 * flat[i + 1]) / flat.length;
  }
  const list = [];
  for (let i = 0; i < flat.length; i += 2) {
    let a: [number, number] = [flat[i], flat[i + 1]];
    let b: [number, number] = [flat[(i + 2) % flat.length], flat[(i + 3) % flat.length]];
    const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (width < 0.5) continue;
    // seen from outside, left to right, the way out is (-dz, dx)
    const outward = -(b[1] - a[1]) * ((a[0] + b[0]) / 2 - cx) + (b[0] - a[0]) * ((a[1] + b[1]) / 2 - cz);
    if (outward < 0) [a, b] = [b, a];
    list.push({ a, b, width, out: [-(b[1] - a[1]) / width, (b[0] - a[0]) / width] as [number, number] });
  }
  return list;
}

/**
 * Lays out the facades of the shophouses, one building after another. It remembers what it put where,
 * so the same shop does not show twice on a stretch of street.
 */
export class ShophouseFacades {
  private readonly placed: { x: number; z: number; front: number }[] = [];

  /** `onStreet` tells whether a point just outside a wall is by a street; `ground` is the height of the land. */
  constructor(
    private readonly onStreet: (x: number, z: number) => boolean,
    private readonly ground: (x: number, z: number) => number,
  ) {}

  /** The panels of a building whose walls start at `low`; `parts` are its tiers, in meters over `foot`. */
  layout(parts: Tier[], low: number, foot: number): Panel[] {
    const flat = parts[0].flat;
    const random = seeded(buildingSeed(flat, 4));
    const style = Math.floor(random() * UPPER.count);
    const panels: Panel[] = [];
    parts.forEach((part, k) => {
      for (const { a, b, width, out } of walls(part.flat)) {
        const top = foot + part.to;
        let from = foot + part.from;
        if (k === 0) {
          const [mx, mz] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          const street = this.onStreet(mx + out[0], mz + out[1]);
          // the fronts stand on the sidewalk, not on the lowest ground under the building
          const level = Math.max(low, this.ground(mx, mz) + (street ? SHOPHOUSES.sidewalk : 0));
          if (level > low) panels.push({ a, b, y0: low, y1: level, u: [DARK[0], DARK[0]], v: [DARK[1], DARK[1]], front: null });
          from = Math.min(level + FRONT.height, top);
          const n = Math.max(1, Math.round(width / SHOPHOUSES.bay));
          this.fronts(street, n, random).forEach((kind, i) => {
            const at = (t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
            const [p, q] = [at(i / n), at((i + 1) / n)];
            const front = this.pick(kind, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2, random);
            panels.push({ a: p, b: q, y0: level, y1: from, ...frontUv(front), front });
          });
        }
        if (top - from < 0.1) continue;
        // whole windows, starting anywhere in the style's row
        const windows = Math.max(1, Math.min(8, Math.round(width / (UPPER.window / PX))));
        const first = Math.floor(random() * (9 - windows));
        const x = (style % UPPER.columns) * UPPER.w + first * UPPER.window;
        const y = UPPER.base + Math.floor(style / UPPER.columns) * UPPER.h;
        // floors go on over a setback; a wall taller than the style is squeezed into it
        const over = k === 0 ? 0 : Math.max(0, part.from - FRONT.height);
        const end = Math.min(UPPER.height, over + top - from);
        panels.push({
          a, b, y0: from, y1: top,
          u: [(x + 0.5) / ATLAS_W, (x + windows * UPPER.window - 0.5) / ATLAS_W],
          v: [(y + Math.min(over, UPPER.height - 1) * PX + 0.5) / ATLAS_H, (y + end * PX - 0.5) / ATLAS_H],
          front: null,
        });
      }
    });
    return panels;
  }

  /** What stands on the ground floor of a wall, bay by bay. */
  private fronts(street: boolean, n: number, random: () => number): FrontKind[] {
    if (!street) return Array.from({ length: n }, () => 'back');
    const { shops, homes } = SHOPHOUSES;
    const use = random();
    const bays = Array.from({ length: n }, (): FrontKind => {
      if (use < shops) return random() < SHOPHOUSES.open ? 'shop' : 'shutter';
      return random() < 0.5 ? 'wall' : 'shutter';
    });
    // the way up to the homes over the shops, at one end; a building without shops always has one
    const home = use >= shops && use < shops + homes;
    if (home || (n > 1 && random() < SHOPHOUSES.door)) bays[random() < 0.5 ? 0 : n - 1] = 'entrance';
    return bays;
  }

  /** One of the pieces of a kind, other than those already near (as far as there are enough of them). */
  private pick(kind: FrontKind, x: number, z: number, random: () => number): number {
    const [first, count] = FRONTS[kind];
    const near = new Map<number, number>();
    for (const p of this.placed) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < SHOPHOUSES.apart) near.set(p.front, Math.min(d, near.get(p.front) ?? Infinity));
    }
    let best: number = first;
    let far = -1;
    const start = Math.floor(random() * count);
    for (let i = 0; i < count; i++) {
      const front = first + ((start + i) % count);
      const d = near.get(front) ?? Infinity;
      if (d > far) [best, far] = [front, d];
      if (d === Infinity) break;
    }
    this.placed.push({ x, z, front: best });
    return best;
  }
}

/** An open shop's window: the middle of its front, the way it faces (its normal), and which front it is. */
export interface ShopWindow {
  x: number;
  z: number;
  out: [number, number];
  front: number;
}

/** The windows of the open shops among a building's panels. */
export function shopWindows(panels: Panel[]): ShopWindow[] {
  const [first, count] = FRONTS.shop;
  return panels.flatMap(({ a, b, front }) => {
    if (front === null || front < first || front >= first + count) return [];
    const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // from left to right seen from outside, so the way out is (-dz, dx), as in `walls`
    return [{ x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, out: [-(b[1] - a[1]) / width, (b[0] - a[0]) / width], front }];
  });
}

/** The walls and roofs of a building as triangles, with their place in the atlas. */
export function shophouseGeometry(panels: Panel[], parts: Tier[], foot: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  for (const { a, b, y0, y1, u, v } of panels) {
    pos.push(a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1], a[0], y0, a[1], b[0], y1, b[1], a[0], y1, a[1]);
    uv.push(u[0], v[0], u[1], v[0], u[1], v[1], u[0], v[0], u[1], v[1], u[0], v[1]);
  }
  for (const part of parts) {
    const roof = flatPolygons([part.flat], foot + part.to);
    pos.push(...roof);
    for (let i = 0; i < roof.length; i += 3) uv.push(...DARK);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}

type Random = () => number;
type Draw = CanvasRenderingContext2D;

/** Light inside, RGB: mostly warm white (cyan in the retro look), with a few colored ones. */
const LIGHTS = ['255,214,160', '255,214,160', '255,196,130', '225,235,255', '255,80,130', '150,110,255', '90,216,255'];

type Goods = 'things' | 'spines' | 'clothes' | 'counter' | 'posters';

/** Generic words over the shops, and what shows in their windows; the shops after these have no word. No brands (docs/design.md §10). */
const SHOPS: [string, Goods][] = [
  ['CAFE', 'counter'], ['BAKERY', 'things'], ['RECORDS', 'spines'], ['BOOKS', 'spines'],
  ['FLOWERS', 'things'], ['PIZZA', 'counter'], ['BARBER', 'counter'], ['LAUNDRY', 'clothes'],
  ['PHARMACY', 'spines'], ['GROCERY', 'things'], ['TAILOR', 'clothes'], ['NOODLES', 'counter'],
  ['TOYS', 'things'], ['PHOTO', 'posters'], ['SHOES', 'things'], ['BIKES', 'posters'],
];

/** Plaster, brick and tile, dark at night but not black: the street's glow shows their shape. */
const WALLS = ['#15121d', '#1c151a', '#121924', '#201820', '#171e24', '#1a1424'];

const pickOf = <T>(list: readonly T[], R: Random): T => list[Math.floor(R() * list.length)];

/** The facades' atlas: fronts at the bottom, upper floors over them; and the light in each shop's window, by front. */
export function shophouseTexture(R: Random = Math.random): { map: THREE.CanvasTexture; lights: THREE.Color[] } {
  const c = document.createElement('canvas');
  c.width = ATLAS_W;
  c.height = ATLAS_H;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D canvas not available');
  g.fillStyle = WALLS[0];
  g.fillRect(0, 0, ATLAS_W, ATLAS_H);
  /** Runs `draw` with the origin at the top left corner of a cell, clipped to it. */
  const cell = (x: number, bottom: number, w: number, h: number, draw: () => void) => {
    g.save();
    g.translate(x, ATLAS_H - bottom - h);
    g.beginPath();
    g.rect(0, 0, w, h);
    g.clip();
    g.fillStyle = pickOf(WALLS, R);
    g.fillRect(0, 0, w, h);
    draw();
    g.restore();
  };
  const pieces: Record<FrontKind, (g: Draw, i: number, R: Random) => THREE.Color | void> = { shop, shutter, entrance, wall: sideWall, back: backWall };
  const lights: THREE.Color[] = [];
  for (const [kind, [first, count]] of Object.entries(FRONTS) as [FrontKind, readonly [number, number]][])
    for (let i = 0; i < count; i++) {
      const n = first + i;
      cell((n % FRONT.columns) * FRONT.w, Math.floor(n / FRONT.columns) * FRONT.h, FRONT.w, FRONT.h, () => {
        const light = pieces[kind](g, i, R);
        if (light) lights[n] = light;
      });
    }
  for (let i = 0; i < UPPER.count; i++)
    cell((i % UPPER.columns) * UPPER.w, UPPER.base + Math.floor(i / UPPER.columns) * UPPER.h, UPPER.w, UPPER.h, () => upperFloors(g, i, R));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return { map: t, lights };
}

/** A glass pane lit from its ceiling. */
function glass(g: Draw, x: number, y: number, w: number, h: number, light: string, strength: number) {
  const inside = g.createLinearGradient(0, y, 0, y + h);
  inside.addColorStop(0, `rgba(${light},${strength})`);
  inside.addColorStop(0.35, `rgba(${light},${strength * 0.6})`);
  inside.addColorStop(1, `rgba(${light},${strength * 0.3})`);
  g.fillStyle = inside;
  g.fillRect(x, y, w, h);
}

const INK = '#07060c';
const SHADE = 'rgba(8,8,16,0.72)';

/** A shop: a sign or an awning, a window with what it sells dark against the light, and a door to one side. Returns its light. */
function shop(g: Draw, i: number, R: Random): THREE.Color {
  const light = pickOf(LIGHTS, R);
  const strength = 0.55 + R() * 0.35;
  const [top, bottom] = [20, 60];
  const doorLeft = R() < 0.5;
  const wide = 18 + R() * 5;
  const [dx, wx] = doorLeft ? [7, 7 + wide + 5] : [FRONT.w - 7 - wide, 7];
  const ww = FRONT.w - 14 - wide - 5;
  // some windows start lower, some have a wall under them
  const sill = bottom - pickOf([0, 6, 12], R);
  glass(g, wx, top, ww, sill - top, light, strength);
  const [word, sells] = SHOPS[i] ?? ['', pickOf(['things', 'spines', 'clothes', 'counter', 'posters'] as const, R)];
  goods(g, sells, wx, top, ww, sill, R);
  g.fillStyle = INK;
  const frames = pickOf([1, 2, 3, 4], R);
  for (let k = 1; k < frames; k++) g.fillRect(wx + (ww * k) / frames - 1, top, 2, sill - top);
  glass(g, dx, top + 2, wide, FRONT.h - top - 3, light, strength * 0.75);
  g.fillStyle = INK;
  g.fillRect(dx + (doorLeft ? wide - 5 : 3), 42, 2, 8);

  if (word) {
    // a lit box or painted letters on a dark board
    const box = R() < 0.4;
    const tint = pickOf(LIGHTS, R);
    g.fillStyle = box ? `rgba(${tint},0.55)` : '#14121e';
    g.fillRect(5, 3, FRONT.w - 10, 14);
    g.font = 'bold 12px "Space Grotesk", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = box ? INK : `rgba(${tint},0.95)`;
    g.fillText(word, FRONT.w / 2, 10.5, FRONT.w - 20);
  } else {
    // a striped awning
    const cloth = pickOf(['#2a1420', '#14202e', '#1e1a30', '#241c16'], R);
    for (let x = 3; x < FRONT.w - 3; x += 8) {
      g.fillStyle = (x >> 3) % 2 ? cloth : '#16141f';
      g.fillRect(x, 6, 8, 15);
    }
    g.fillStyle = `rgba(${light},0.6)`;
    g.fillRect(3, 20, FRONT.w - 6, 1.5);
  }
  const [red, green, blue] = light.split(',').map((v) => Number(v) / 255);
  return new THREE.Color(red, green, blue).convertSRGBToLinear().multiplyScalar(strength);
}

/** What shows in a shop's window: shelves, racks, a counter with people, hanging lamps, or posters. */
function goods(g: Draw, kind: Goods, x0: number, top: number, w: number, bottom: number, R: Random) {
  g.fillStyle = SHADE;
  if (kind === 'things' || kind === 'spines') {
    const rows = kind === 'things' ? [0.55, 1] : [0.36, 0.68, 1];
    for (const row of rows) {
      const y = top + (bottom - top) * row;
      g.fillRect(x0, y - 1, w, 1);
      for (let x = x0 + 2; x < x0 + w - 5; ) {
        const gw = kind === 'things' ? 3 + R() * 7 : 2 + R() * 3;
        const gh = kind === 'things' ? 4 + R() * 9 : 5 + R() * 3;
        if (R() < 0.75) g.fillRect(x, y - gh, gw, gh);
        x += gw + 1 + R() * 3;
      }
    }
  } else if (kind === 'clothes') {
    // clothes on a rail
    g.fillRect(x0 + 4, top + 10, w - 8, 1);
    for (let x = x0 + 6; x < x0 + w - 8; x += 5 + R() * 5) g.fillRect(x, top + 11, 4, 10 + R() * 8);
  } else if (kind === 'counter') {
    // a counter, stools and a few people, under hanging lamps
    g.fillRect(x0, bottom - 9, w, 9);
    for (let x = x0 + 7; x < x0 + w - 8; x += 9 + R() * 14) {
      if (R() < 0.35) continue;
      g.beginPath();
      g.arc(x + 3, bottom - 20, 2.6, 0, Math.PI * 2);
      g.fill();
      g.fillRect(x, bottom - 17, 6.5, 12);
    }
    g.fillStyle = 'rgba(255,240,215,0.95)';
    for (let x = x0 + 9; x < x0 + w - 4; x += 17) g.fillRect(x, top + 5, 4, 3);
  } else {
    // posters on the glass
    for (let x = x0 + 4; x < x0 + w - 12; x += 13 + R() * 9) if (R() < 0.8) g.fillRect(x, top + 6 + R() * 6, 9, 13);
    g.fillRect(x0, bottom - 5, w, 5);
  }
}

/** A rolled-down shutter; on some, light through the gap left under it. */
function shutter(g: Draw, i: number, R: Random) {
  const [x, w] = [6, FRONT.w - 12];
  const gap = i >= 4 ? 10 + R() * 14 : 0;
  const foot = 64 - gap;
  g.fillStyle = '#1b1f2b';
  g.fillRect(x, 14, w, foot - 14);
  g.fillStyle = '#2a3040';
  for (let y = 14; y < foot; y += 4) g.fillRect(x, y, w, 1);
  if (gap) {
    glass(g, x, foot, w, gap, pickOf(LIGHTS, R), 0.5);
    g.fillStyle = SHADE;
    for (let k = 0; k < 4; k++) g.fillRect(x + 6 + R() * (w - 20), foot + gap * 0.4, 5 + R() * 9, gap);
  }
  g.fillStyle = '#171520';
  g.fillRect(3, 5, FRONT.w - 6, 9);
  // two shutters side by side, or a small door in the wall beside
  g.fillStyle = INK;
  if (i % 2) g.fillRect(FRONT.w / 2 - 2, 14, 4, FRONT.h - 14);
}

/** The way up to the homes: a door under a small lamp, the stairs' light in its glass, letter boxes. */
function entrance(g: Draw, i: number, R: Random) {
  const x = 26 + R() * 50;
  const light = pickOf(LIGHTS.slice(0, 4), R);
  g.fillStyle = '#17141f';
  g.fillRect(x - 5, 12, 34, FRONT.h - 12);
  glass(g, x, 16, 24, 8, light, 0.7);
  g.fillStyle = '#0a0a12';
  g.fillRect(x, 26, 24, FRONT.h - 26);
  if (i % 2) glass(g, x + 4, 30, 16, 28, light, 0.42);
  // the lamp and its light on the wall
  const pool = g.createRadialGradient(x + 38, 24, 0, x + 38, 24, 26);
  pool.addColorStop(0, `rgba(${light},0.4)`);
  pool.addColorStop(1, `rgba(${light},0)`);
  g.fillStyle = pool;
  g.fillRect(x + 10, 0, 60, FRONT.h);
  g.fillStyle = `rgba(${light},0.95)`;
  g.fillRect(x + 36, 21, 4, 5);
  g.fillStyle = '#232634';
  const boxes = x > 52 ? 6 : 92;
  for (let k = 0; k < 6; k++) g.fillRect(boxes + (k % 3) * 8, 36 + Math.floor(k / 3) * 7, 6.5, 5.5);
}

/** A wall on the street: a vending machine or two, a small window, or bare with old posters. */
function sideWall(g: Draw, i: number, R: Random) {
  if (i < 2) {
    for (let k = 0; k <= i; k++) {
      const x = 24 + k * 26;
      const light = k ? '255,90,110' : '205,230,255';
      g.fillStyle = `rgba(${light},0.3)`;
      g.fillRect(x, 27, 21, 38);
      glass(g, x + 2, 29, 17, 20, light, 0.85);
      g.fillStyle = SHADE;
      for (let r = 0; r < 3; r++) for (let q = 0; q < 5; q++) g.fillRect(x + 3 + q * 3.2, 31 + r * 6, 2, 4);
    }
  }
  if (i !== 1) glass(g, 84, 22, 26, 18, pickOf(LIGHTS, R), i === 2 ? 0.45 : 0.14);
  if (i === 3) {
    g.fillStyle = '#1d1c28';
    for (let x = 12; x < 74; x += 15) g.fillRect(x, 26 + R() * 5, 11, 16);
  }
  g.fillStyle = '#15131c';
  g.fillRect(0, FRONT.h - 8, FRONT.w, 8);
}

/** A wall that faces no street: bare, with a pipe, and on one in two a service door. */
function backWall(g: Draw, i: number, R: Random) {
  g.fillStyle = '#2a2834';
  g.fillRect(10 + R() * 100, 0, 2.5, FRONT.h);
  if (i % 2) return;
  const x = 30 + R() * 50;
  g.fillStyle = '#0e0f18';
  g.fillRect(x, 26, 19, FRONT.h - 26);
  if (i) {
    g.fillStyle = 'rgba(255,214,160,0.7)';
    g.fillRect(x + 7, 19, 5, 3);
  }
}

/**
 * The floors over the shops in one of six styles, from a few small windows to ribbons of glass: each
 * has its own openings and share of lit rooms. The dark windows show a little too, so a facade has a
 * face even where nobody is home.
 */
function upperFloors(g: Draw, style: number, R: Random) {
  const floor = 62;
  const lit = [0.16, 0.26, 0.2, 0.3, 0.22, 0.14][style];
  if (style === 4) {
    // brick courses
    g.fillStyle = 'rgba(255,255,255,0.03)';
    for (let y = 0; y < UPPER.h; y += 6) g.fillRect(0, y, UPPER.w, 1);
  }
  for (let f = 0; f * floor < UPPER.h; f++) {
    // counted from the floor over the shops up
    const y = UPPER.h - (f + 1) * floor;
    if (style === 1) {
      g.fillStyle = '#2a2636';
      g.fillRect(0, y + 44, UPPER.w, 12);
    }
    const floorLit = style === 3 && R() < 0.3;
    for (let k = 0; k < 8; k++) {
      const x = k * UPPER.window;
      const [ox, oy, w, h] = [
        [19, 16, 26, 26],
        [10, 10, 44, 34],
        [22, 8, 20, 42],
        [2, 14, 60, 26],
        [14, 14, 15, 30],
        [24, 20, 16, 16],
      ][style];
      const panes = style === 4 ? [ox, ox + 21] : [ox];
      const on = R() < (floorLit ? 0.85 : lit);
      const light = R() < 0.82 ? pickOf(LIGHTS.slice(0, 4), R) : pickOf(LIGHTS, R);
      for (const px of panes) {
        g.fillStyle = '#0a0d17';
        g.fillRect(x + px, y + oy, w, h);
        if (!on) continue;
        glass(g, x + px, y + oy, w, h, light, 0.32 + R() * 0.38);
        // curtains, or somebody's things against the light
        g.fillStyle = 'rgba(8,8,16,0.45)';
        if (R() < 0.45) g.fillRect(x + px, y + oy, w * (0.2 + R() * 0.3), h);
        if (R() < 0.3) g.fillRect(x + px + w * 0.55, y + oy + h * 0.6, w * 0.3, h * 0.4);
      }
      // window frames, and an air conditioner now and then
      g.fillStyle = INK;
      if (w > 24) g.fillRect(x + ox + w / 2 - 1, y + oy, 2, h);
      if (style !== 3 && R() < 0.2) {
        g.fillStyle = '#2b3042';
        g.fillRect(x + ox + 2, y + oy + h + 3, 15, 9);
      }
    }
  }
  if (style === 2) {
    // pilasters
    g.fillStyle = '#282332';
    for (let k = 0; k <= 8; k++) g.fillRect(k * UPPER.window - 4, 0, 8, UPPER.h);
  }
}
