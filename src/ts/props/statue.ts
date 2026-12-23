import * as THREE from 'three';
import type { Ground } from '../city/surface';
import { STATUE } from '../config';
import type { Statue } from '../types';
import { radialTexture } from './textures';

/** A point of a tube's spine and its radius there. */
type Knot = [x: number, y: number, z: number, r: number];

/**
 * The long-necked dinosaur (a brontosaurus), modeled facing +x with its feet at y = 0: the tail
 * sweeping down to its tip, the hips, the back, the shoulders, the neck reaching forward and up at
 * about 40°, the head and the snout. Its radius along the way is the fourth number; the body is a
 * little narrower than it is tall (`BODY_WIDTH`). About 18 m long, its head 8 m up.
 */
const SPINE: Knot[] = [
  [-10.2, 1.3, 0, 0.08],
  [-8.4, 1.9, 0, 0.3],
  [-6.3, 2.7, 0, 0.62],
  [-4.2, 3.5, 0, 1.15],
  [-2.2, 4.0, 0, 1.75],
  [0, 4.15, 0, 2.0],
  [2.0, 3.95, 0, 1.75],
  [3.6, 4.4, 0, 1.0],
  [5.0, 5.6, 0, 0.66],
  [6.3, 6.8, 0, 0.52],
  [7.5, 7.7, 0, 0.46],
  [8.4, 8.0, 0, 0.6],
  [9.3, 7.75, 0, 0.42],
  [9.8, 7.55, 0, 0.12],
];
const BODY_WIDTH = 0.82;
/** The legs: where each meets the body (x, z), and its radius at the top and at the foot. */
const LEGS: [x: number, z: number][] = [
  [-2.0, 1.0],
  [-2.0, -1.0],
  [1.7, 1.05],
  [1.7, -1.05],
];
const LEG = { top: 0.7, ankle: 0.5, foot: 0.62, reach: 3.4 };

/**
 * Positions and triangles of a tube along `knots` (a smooth curve through them), `rings` × `sides`,
 * closed at both ends; `wide` stretches its cross-section sideways (under 1: narrower than tall).
 */
function tube(knots: Knot[], rings: number, sides: number, wide = 1): { pos: number[]; index: number[] } {
  // every spine here lies in a plane of constant z, so the curve carries (x, y, radius) instead
  const z0 = knots[0][2];
  const curve = new THREE.CatmullRomCurve3(knots.map(([x, y, , r]) => new THREE.Vector3(x, y, r)));
  const raw = curve.getPoints(rings - 1);
  const spine = raw.map((p) => new THREE.Vector3(p.x, p.y, z0));
  const radius = raw.map((p) => Math.max(0.02, p.z));
  const pos: number[] = [];
  const index: number[] = [];
  const t = new THREE.Vector3();
  const n = new THREE.Vector3();
  const b = new THREE.Vector3();
  const side = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i < rings; i++) {
    t.subVectors(spine[Math.min(rings - 1, i + 1)], spine[Math.max(0, i - 1)]).normalize();
    b.crossVectors(t, Math.abs(t.z) < 0.9 ? side : new THREE.Vector3(1, 0, 0)).normalize();
    n.crossVectors(b, t);
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const r = radius[i];
      pos.push(
        spine[i].x + r * (Math.cos(a) * n.x + Math.sin(a) * b.x * wide),
        spine[i].y + r * (Math.cos(a) * n.y + Math.sin(a) * b.y * wide),
        spine[i].z + r * (Math.cos(a) * n.z + Math.sin(a) * b.z * wide),
      );
    }
  }
  for (let i = 0; i + 1 < rings; i++)
    for (let j = 0; j < sides; j++) {
      const a = i * sides + j;
      const c = i * sides + ((j + 1) % sides);
      index.push(a, a + sides, c, c, a + sides, c + sides);
    }
  // the ends: a fan to the end of the spine
  for (const [ring, end, flip] of [
    [0, spine[0], true],
    [rings - 1, spine[rings - 1], false],
  ] as [number, THREE.Vector3, boolean][]) {
    const center = pos.length / 3;
    pos.push(end.x, end.y, end.z);
    for (let j = 0; j < sides; j++) {
      const a = ring * sides + j;
      const c = ring * sides + ((j + 1) % sides);
      index.push(...(flip ? [center, c, a] : [center, a, c]));
    }
  }
  return { pos, index };
}

/**
 * The dinosaur as one geometry, with its light baked into vertex colors: bronze, faintly lit by
 * the sky from above and by cyan uplights at the plinth's edge from below (`lights`, in the
 * model's frame), so the statue costs one draw and no lights.
 */
export function dinosaurGeometry(lights: THREE.Vector3[]): THREE.BufferGeometry {
  const parts = [tube(SPINE, 72, 18, BODY_WIDTH)];
  for (const [x, z] of LEGS)
    parts.push(
      tube(
        [
          [x, LEG.reach, z, LEG.top],
          [x, LEG.reach * 0.5, z, LEG.ankle * 1.08],
          [x, 0.45, z, LEG.ankle],
          [x, 0.02, z, LEG.foot],
        ],
        10,
        12,
      ),
    );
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
