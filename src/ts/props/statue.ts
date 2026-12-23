import * as THREE from 'three';
import type { Ground } from '../city/surface';
import { STATUE } from '../config';
import type { Statue } from '../types';
import { radialTexture } from './textures';

/** A point of a tube's spine (the middle of its cross-section) and the cross-section's half height and half width there. */
type Knot = [x: number, y: number, z: number, high: number, wide: number];

/**
 * The brontosaurus, modeled facing +x with its feet at y = 0 and its right side towards +z, after
 * skeletal reconstructions: the hips are the highest point and the back slopes down to the
 * shoulders; the chest is deep, so the belly hangs well below the backbone; the neck is deep at its
 * base, rises at the shoulders and runs on straight at about 30°; the tail sweeps a little to one
 * side and ends in a thin whip. About 21 m long, its head 7.8 m up. Cross-sections are ovals,
 * taller than wide.
 */
export const BODY: Knot[] = [
  [-11.6, 2.55, 0.85, 0.06, 0.06],
  [-9.8, 2.9, 0.6, 0.16, 0.14],
  [-8.0, 3.3, 0.35, 0.32, 0.27],
  [-6.2, 3.75, 0.15, 0.56, 0.46],
  [-4.4, 4.05, 0, 0.96, 0.9],
  [-2.5, 4.0, 0, 1.55, 1.42],
  [-0.6, 3.75, 0, 1.85, 1.55],
  [1.2, 3.65, 0, 1.7, 1.45],
  [2.6, 3.95, 0, 1.15, 1.05],
  [3.9, 4.75, 0, 0.8, 0.62],
  [5.3, 5.7, 0.1, 0.6, 0.45],
  [6.7, 6.55, 0.35, 0.48, 0.36],
  [7.9, 7.2, 0.7, 0.4, 0.31],
  [8.8, 7.5, 1.05, 0.36, 0.28],
];
/** The head, at the end of the neck: tilted 25° down and turned 25° to its right. */
const HEAD = { pitch: -0.44, yaw: 0.44, knots: [[-0.1, 0.44, 0.36], [0.5, 0.47, 0.38], [1.0, 0.36, 0.3], [1.45, 0.22, 0.2], [1.62, 0.05, 0.05]] as [number, number, number][] };
/**
 * The legs, walking: where each starts (inside the body, at the height of its middle), how far its
 * foot is ahead (+) or behind, and its radius from the top down to the foot. Each leg starts thin
 * inside the body and is thickest at the thigh, where it comes out under the belly, so it never
 * shows through the flank. The hind legs are longer and thicker than the forelegs; the left hind leg
 * and the right foreleg are forward.
 */
export const LEGS: { x: number; y: number; z: number; stride: number; r: number[] }[] = [
  { x: -2.5, y: 4.0, z: -0.72, stride: 0.55, r: [0.55, 0.72, 0.57, 0.49, 0.6] },
  { x: -2.5, y: 4.0, z: 0.72, stride: -0.4, r: [0.55, 0.72, 0.57, 0.49, 0.6] },
  { x: 1.6, y: 3.7, z: 0.7, stride: 0.5, r: [0.45, 0.6, 0.51, 0.46, 0.55] },
  { x: 1.6, y: 3.7, z: -0.7, stride: -0.3, r: [0.45, 0.6, 0.51, 0.46, 0.55] },
];

/**
 * Positions and triangles of a tube along `knots` (a smooth curve through them, its oval
 * cross-section smoothly following theirs), `rings` × `sides`, closed at both ends. The ovals stand
 * upright: their height is along the world's up, square to the spine.
 */
function tube(knots: Knot[], rings: number, sides: number): { pos: number[]; index: number[] } {
  // the same index-uniform parameter on both curves keeps each size with its point
  const path = new THREE.CatmullRomCurve3(knots.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const size = new THREE.CatmullRomCurve3(knots.map(([, , , h, w]) => new THREE.Vector3(h, w, 0)));
  const spine: THREE.Vector3[] = [];
  const sizes: THREE.Vector3[] = [];
  for (let i = 0; i < rings; i++) {
    spine.push(path.getPoint(i / (rings - 1)));
    sizes.push(size.getPoint(i / (rings - 1)));
  }
  const pos: number[] = [];
  const index: number[] = [];
  const t = new THREE.Vector3();
  const up = new THREE.Vector3();
  const side = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < rings; i++) {
    t.subVectors(spine[Math.min(rings - 1, i + 1)], spine[Math.max(0, i - 1)]).normalize();
    // "up" across the spine: the world's up, less its part along the spine; on a steep stretch (a
    // leg) that is too short to trust, so the way the model faces stands in for it there, or the
    // rings would twist where the leg bends
    if (Math.abs(t.y) < 0.7) up.copy(worldUp).addScaledVector(t, -t.y);
    else up.set(1, 0, 0).addScaledVector(t, -t.x);
    up.normalize();
    side.crossVectors(t, up).normalize();
    const high = Math.max(0.02, sizes[i].x);
    const wide = Math.max(0.02, sizes[i].y);
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const c = Math.cos(a) * high;
      const s = Math.sin(a) * wide;
      pos.push(spine[i].x + up.x * c + side.x * s, spine[i].y + up.y * c + side.y * s, spine[i].z + up.z * c + side.z * s);
    }
  }
  for (let i = 0; i + 1 < rings; i++)
    for (let j = 0; j < sides; j++) {
      const a = i * sides + j;
      const c = i * sides + ((j + 1) % sides);
      index.push(a, c, a + sides, c, c + sides, a + sides);
    }
  // the ends: a fan to the end of the spine
  for (const [ring, end, flip] of [
    [0, spine[0], false],
    [rings - 1, spine[rings - 1], true],
  ] as [number, THREE.Vector3, boolean][]) {
    const center = pos.length / 3;
    pos.push(end.x, end.y, end.z);
    for (let j = 0; j < sides; j++) {
      const a = ring * sides + j;
      const c = ring * sides + ((j + 1) % sides);
      index.push(...(flip ? [center, a, c] : [center, c, a]));
    }
  }
  return { pos, index };
}

/** The head's knots: from the end of the neck, along the way the head points. */
function headKnots(): Knot[] {
  const [nx, ny, nz] = BODY[BODY.length - 1];
  const dir = new THREE.Vector3(Math.cos(HEAD.pitch) * Math.cos(HEAD.yaw), Math.sin(HEAD.pitch), Math.cos(HEAD.pitch) * Math.sin(HEAD.yaw));
  return HEAD.knots.map(([d, h, w]) => [nx + dir.x * d, ny + dir.y * d, nz + dir.z * d, h, w * 0.85]);
}

/** A leg's knots: from inside the body down to the foot, which is `stride` ahead. */
export function legKnots({ x, y, z, stride, r }: (typeof LEGS)[number]): Knot[] {
  const at = [0, 0.28, 0.55, 0.88, 1];
  const ys = [y, y * 0.72, y * 0.45, 0.5, 0.03];
  return at.map((f, i) => [x + stride * f, ys[i], z, r[i], r[i]]);
}

/**
 * The dinosaur as one geometry, with its light baked into vertex colors: bronze, faintly lit by
 * the sky from above and by cyan uplights at the plinth's edge from below (`lights`, in the
 * model's frame), so the statue costs one draw and no lights.
 */
export function dinosaurGeometry(lights: THREE.Vector3[]): THREE.BufferGeometry {
  const parts = [tube(BODY, 110, 20), tube(headKnots(), 14, 14), ...LEGS.map((leg) => tube(legKnots(leg), 14, 14))];
  const pos: number[] = [];
  const index: number[] = [];
  for (const p of parts) {
    const offset = pos.length / 3;
    pos.push(...p.pos);
    index.push(...p.index.map((i) => i + offset));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();

  const normals = geometry.getAttribute('normal');
  const colors: number[] = [];
  const [br, bg, bb] = STATUE.bronze;
  const { color, strength, falloff } = STATUE.uplights;
  const v = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const l = new THREE.Vector3();
  for (let i = 0; i < pos.length / 3; i++) {
    v.fromArray(pos, i * 3);
    nrm.fromBufferAttribute(normals, i);
    const sky = STATUE.sky * (0.5 + 0.5 * nrm.y);
    let up = 0;
    for (const light of lights) {
      l.subVectors(light, v);
      const d2 = l.lengthSq();
      up += (Math.max(0, nrm.dot(l.normalize())) * strength) / (1 + d2 / falloff);
    }
    colors.push(br * (sky + color[0] * up), bg * (sky + color[1] * up), bb * (sky + color[2] * up));
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}

/**
 * A statue on a roundabout's island (docs/design.md §5.3): the dinosaur on a round stone plinth with
 * a cyan light line round its top, uplit from the plinth's edge, and a soft cyan pool on the lawn.
 * It faces `angle` (along the ring's traffic, so it is seen side on from the nearest bridge). Returns the plinth too, for collisions.
 */
export function createStatue([x, z, angle]: Statue, ground: Ground): { group: THREE.Group; plinth: { x: number; z: number; radius: number } } {
  const group = new THREE.Group();
  group.position.set(x, ground.height(x, z), z);
  // the model faces +x; turned so +x points along `angle` (atan2(dz, dx))
  group.rotation.y = -angle;
  const { radius, height } = STATUE.plinth;

  // the plinth goes a little into the ground, as the lawn is not quite level
  const sink = 0.6;
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 1.04, height + sink, 48), new THREE.MeshLambertMaterial({ color: STATUE.plinth.color }));
  plinth.position.y = (height - sink) / 2;
  const line = new THREE.Mesh(new THREE.CylinderGeometry(radius + 0.02, radius + 0.02, 0.08, 48, 1, true), new THREE.MeshBasicMaterial({ color: STATUE.plinth.line }));
  line.position.y = height - 0.12;

  // the uplights sit on the plinth's top near its edge, between the legs and the ends
  const lights: THREE.Vector3[] = [];
  const fixtures = new THREE.Group();
  const fixture = new THREE.BoxGeometry(0.35, 0.12, 0.35);
  const lit = new THREE.MeshBasicMaterial({ color: STATUE.plinth.line });
  for (let i = 0; i < STATUE.uplights.count; i++) {
    const a = ((i + 0.5) / STATUE.uplights.count) * Math.PI * 2;
    const p = new THREE.Vector3(Math.cos(a) * (radius - 0.5), 0.1, Math.sin(a) * (radius - 0.5));
    lights.push(p.clone().divideScalar(STATUE.scale));
    const box = new THREE.Mesh(fixture, lit);
    box.position.set(p.x, height + 0.06, p.z);
    fixtures.add(box);
  }

  const dino = new THREE.Mesh(dinosaurGeometry(lights), new THREE.MeshBasicMaterial({ vertexColors: true }));
  dino.scale.setScalar(STATUE.scale);
  dino.position.y = height;

  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(STATUE.glow.size, STATUE.glow.size).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: radialTexture([
        [0, STATUE.glow.color],
        [1, 'rgba(90,216,255,0)'],
      ]),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  glow.position.y = 0.1;
  group.add(plinth, line, fixtures, dino, glow);
  return { group, plinth: { x, z, radius } };
}
