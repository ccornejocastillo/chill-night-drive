import * as THREE from 'three';
import { type Cell, type Face, Frame } from '../city/house';
import { houseAtlas, houseMaterial, Quads, uvs } from '../city/houses';
import type { Ground } from '../city/surface';
import { farCull } from '../city/tiles';
import { GARAGE } from '../config';
import { fromGarage, type GarageSite } from './garageSite';
import { seeded } from './random';
import { radialTexture } from './textures';

// The player's garage (docs/design.md §5.7): a workshop of boards by a country road, its door open to the
// city's lights. The outside is made as the houses are; the inside is lit by a lamp worked out at load, once,
// for every corner of its faces, so it costs nothing while driving.

type P3 = [number, number, number];
type Rgb = [number, number, number];

/** Where the lamps hang, on the garage's axes, and how strong each is. */
const LAMPS: [P3, number][] = [[[0.5, 2.55, 1.6], 2.7], [[3.5, 2.05, 1.8], 0.9]];

/** How much light falls at `p` on a face that looks along `n`. */
function lightAt(p: P3, n: P3): number {
  let sum = 0.2;
  for (const [l, k] of LAMPS) {
    const d = [l[0] - p[0], l[1] - p[1], l[2] - p[2]];
    const r = Math.hypot(...d) || 1;
    // (some of it comes back from the walls, so what looks away from the lamp is not black)
    sum += (k * (0.28 + 0.72 * Math.max(0, (d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) / r))) / (0.55 + 0.17 * r * r);
  }
  return sum;
}

/** The faces of the inside, each corner with its own light. */
class Lit {
  private readonly position: number[] = [];
  private readonly uv: number[] = [];
  private readonly color: number[] = [];

  constructor(private readonly place: (p: P3) => P3) {}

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

  private corner(p: P3, n: P3, uv: [number, number], paint: Rgb) {
    const l = lightAt(p, n);
    this.position.push(...this.place(p));
    this.uv.push(...uv);
    this.color.push(...GARAGE.lamp.map((c, i) => c * paint[i] * l));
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

  /** Any geometry, on the garage's axes, in one color. */
  solid(g: THREE.BufferGeometry, paint: Rgb) {
    const part = g.index ? g.toNonIndexed() : g;
    const [p, n] = [part.getAttribute('position'), part.getAttribute('normal')];
    const [plain] = uvs({ cell: 'wood', uv: null });
    for (let i = 0; i < p.count; i++) this.corner([p.getX(i), p.getY(i), p.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)], plain, [paint[0] * 3, paint[1] * 3, paint[2] * 3]);
  }

  mesh(): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: houseAtlas().map, vertexColors: true }));
  }
}

/** The height of the cover over the car at (u, v) of it, each from -1 to 1: a saloon under cloth. */
function coverHeight(u: number, v: number): number {
  // along the car: boot, cabin, bonnet
  const along = [[-1.02, 0.02], [-0.94, 0.8], [-0.62, 0.92], [-0.42, 1.36], [0.16, 1.4], [0.42, 0.98], [0.9, 0.82], [1.02, 0.02]];
  let h = 0.02;
  for (let i = 0; i + 1 < along.length; i++) {
    const [[a, y0], [b, y1]] = [along[i], along[i + 1]];
    if (u >= a && u <= b) h = y0 + ((y1 - y0) * (u - a)) / (b - a);
  }
  const side = Math.min(1, (1.02 - Math.abs(v)) / 0.16);
  return Math.max(0.02, h * Math.max(0, side) ** 0.55 * (1 - 0.1 * v * v));
}

/** A word on the front, in light. */
function signTexture(): THREE.CanvasTexture {
  const canvas = Object.assign(document.createElement('canvas'), { width: 512, height: 128 });
  const g = canvas.getContext('2d')!;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '600 84px "Space Grotesk", sans-serif';
  g.letterSpacing = '18px';
  g.fillStyle = '#ff4a5e';
  g.fillText('GARAGE', 265, 66);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createGarage(site: GarageSite, ground: Ground): THREE.Group {
  const group = new THREE.Group();
  const { width, depth, height, wall, door, lintel, apron, bay } = GARAGE;
  const [a, b] = [width / 2, depth / 2];
  const corners = [[-a, -b], [a, -b], [a, b], [-a, b], [0, b + apron]].map(([x, z]) => ground.height(...fromGarage(site, x, z)));
  const [low, floor] = [Math.min(...corners) - 0.5, Math.max(...corners) + 0.03];

  // outside: walls, the front around the door, the roof
  const faces: Face[] = [];
  const f = new Frame(faces, site.x, site.z, site.fx, site.fz, a, b, [0.95, 0.72, 0.6]);
  const top = floor + height;
  const [left, back, right] = [f.turned().turned().turned(), f.turned().turned(), f.turned()];
  for (const side of [left, back, right]) side.front(0, side.a * 2, low, top, side.b, 'boards', true);
  for (const s of [-1, 1]) f.box([s < 0 ? -a : door / 2, low, b - wall], [s < 0 ? -door / 2 : a, top, b], 'boards');
  f.box([-door / 2, floor + lintel, b - wall], [door / 2, top, b], 'boards');
  const rise = 1.9;
  // a gable over the door, with a small window
  for (const g of [f, back]) g.face([[-a, top, b], [a, top, b], [0, top + rise, b], [0, top + rise, b]], 'boards', [[0, 0], [a * 2, 0], [a, rise], [a, rise]]);
  for (const s of [1, -1]) right.slab(-right.a - 0.5, right.a + 0.5, top + rise + 0.16, 0, top + 0.16 - (0.45 * rise) / a, s * (a + 0.45), 0.16, 'roof');
  const outside = new Quads();
  for (const face of faces) outside.add(face);
  group.add(new THREE.Mesh(outside.geometry(), houseMaterial()));

  // inside: the lamp lights every corner
  const lit = new Lit(([x, y, z]) => {
    const [wx, wz] = fromGarage(site, x, z);
    return [wx, floor + y, wz];
  });
  const [ia, ib] = [a - wall, b - wall];
  const concrete: Rgb = [0.64, 0.68, 0.63];
  lit.face([-a, 0, b + apron], [width, 0, 0], [0, 0, -(depth + apron)], 'plaster', concrete, 0.6);
  lit.face([-ia, 0, -ib], [2 * ia, 0, 0], [0, height, 0], 'boards');
  lit.face([-ia, 0, ib], [0, 0, -2 * ib], [0, height, 0], 'boards');
  lit.face([ia, 0, -ib], [0, 0, 2 * ib], [0, height, 0], 'boards');
  lit.face([-ia, height, -ib], [2 * ia, 0, 0], [0, 0, 2 * ib], 'boards', [0.62, 0.62, 0.62]);
  lit.face([door / 2, lintel, ib], [-door, 0, 0], [0, height - lintel, 0], 'boards');
  for (const s of [-1, 1]) {
    lit.face([s < 0 ? -door / 2 : ia, 0, ib], [-(ia - door / 2), 0, 0], [0, height, 0], 'boards');
    // the door's jambs
    if (s < 0) lit.face([-door / 2, 0, b], [0, 0, -wall], [0, lintel, 0], 'wood');
    else lit.face([door / 2, 0, b - wall], [0, 0, wall], [0, lintel, 0], 'wood');
  }
  // beams across, and the door rolled up over its opening
  for (const z of [-3, 0, 3.2]) lit.box([-ia, height - 0.2, z - 0.08], [ia, height, z + 0.08], 'wood');
  lit.solid(new THREE.CylinderGeometry(0.21, 0.21, door, 14).rotateZ(Math.PI / 2).translate(0, lintel + 0.1, ib - 0.24), [0.5, 0.55, 0.62]);

  // the bench along the side the vehicle stands on, ahead of it, with a board of tools over it. Its own
  // axes: s along the wall, y up, d out from it
  const from = -0.5;
  const bench = ([s0, y0, d0]: P3, [s1, y1, d1]: P3, cell: Cell, paint: Rgb) => lit.box([ia - d1, y0, from + s0], [ia - d0, y1, from + s1], cell, paint);
  const tool = (g: THREE.BufferGeometry, s: number, y: number, d: number, paint: Rgb) => lit.solid(g.rotateY(-Math.PI / 2).translate(ia - d, y, from + s), paint);
  // (paler than wood is, and never towards yellow, for the grading)
  const wood: Rgb = [1.5, 1.3, 1.42];
  bench([0, 0.82, 0], [4.7, 0.9, 0.64], 'wood', wood);
  for (const at of [0.05, 2.3, 4.57]) bench([at, 0, 0.06], [at + 0.08, 0.82, 0.58], 'wood', wood);
  bench([0.05, 0.25, 0.04], [4.6, 0.3, 0.58], 'wood', wood);
  bench([0.3, 1.2, 0], [4.4, 2.2, 0.03], 'plaster', [0.52, 0.5, 0.46]);
  const steel: Rgb = [0.3, 0.36, 0.44];
  const red: Rgb = [0.75, 0.12, 0.12];
  const random = seeded(8);
  // spanners from large to small, hammers, a saw, a tyre lever
  for (let k = 0; k < 9; k++) {
    const [at, l] = [0.6 + k * 0.17, 0.46 - k * 0.032];
    tool(new THREE.BoxGeometry(0.026, l, 0.02), at, 2.06 - l / 2, 0.05, steel);
    tool(new THREE.CylinderGeometry(0.036, 0.036, 0.02, 8).rotateX(Math.PI / 2), at, 2.06, 0.05, steel);
  }
  for (const at of [2.4, 2.72]) {
    tool(new THREE.CylinderGeometry(0.018, 0.022, 0.42, 7), at, 1.74, 0.06, [0.6, 0.28, 0.3]);
    tool(new THREE.BoxGeometry(0.18, 0.065, 0.065), at, 1.95, 0.06, steel);
  }
  tool(new THREE.BoxGeometry(0.62, 0.15, 0.015), 3.35, 1.86, 0.045, steel);
  tool(new THREE.BoxGeometry(0.16, 0.2, 0.04), 3.74, 1.86, 0.05, [0.6, 0.28, 0.3]);
  tool(new THREE.TorusGeometry(0.14, 0.022, 7, 20), 4.15, 1.8, 0.06, red);
  // on it: a red toolbox, tins, a vice, a radio
  bench([0.35, 0.9, 0.14], [0.95, 1.14, 0.42], 'wood', [2.6, 0.5, 0.5]);
  bench([0.5, 1.14, 0.26], [0.8, 1.19, 0.3], 'wood', [1.8, 1.9, 2]);
  for (let k = 0; k < 6; k++) tool(new THREE.CylinderGeometry(0.055, 0.055, 0.14, 10), 1.4 + k * 0.15, 0.97, 0.2 + random() * 0.1, k % 3 ? [0.25, 0.34, 0.45] : red);
  tool(new THREE.BoxGeometry(0.17, 0.17, 0.3), 2.75, 0.985, 0.44, [0.2, 0.3, 0.42]);
  bench([3.4, 0.9, 0.12], [3.82, 1.12, 0.26], 'wood', [0.5, 0.5, 0.55]);
  tool(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 14).rotateX(Math.PI / 2), 3.5, 1.01, 0.265, steel);
  tool(new THREE.CylinderGeometry(0.005, 0.005, 0.4, 4).rotateZ(-0.35), 3.85, 1.3, 0.2, steel);
  // under it, tins of oil
  for (let k = 0; k < 5; k++) bench([0.5 + k * 0.42, 0.3, 0.14], [0.74 + k * 0.42, 0.62 - 0.05 * (k % 2), 0.4], 'wood', k % 2 ? [0.6, 0.9, 1.5] : [2.2, 0.45, 0.45]);

  // tyres in a pile and one against the wall, a jerrycan, a bucket
  const rubber: Rgb = [0.07, 0.07, 0.08];
  for (let i = 0; i < 4; i++) lit.solid(new THREE.TorusGeometry(0.26, 0.1, 8, 18).rotateX(Math.PI / 2).translate(-ia + 0.42 + random() * 0.05, 0.1 + i * 0.19, 4.25 + random() * 0.05), rubber);
  lit.solid(new THREE.TorusGeometry(0.26, 0.1, 8, 18).rotateY(Math.PI / 2 - 0.12).translate(ia - 0.2, 0.36, -1.3), rubber);
  lit.box([ia - 0.5, 0, -2.4], [ia - 0.28, 0.45, -2.02], 'wood', [2.4, 0.45, 0.45]);
  // shelves on the other wall
  for (const y of [1.35, 1.8]) {
    lit.box([-ia, y, -1], [-ia + 0.3, y + 0.03, 3.5], 'wood', wood);
    for (let z = -0.9; z < 3.3; z += 0.26 + random() * 0.3) {
      const [w, h] = [0.14 + random() * 0.14, 0.12 + random() * 0.18];
      const tone = 0.7 + random() * 1.6;
      lit.box([-ia + 0.04, y + 0.03, z], [-ia + 0.24, y + 0.03 + h, z + w], 'wood', random() < 0.2 ? [2.4, 0.5, 0.45] : [tone * 0.8, tone * 0.9, tone]);
    }
  }

  // the car under its cover, folds and all
  const [NU, NV] = [34, 18];
  const cover = new THREE.PlaneGeometry(2, 2, NV, NU);
  const at = cover.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const [v, u] = [at.getX(i) * 1.04, at.getY(i) * 1.04];
    const h = coverHeight(u, v);
    // the hem ripples where it hangs
    const hang = h < 0.7 ? 0.035 * Math.sin(u * 31 + v * 23) : 0.012 * Math.sin(u * 17 + v * 9);
    at.setXYZ(i, -bay + v * (0.93 + hang), h, 1.2 - u * (2.25 + hang));
  }
  cover.computeVertexNormals();
  // (the grid runs v along x and u along z, so its faces look down: turn them)
  const turned = cover.toNonIndexed();
  for (const name of ['position', 'normal'] as const) {
    const t = turned.getAttribute(name);
    for (let i = 0; i < t.count; i += 3) {
      const [p, q] = [new THREE.Vector3().fromBufferAttribute(t, i + 1), new THREE.Vector3().fromBufferAttribute(t, i + 2)];
      if (new THREE.Vector3().fromBufferAttribute(turned.getAttribute('normal'), i).y < 0) {
        t.setXYZ(i + 1, q.x, q.y, q.z);
        t.setXYZ(i + 2, p.x, p.y, p.z);
      }
    }
  }
  const normals = turned.getAttribute('normal');
  for (let i = 0; i < normals.count; i++) if (normals.getY(i) < 0) normals.setXYZ(i, -normals.getX(i), -normals.getY(i), -normals.getZ(i));
  lit.solid(turned, [0.4, 0.5, 0.52]);
  group.add(lit.mesh());

  // the lamp: a tin shade with a bulb under it; and the light it throws out on the slab
  const [lx, ly, lz] = LAMPS[0][0];
  const [wx, wz] = fromGarage(site, lx, lz);
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.2, 18, 1, true), new THREE.MeshBasicMaterial({ color: 0x241612, side: THREE.DoubleSide }));
  shade.position.set(wx, floor + ly + 0.16, wz);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(...GARAGE.lamp).multiplyScalar(4) }));
  bulb.position.set(wx, floor + ly + 0.06, wz);
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, height - ly - 0.25, 5), new THREE.MeshBasicMaterial({ color: 0x0b0908 }));
  cord.position.set(wx, floor + (height + ly + 0.25) / 2, wz);
  group.add(shade, bulb, cord);
  const [sx, sz] = fromGarage(site, 0, b + apron + 0.5);
  const spill = new THREE.Mesh(
    new THREE.PlaneGeometry(13, 11).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: radialTexture([[0, 'rgba(255, 120, 122, 0.26)'], [1, 'rgba(255, 120, 122, 0)']]), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  spill.position.set(sx, floor + 0.14, sz);
  spill.rotation.y = Math.atan2(site.fx, site.fz);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.8), new THREE.MeshBasicMaterial({ map: signTexture(), transparent: true, depthWrite: false, color: new THREE.Color(1.8, 1.8, 1.8) }));
  const [gx, gz] = fromGarage(site, 0, b + 0.12);
  sign.position.set(gx, top + 0.38, gz);
  sign.rotation.y = Math.atan2(site.fx, site.fz);
  group.add(spill, sign);
  for (const o of group.children as THREE.Mesh[]) {
    // the far cull goes by where the geometry is, not the mesh
    o.updateMatrix();
    o.geometry.applyMatrix4(o.matrix);
    o.position.set(0, 0, 0);
    o.quaternion.identity();
    farCull.add(o);
  }
  return group;
}
