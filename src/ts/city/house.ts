import { HOUSES } from '../config';
import type { Building, Flat } from '../types';
import type { Height } from './drape';

// The shape of a house (docs/design.md §5.2): walls of boards or plaster, a gabled roof, windows, and a door
// with a lantern facing the street. In the country it also has a stone foot, a porch and often a chimney; in
// town, where thousands stand close together, a small roof over the door. Pure geometry from the building's
// footprint, always the same for the same one, so it is tested on its own; houses.ts draws it.

type P3 = [number, number, number];

/** The pictures of the atlas (houses.ts): materials first, `SPAN` meters across each, then things painted whole. */
export const CELLS = ['boards', 'plaster', 'roof', 'stone', 'litA', 'litB', 'litC', 'dark', 'door', 'attic', 'lantern', 'wood'] as const;
export type Cell = (typeof CELLS)[number];
export const SPAN = 14;

export type Tint = [number, number, number];

/** A four-sided face, corners counterclockwise from outside starting at the lower left, with its picture and tint (1 as painted). `uv` in meters, for materials. */
export interface Face {
  at: [P3, P3, P3, P3];
  cell: Cell;
  uv: [number, number][] | null;
  tint: Tint;
  /** Too small to see from far away. */
  fine: boolean;
}

export interface House {
  faces: Face[];
  /** The foot of the door's steps, and the way the door looks (a unit vector). */
  door: { x: number; z: number; ux: number; uz: number };
  /** The porch's lantern: the ground in front of it, where it shines, and the wall around it: corners as a face's, and how far each is from the lantern, sideways and up, meters. Null when it is off. */
  light: { x: number; z: number; wall: Face['at']; from: [number, number][] } | null;
}

/** Whether a building is a house of the kind drawn here: four corners, no larger than a house. */
export function isHouse([, flat, kind]: Building): boolean {
  if (kind !== 0 || flat.length !== 8) return false;
  const side = (i: number) => Math.hypot(flat[(i * 2 + 2) % 8] - flat[i * 2], flat[(i * 2 + 3) % 8] - flat[i * 2 + 1]);
  return Math.max(side(0), side(1)) < SPAN - 0.5 && Math.min(side(0), side(1)) > 5;
}

export const centerOf = (f: Flat): [number, number] => [(f[0] + f[2] + f[4] + f[6]) / 4, (f[1] + f[3] + f[5] + f[7]) / 4];

/** A frame standing on a building's middle: x to the right along a side, y up, z out of that side, half as wide (`a`) and as deep (`b`) as the building. */
export class Frame {
  private readonly rx: number;
  private readonly rz: number;
  constructor(
    private readonly out: Face[],
    readonly cx: number,
    readonly cz: number,
    private readonly fx: number,
    private readonly fz: number,
    readonly a: number,
    readonly b: number,
    private readonly tint: Tint,
  ) {
    [this.rx, this.rz] = [fz, -fx];
  }

  /** Whether what is added now is too small to see from far away. */
  fine = false;

  /** The same house seen from the side to its right. */
  turned(): Frame {
    return new Frame(this.out, this.cx, this.cz, this.rx, this.rz, this.b, this.a, this.tint);
  }

  at(x: number, y: number, z: number): P3 {
    return [this.cx + this.rx * x + this.fx * z, y, this.cz + this.rz * x + this.fz * z];
  }

  face(p: [P3, P3, P3, P3], cell: Cell, uv: [number, number][] | null = null, shade = 1) {
    // only walls are painted: the rest keeps its own color
    const tint: Tint = cell === 'boards' || cell === 'plaster' ? this.tint : [shade, shade, shade];
    this.out.push({ at: p.map((q) => this.at(...q)) as Face['at'], cell, uv, tint, fine: this.fine });
  }

  /** An upright rectangle facing out, its middle at `x`, from `y0` to `y1`, `z` out from the middle of the house; a `material` runs on it in meters. */
  front(x: number, w: number, y0: number, y1: number, z: number, cell: Cell, material = false) {
    const [l, r] = [x - w / 2, x + w / 2];
    this.face([[l, y0, z], [r, y0, z], [r, y1, z], [l, y1, z]], cell, material ? [[0, 0], [w, 0], [w, y1 - y0], [0, y1 - y0]] : null);
  }

  box([x0, y0, z0]: P3, [x1, y1, z1]: P3, cell: Cell, shade = 1) {
    const quad = (p: [P3, P3, P3, P3], w: number, h: number) => this.face(p, cell, [[0, 0], [w, 0], [w, h], [0, h]], shade);
    const [w, h, d] = [x1 - x0, y1 - y0, z1 - z0];
    quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], w, h);
    quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], w, h);
    quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], d, h);
    quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], d, h);
    quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], w, d);
  }

  /** A sloping slab `thick` m thick, from its high edge (y1, z1) down to its low one (y0, z0), between x0 and x1. */
  slab(x0: number, x1: number, y1: number, z1: number, y0: number, z0: number, thick: number, cell: Cell) {
    const [w, l] = [x1 - x0, Math.hypot(y1 - y0, z0 - z1)];
    const down = z0 > z1;
    const [l0, r0] = down ? [x0, x1] : [x1, x0];
    this.face([[l0, y0, z0], [r0, y0, z0], [r0, y1, z1], [l0, y1, z1]], cell, [[0, 0], [w, 0], [w, l], [0, l]]);
    // its edges and its underside are bare wood
    const before = this.fine;
    this.fine = true;
    this.face([[l0, y0 - thick, z0], [r0, y0 - thick, z0], [r0, y0, z0], [l0, y0, z0]], 'wood');
    this.face([[r0, y0 - thick, z0], [r0, y1 - thick, z1], [r0, y1, z1], [r0, y0, z0]], 'wood');
    this.face([[l0, y1 - thick, z1], [l0, y0 - thick, z0], [l0, y0, z0], [l0, y1, z1]], 'wood');
    this.face([[l0, y1 - thick, z1], [r0, y1 - thick, z1], [r0, y0 - thick, z0], [l0, y0 - thick, z0]], 'wood', null, 0.5);
    this.fine = before;
  }
}

/**
 * The faces of a house, one of the country or of the town. `ground` is the height of the land; `toRoad` how far a point is from the
 * nearest street: the porch goes on the side nearest to one.
 */
export function house([height, flat]: Building, country: boolean, ground: Height, toRoad: (x: number, z: number) => number, random: () => number): House {
  const out: Face[] = [];
  const [cx, cz] = centerOf(flat);
  const sides = [0, 1, 2, 3].map((i) => {
    const [mx, mz] = [(flat[i * 2] + flat[(i * 2 + 2) % 8]) / 2, (flat[i * 2 + 1] + flat[(i * 2 + 3) % 8]) / 2];
    return { i, mx, mz, half: Math.hypot(mx - cx, mz - cz), d: toRoad(mx, mz) };
  });
  const front = sides.reduce((a, b) => (b.d < a.d ? b : a));
  const beside = sides[(front.i + 1) % 4];
  const f = new Frame(out, cx, cz, (front.mx - cx) / front.half, (front.mz - cz) / front.half, beside.half, front.half, paint(random));

  // it stands on the lowest ground under it, on a stone foot up to a step over the highest
  const heights = [0, 1, 2, 3].map((i) => ground(flat[i * 2], flat[i * 2 + 1]));
  const [low, floor] = [Math.min(...heights) - 0.5, Math.max(...heights) + 0.3];
  const walls: Cell = random() < (country ? 0.55 : 0.3) ? 'boards' : 'plaster';
  // the taller ones have a floor upstairs
  const upstairs = height > 5.7;
  const eaves = floor + (upstairs ? 4.7 : 2.75);
  const { a, b } = f;
  if (country) f.box([-a - 0.12, low, -b - 0.12], [a + 0.12, floor, b + 0.12], 'stone');
  // the ridge runs along the road, or towards it, with a gable over the porch
  const along = random() < 0.55;
  const roof = along ? f : f.turned();
  const rise = Math.min(3.6, roof.b * ((country ? 0.62 : 0.42) + 0.16 * random()));
  const slope = rise / roof.b;
  const lit = random() < 0.22 ? 0 : 0.5;
  const pane = (): Cell => (random() < lit ? (['litA', 'litB', 'litC'] as const)[Math.floor(random() * 3)] : 'dark');

  let side = f;
  const slot = Math.floor(random() * 3) - 1;
  let doorAt = 0;
  for (let k = 0; k < 4; k++, side = side.turned()) {
    side.front(0, side.a * 2, country ? floor : low, eaves, side.b, walls, true);
    const slots = Math.max(2, Math.round((side.a * 2) / 3));
    for (let n = 0; n < slots; n++) {
      const x = ((n + 0.5) / slots - 0.5) * side.a * 2;
      const isDoor = k === 0 && n === Math.min(slots - 1, Math.max(0, Math.round((slots - 1) / 2 + slot)));
      // the back and the sides have fewer
      if (!isDoor && (k === 0 || random() < 0.6)) side.front(x, 1.95, floor + 0.8, floor + 2.3, side.b + 0.05, pane());
      if (upstairs && (k === 0 || random() < 0.5)) side.front(x, 1.95, floor + 2.95, floor + 4.4, side.b + 0.05, pane());
      if (isDoor) doorAt = x;
      if (isDoor && country) porch(side, x, floor, low);
      else if (isDoor) doorway(side, x, floor);
    }
  }

  // the gables, then the roof over them, out past the walls all around
  for (const g of [roof.turned(), roof.turned().turned().turned()]) {
    const h = rise;
    g.face([[-g.a, eaves, g.b], [g.a, eaves, g.b], [0, eaves + h, g.b], [0, eaves + h, g.b]], walls, [[0, 0], [g.a * 2, 0], [g.a, h], [g.a, h]]);
    if (h > 2.4) g.front(0, 0.95, eaves + 0.35, eaves + 1.3, g.b + 0.03, random() < lit ? 'attic' : 'dark');
  }
  const [over, thick, end] = country ? [0.5, 0.16, 0.45] : [0.3, 0.14, 0.2];
  for (const s of [1, -1]) roof.slab(-roof.a - end, roof.a + end, eaves + rise + thick, 0, eaves + thick - over * slope, s * (roof.b + over), thick, 'roof');
  if (country && random() < 0.65) {
    roof.fine = true;
    const [x, z] = [(random() < 0.5 ? -1 : 1) * roof.a * 0.55, roof.b * 0.3];
    const top = eaves + rise + 0.75;
    roof.box([x - 0.32, eaves, z - 0.32], [x + 0.32, top, z + 0.32], 'stone');
    roof.box([x - 0.4, top, z - 0.4], [x + 0.4, top + 0.12, z + 0.4], 'stone', 0.7);
  }
  const [dx, , dz] = f.at(doorAt, 0, b + 1.75);
  const door = { x: dx, z: dz, ux: (front.mx - cx) / front.half, uz: (front.mz - cz) / front.half };
  if (!lit || (!country && random() < 0.55)) return { faces: out, door, light: null };
  const step = f.at(doorAt, 0, b + 2.6);
  // on the wall, as far as it goes: the light is a picture on a face, and may not stick out past a corner
  const [half, y] = [HOUSES.pool.wall / 2, floor + 1.85];
  const x = doorAt + 0.81;
  const corners = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, j]) => [Math.max(-a, Math.min(a, x + i * half)), Math.max(floor, Math.min(eaves, y + j * half))]);
  // behind the door and the windows, which stand out against it
  const wall = corners.map(([u, v]) => f.at(u, v, b + 0.025)) as Face['at'];
  return { faces: out, door, light: { x: step[0], z: step[2], wall, from: corners.map(([u, v]) => [u - x, v - y]) } };
}

/** The seed of a house's own randomness, by where it stands. */
export const houseSeed = ([, f]: Building): number => {
  const [x, z] = centerOf(f);
  return (Math.imul(Math.round(x * 10), 73856093) ^ Math.imul(Math.round(z * 10), 19349663)) >>> 0;
};

/** The color of the walls over their material: cream, gray, dusty blue, green or red, lighter or darker. */
function paint(random: () => number): Tint {
  const [r, g, b] = ([[1, 0.97, 0.9], [0.92, 0.94, 1], [0.72, 0.84, 1], [0.78, 0.92, 0.82], [1, 0.74, 0.66], [1, 0.9, 0.72]] as const)[Math.floor(random() * 6)];
  const k = 0.75 + 0.45 * random();
  return [r * k, g * k, b * k];
}

/** A door in town: a step, a small roof over it and a lantern. */
function doorway(f: Frame, x: number, floor: number) {
  const { b } = f;
  f.front(x, 1.05, floor, floor + 2.12, b + 0.06, 'door');
  f.fine = true;
  f.slab(x - 0.95, x + 0.95, floor + 2.62, b, floor + 2.4, b + 0.75, 0.08, 'roof');
  f.box([x + 0.72, floor + 1.72, b + 0.02], [x + 0.9, floor + 1.98, b + 0.2], 'lantern');
  f.fine = false;
}

/** The door with its porch: a deck, a small roof on two posts and a lantern by the door. */
function porch(f: Frame, x: number, floor: number, low: number) {
  const { b } = f;
  const [w, d] = [2.5, 1.45];
  f.front(x, 1.05, floor, floor + 2.12, b + 0.06, 'door');
  f.fine = true;
  f.box([x - w / 2, low, b], [x + w / 2, floor - 0.02, b + d], 'stone', 0.85);
  f.box([x - 0.7, low, b + d], [x + 0.7, floor - 0.17, b + d + 0.32], 'stone', 0.85);
  for (const s of [-1, 1]) f.box([x + s * (w / 2 - 0.14) - 0.06, floor - 0.02, b + d - 0.2], [x + s * (w / 2 - 0.14) + 0.06, floor + 2.3, b + d - 0.08], 'wood');
  f.slab(x - w / 2 - 0.15, x + w / 2 + 0.15, floor + 2.72, b, floor + 2.36, b + d + 0.2, 0.1, 'roof');
  f.box([x + 0.72, floor + 1.72, b + 0.02], [x + 0.9, floor + 1.98, b + 0.2], 'lantern');
  f.fine = false;
}
