import * as THREE from 'three';
import type { Cell } from '../city/house';
import { houseAtlas, uvs } from '../city/houses';

// Things lit by their own lamps, worked out at load, once, for every corner of their faces, so the light costs
// nothing while driving (the garage's inside, the piers). Their materials are the houses'.

export type P3 = [number, number, number];
export type Rgb = [number, number, number];

/** Faces lit once, at load: each corner takes the light `light` gives there, red, green and blue, on a face that looks along `n`. */
export class Lit {
  private readonly position: number[] = [];
  private readonly uv: number[] = [];
  private readonly color: number[] = [];

  constructor(
    private readonly place: (p: P3) => P3,
    private readonly light: (p: P3, n: P3) => Rgb,
  ) {}

  /**
   * A face from the corner `o` along `u` and `v` (it looks along u × v), cut in pieces of about `cut` m so the
   * light falls off over it. `paint` colors it.
   */
  face(o: P3, u: P3, v: P3, cell: Cell, paint: Rgb = [1, 1, 1], cut = 0.8) {
    const [lu, lv] = [Math.hypot(...u), Math.hypot(...v)];
    const n: P3 = [(u[1] * v[2] - u[2] * v[1]) / (lu * lv), (u[2] * v[0] - u[0] * v[2]) / (lu * lv), (u[0] * v[1] - u[1] * v[0]) / (lu * lv)];
    const [nu, nv] = [Math.max(1, Math.round(lu / cut)), Math.max(1, Math.round(lv / cut))];
    const at = (s: number, t: number): P3 => [o[0] + u[0] * s + v[0] * t, o[1] + u[1] * s + v[1] * t, o[2] + u[2] * s + v[2] * t];
    for (let i = 0; i < nu; i++)
      for (let j = 0; j < nv; j++) {
        const corners = [[i / nu, j / nv], [(i + 1) / nu, j / nv], [(i + 1) / nu, (j + 1) / nv], [i / nu, (j + 1) / nv]];
        const pictures = uvs({ cell, uv: corners.map(([s, t]): [number, number] => [s * lu, t * lv]) });
        for (const k of [0, 1, 2, 0, 2, 3]) this.corner(at(corners[k][0], corners[k][1]), n, pictures[k], paint);
      }
  }

  private corner(p: P3, n: P3, uv: [number, number], paint: Rgb, shines = false) {
    const light = shines ? [2, 2, 2] : this.light(p, n);
    this.position.push(...this.place(p));
    this.uv.push(...uv);
    this.color.push(light[0] * paint[0], light[1] * paint[1], light[2] * paint[2]);
  }

  /** A closed box between two corners. */
  box([x0, y0, z0]: P3, [x1, y1, z1]: P3, cell: Cell, paint?: Rgb) {
    const [w, h, d] = [x1 - x0, y1 - y0, z1 - z0];
    this.face([x0, y0, z1], [w, 0, 0], [0, h, 0], cell, paint);
    this.face([x1, y0, z0], [-w, 0, 0], [0, h, 0], cell, paint);
    this.face([x1, y0, z1], [0, 0, -d], [0, h, 0], cell, paint);
    this.face([x0, y0, z0], [0, 0, d], [0, h, 0], cell, paint);
    this.face([x0, y1, z1], [w, 0, 0], [0, 0, -d], cell, paint);
    this.face([x0, y0, z0], [w, 0, 0], [0, 0, d], cell, paint);
  }

  /** Any geometry, on the builder's axes, in one color; what `shines` is that color whatever light falls on it. */
  solid(g: THREE.BufferGeometry, paint: Rgb, shines = false) {
    const part = g.index ? g.toNonIndexed() : g;
    const [p, n] = [part.getAttribute('position'), part.getAttribute('normal')];
    const [plain] = uvs({ cell: 'wood', uv: null });
    for (let i = 0; i < p.count; i++) this.corner([p.getX(i), p.getY(i), p.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)], plain, [paint[0] * 3, paint[1] * 3, paint[2] * 3], shines);
  }

  mesh(): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: houseAtlas().map, vertexColors: true }));
  }
}
