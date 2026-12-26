import * as THREE from 'three';
import type { Kind } from './sim';

// The other cars' bodies, low-poly and made in code (docs/design.md §5.4): boxy late-eighties shapes
// to go with the player's car. A model points along +x, its right side is +z and its wheels stand on
// y = 0. Paint is white here: each car's own color comes with its instance.

/** Where a model's lights are: x, y, z and size (length, height, width). */
export interface Lamp {
  at: [x: number, y: number, z: number];
  size: [number, number, number];
}

export interface Model {
  geometry: THREE.BufferGeometry;
  /** The right-hand lights; the left ones mirror them. */
  head: Lamp;
  tail: Lamp;
  /** The taxi's roof sign. */
  sign: Lamp | null;
}

type Color = [number, number, number];
const PAINT: Color = [1, 1, 1];
const GLASS: Color = [0.035, 0.06, 0.1];
const BLACK: Color = [0.035, 0.04, 0.05];
const TIRE: Color = [0.02, 0.022, 0.028];
const METAL: Color = [0.3, 0.34, 0.4];
const WHITE: Color = [0.75, 0.8, 0.86];

/** Collects flat-shaded faces with a color each, and which of them take the car's paint. */
class Sketch {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];
  private readonly paint: number[] = [];

  /** A flat four-cornered face, its corners counterclockwise seen from outside. */
  face(a: number[], b: number[], c: number[], d: number[], color: Color) {
    const n = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new THREE.Vector3(d[0] - a[0], d[1] - a[1], d[2] - a[2])).normalize();
    for (const p of [a, b, c, a, c, d]) {
      this.pos.push(...p);
      this.nor.push(n.x, n.y, n.z);
      this.col.push(...color);
      this.paint.push(color === PAINT ? 1 : 0);
    }
  }

  /**
   * A block between two level rectangles centered on the middle line: from x `lo[0]` to `lo[1]`,
   * `lo[2]` wide, at height `y0`, up to `hi` at `y1`. Leaning faces make bonnets and windscreens.
   */
  block(lo: [number, number, number], y0: number, hi: [number, number, number], y1: number, color: Color, top: Color = color) {
    const ring = ([x0, x1, w]: number[], y: number) => [[x0, y, -w / 2], [x1, y, -w / 2], [x1, y, w / 2], [x0, y, w / 2]];
    const [l, h] = [ring(lo, y0), ring(hi, y1)];
    this.face(h[0], h[3], h[2], h[1], top);
    this.face(l[0], h[0], h[1], l[1], color); // left
    this.face(l[1], h[1], h[2], l[2], color); // front
    this.face(l[2], h[2], h[3], l[3], color); // right
    this.face(l[3], h[3], h[0], l[0], color); // back
  }

  /** The same small box on both sides. */
  pair(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: Color) {
    for (const s of [1, -1]) this.box(x0, x1, y0, y1, Math.min(s * z0, s * z1), Math.max(s * z0, s * z1), color);
  }

  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: Color) {
    const p = (x: number, y: number, z: number) => [x, y, z];
    this.face(p(x0, y1, z0), p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0), color);
    this.face(p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0), p(x1, y0, z0), color);
    this.face(p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1), p(x1, y0, z1), color);
    this.face(p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1), p(x0, y0, z1), color);
    this.face(p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0), p(x0, y0, z0), color);
  }

  /** Four wheels: tires with a hub, showing a little under the arches. */
  wheels(front: number, rear: number, z: number, r: number) {
    const n = 10;
    for (const x of [front, rear])
      for (const s of [1, -1]) {
        const ring = (radius: number, side: number) =>
          Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * 2 * Math.PI) * radius, r + Math.sin((i / n) * 2 * Math.PI) * radius, side]);
        const [out, inn] = [ring(r, s * z), ring(r, s * (z - 0.2))];
        for (let i = 0; i < n; i++) {
          const k = (i + 1) % n;
          if (s > 0) this.face(inn[i], inn[k], out[k], out[i], TIRE);
          else this.face(inn[k], inn[i], out[i], out[k], TIRE);
        }
        for (const [radius, at, color] of [[r, s * z, TIRE], [r * 0.55, s * (z + 0.01), METAL]] as [number, number, Color][]) {
          const c = ring(radius, at);
          for (let i = 1; i + 1 < n; i += 2) {
            const q = [c[0], c[i], c[i + 1], c[Math.min(i + 2, n - 1)]];
            if (s > 0) this.face(q[0], q[1], q[2], q[3], color);
            else this.face(q[0], q[3], q[2], q[1], color);
          }
        }
      }
  }

  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aPaint', new THREE.Float32BufferAttribute(this.paint, 1));
    return g;
  }
}

/** A three-box saloon, 4.3 × 1.7 m and 1.38 m high; as a taxi, with a white band and a sign on the roof. */
function sedan(taxi: boolean): Model {
  const s = new Sketch();
  s.block([-2.1, 2.1, 1.62], 0.2, [-2.15, 2.15, 1.7], 0.42, BLACK);
  // the body: a nose that falls a little, a flat boot
  s.block([-2.12, 2.12, 1.7], 0.42, [-2.1, 2.06, 1.66], 0.72, taxi ? WHITE : PAINT);
  s.block([-2.1, 2.06, 1.66], 0.72, [-2.06, 1.95, 1.58], 0.88, PAINT);
  // the cabin: glass all round, with the roof and its pillars in paint
  s.block([-1.5, 0.95, 1.5], 0.88, [-1.05, 0.3, 1.22], 1.33, GLASS);
  s.block([-1.12, 0.36, 1.26], 1.33, [-1.05, 0.26, 1.16], 1.38, PAINT);
  for (const [x0, x1] of [[-1.52, -1.1], [0.9, 0.29], [-0.28, -0.28]])
    for (const k of [1, -1]) {
      const [a, b, c, d] = [[x0 - 0.05, 0.88, k * 0.757], [x1 - 0.05, 1.33, k * 0.617], [x1 + 0.05, 1.33, k * 0.617], [x0 + 0.05, 0.88, k * 0.757]];
      if (k > 0) s.face(d, c, b, a, PAINT);
      else s.face(a, b, c, d, PAINT);
    }
  s.box(2.06, 2.14, 0.5, 0.7, -0.42, 0.42, BLACK); // grille
  s.box(-2.17, -2.1, 0.5, 0.62, -0.26, 0.26, WHITE); // plate
  s.pair(0.72, 0.9, 0.9, 1.02, 0.78, 0.94, PAINT); // mirrors
  s.wheels(1.32, -1.28, 0.84, 0.3);
  return {
    geometry: s.done(),
    head: { at: [2.11, 0.62, 0.62], size: [0.08, 0.15, 0.32] },
    tail: { at: [-2.12, 0.66, 0.6], size: [0.08, 0.16, 0.38] },
    sign: taxi ? { at: [-0.35, 1.45, 0], size: [0.2, 0.15, 0.56] } : null,
  };
}

/** A one-box delivery van, 4.5 × 1.78 m and 1.95 m high: seats over the front wheels, no windows behind the doors. */
function van(): Model {
  const s = new Sketch();
  s.block([-2.2, 2.2, 1.7], 0.22, [-2.25, 2.25, 1.78], 0.46, BLACK);
  s.block([-2.22, 2.22, 1.76], 0.46, [-2.22, 2.16, 1.76], 1.02, PAINT);
  s.block([-2.22, 2.16, 1.76], 1.02, [-2.16, 1.62, 1.6], 1.88, PAINT);
  s.block([-2.12, 1.58, 1.56], 1.88, [-2.0, 1.4, 1.4], 1.95, PAINT);
  // glass, just proud of the leaning panels: windscreen, front doors, back window
  const lean = (y: number) => (y - 1.02) / 0.86;
  const front = (y: number) => 2.16 - 0.54 * lean(y) + 0.015;
  const side = (y: number) => 0.88 - 0.08 * lean(y) + 0.012;
  const [y0, y1] = [1.1, 1.74];
  s.face([front(y0), y0, -0.74], [front(y1), y1, -0.68], [front(y1), y1, 0.68], [front(y0), y0, 0.74], GLASS);
  s.face([1.95, y0, side(y0)], [1.6, y1, side(y1)], [0.75, y1, side(y1)], [0.75, y0, side(y0)], GLASS);
  s.face([0.75, y0, -side(y0)], [0.75, y1, -side(y1)], [1.6, y1, -side(y1)], [1.95, y0, -side(y0)], GLASS);
  const back = (y: number) => -2.22 + 0.06 * lean(y) - 0.015;
  s.face([back(1.2), 1.2, 0.66], [back(1.7), 1.7, 0.62], [back(1.7), 1.7, -0.62], [back(1.2), 1.2, -0.66], GLASS);
  s.box(2.18, 2.24, 0.56, 0.72, -0.4, 0.4, BLACK);
  s.box(-2.27, -2.2, 0.56, 0.68, -0.26, 0.26, WHITE);
  s.pair(1.72, 1.86, 1.08, 1.3, 0.86, 1.02, BLACK);
  s.wheels(1.42, -1.36, 0.88, 0.31);
  return {
    geometry: s.done(),
    head: { at: [2.21, 0.7, 0.66], size: [0.08, 0.2, 0.26] },
    tail: { at: [-2.23, 0.86, 0.78], size: [0.08, 0.36, 0.14] },
    sign: null,
  };
}

export const createModels = (): Record<Kind, Model> => ({ sedan: sedan(false), van: van(), taxi: sedan(true) });
