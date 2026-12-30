import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RAILWAY } from '../config';
import type { Flat } from '../types';
import { painted } from './paint';
import type { Station } from './railwaySite';

// The mouths of the tunnel at both ends of the railway (docs/design.md §5.7): a concrete block set in the hill the
// generator raises there (gen/rails.ts, `HILL`), with an arch for the train. Inside it is black: there is no tunnel.

/** An end of the line: where, its height, and the way out of the tunnel (a unit vector). */
export interface Mouth {
  x: number;
  z: number;
  y: number;
  ox: number;
  oz: number;
}

/** Both ends of a line. */
export function mouths(line: Station[]): Mouth[] {
  const [a, b] = [line[0], line[line.length - 1]];
  return [
    { x: a.x, z: a.z, y: a.y, ox: a.ux, oz: a.uz },
    { x: b.x, z: b.z, y: b.y, ox: -b.ux, oz: -b.uz },
  ];
}

/** What a car bumps into, as polygons: the block's sides, and the dark a little way in. */
export function mouthWalls(m: Mouth): Flat[] {
  const { half, arch, deep, dark } = RAILWAY.portal;
  // (across to the right of who comes out, and in)
  const at = (a: number, d: number) => [m.x - m.oz * a - m.ox * d, m.z + m.ox * a - m.oz * d];
  const rect = (a0: number, a1: number, d0: number, d1: number) => [at(a0, d0), at(a1, d0), at(a1, d1), at(a0, d1)].flat();
  return [rect(-half, -arch, 0, deep), rect(arch, half, 0, deep), rect(-arch, arch, dark * 0.7, deep)];
}

/** The arch's outline, `more` m outside it. */
function outline(more = 0): THREE.Vector2[] {
  const { arch, spring } = RAILWAY.portal;
  const r = arch + more;
  const pts = [new THREE.Vector2(r, -1)];
  for (let i = 0; i <= 20; i++) pts.push(new THREE.Vector2(Math.cos((i * Math.PI) / 20) * r, spring + Math.sin((i * Math.PI) / 20) * r));
  pts.push(new THREE.Vector2(-r, -1));
  return pts;
}

/** A mouth, all of it in one geometry with its colors (one draw call). */
export function mouthGeometry(m: Mouth): THREE.BufferGeometry {
  const { half, high, deep, dark, stone, pale, soot } = RAILWAY.portal;
  const parts: THREE.BufferGeometry[] = [];
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: number) => parts.push(painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color));
  const cut = (shape: THREE.Shape, depth: number, z: number, color: number) => parts.push(painted(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }).translate(0, 0, z), color));
  // the front, with the arch cut out of it, and the ring of stone round the arch
  const front = new THREE.Shape([new THREE.Vector2(-half, -1), new THREE.Vector2(half, -1), new THREE.Vector2(half, high), new THREE.Vector2(-half, high)]);
  front.holes.push(new THREE.Path(outline()));
  cut(front, 0.7, -0.7, stone);
  const ring = new THREE.Shape(outline(0.42));
  ring.holes.push(new THREE.Path(outline()));
  cut(ring, 0.14, 0, pale);
  // the coping along the top, two buttresses, and the block behind
  box(half * 2 + 0.7, 0.4, 1.3, 0, high + 0.2, -0.45, pale);
  for (const s of [-1, 1]) {
    box(0.9, high + 1, 0.5, s * (half - 0.45), (high - 1) / 2, 0.2, pale);
    box(0.5, high + 1, deep, s * (half - 0.25), (high - 1) / 2, -deep / 2, stone);
  }
  box(half * 2, 0.4, deep, 0, high - 0.2, -deep / 2, stone);
  // the first meters inside, black with soot, and the dark
  const inside = outline();
  const tube: number[] = [];
  for (let i = 0; i + 1 < inside.length; i++) {
    const [a, b] = [inside[i], inside[i + 1]];
    tube.push(a.x, a.y, 0, a.x, a.y, -dark, b.x, b.y, 0, b.x, b.y, 0, a.x, a.y, -dark, b.x, b.y, -dark);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tube, 3));
  g.computeVertexNormals();
  parts.push(painted(g, soot));
  return mergeGeometries(parts).rotateY(Math.atan2(m.ox, m.oz)).translate(m.x, m.y, m.z);
}

/** The dark of a mouth: whatever is farther in does not show. */
export function darkGeometry(m: Mouth): THREE.BufferGeometry {
  return new THREE.ShapeGeometry(new THREE.Shape(outline(0.05))).translate(0, 0, -RAILWAY.portal.dark).rotateY(Math.atan2(m.ox, m.oz)).translate(m.x, m.y, m.z);
}
