import * as THREE from 'three';
import { CROSSINGS } from '../config';
import { paint as roadPaint } from '../city/roads';
import type { Ground } from '../city/surface';
import { Terrain } from '../city/terrain';
import type { Crossing, Flat } from '../types';

/** Blue zebra-crossing sign: white triangle with a walking figure over stripes. */
function zebraSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d');
  if (c) {
    c.fillStyle = '#1f5fd1';
    c.fillRect(0, 0, 128, 128);
    c.strokeStyle = '#fff';
    c.lineWidth = 6;
    c.strokeRect(5, 5, 118, 118);
    c.fillStyle = '#fff';
    c.beginPath();
    c.moveTo(64, 14);
    c.lineTo(116, 110);
    c.lineTo(12, 110);
    c.closePath();
    c.fill();
    c.fillStyle = '#111';
    for (let i = 0; i < 4; i++) c.fillRect(30 + i * 18, 98, 10, 6);
    c.beginPath();
    c.arc(66, 46, 7, 0, Math.PI * 2);
    c.fill();
    c.lineWidth = 6;
    c.strokeStyle = '#111';
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(64, 56);
    c.lineTo(60, 76);
    c.lineTo(50, 92);
    c.moveTo(60, 76);
    c.lineTo(72, 92);
    c.moveTo(63, 60);
    c.lineTo(52, 70);
    c.moveTo(63, 60);
    c.lineTo(76, 68);
    c.stroke();
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Pedestrian crossings from OSM, painted the Chilean way (docs/design.md §5.3):
 * - signalized: two parallel lines, plus a stop line on the approach half (full width on one-way roads)
 * - zebra: stripes, plus a blue sign on each side
 * - marked without signals: the two lines only
 * Also returns the zebra sign posts, for collisions.
 */
export function createCrossings(crossings: Crossing[], terrain: Ground = Terrain.flat): { group: THREE.Group; posts: Flat } {
  const stripes: [number, number, number][] = [];
  const bars: [number, number, number, number, number][] = [];
  const signs: [number, number, number][] = [];
  for (const [x, z, a, w, type, oneway] of crossings) {
    // u runs along the road, n across it
    const ux = Math.cos(a);
    const uz = Math.sin(a);
    const at = (u: number, n: number): [number, number] => [x + ux * u - uz * n, z + uz * u + ux * n];
    if (type === 1) {
      for (let k = -w / 2 + 0.6; k < w / 2 - 0.3; k += 1.1) stripes.push([...at(0, k), a]);
      for (const side of [-1, 1]) signs.push([...at(0, side * (w / 2 + 0.9)), a]);
    } else {
      for (const u of [-1.6, 1.6]) bars.push([...at(u, 0), a, 0.3, w]);
      if (type === 0) {
        if (oneway) bars.push([...at(-3.8, 0), a, 0.55, w]);
        else {
          bars.push([...at(-3.8, w / 4), a, 0.55, w / 2]);
          bars.push([...at(3.8, -w / 4), a, 0.55, w / 2]);
        }
      }
    }
  }

  const group = new THREE.Group();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const y = CROSSINGS.height;
  const paint = roadPaint(CROSSINGS.color);
  // paint lies on the road: lifted to the ground and tilted with it
  const tilt = new THREE.Quaternion();
  const normal = new THREE.Vector3();
  const onGround = (x: number, z: number, a: number) => {
    p.set(x, terrain.height(x, z) + y, z);
    return q.setFromUnitVectors(up, normal.set(...terrain.normal(x, z))).multiply(tilt.setFromAxisAngle(up, -a));
  };

  const stripe = new THREE.PlaneGeometry(2.6, 0.55).rotateX(-Math.PI / 2);
  const zebra = new THREE.InstancedMesh(stripe, paint, Math.max(1, stripes.length));
  stripes.forEach(([sx, sz, a], i) => zebra.setMatrixAt(i, m.compose(p, onGround(sx, sz, a), sc.set(1, 1, 1))));
  zebra.count = stripes.length;

  const unit = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const lines = new THREE.InstancedMesh(unit, paint, Math.max(1, bars.length));
  bars.forEach(([bx, bz, a, thick, len], i) =>
    lines.setMatrixAt(i, m.compose(p, onGround(bx, bz, a), sc.set(thick, 1, len))),
  );
  lines.count = bars.length;

  const { sign } = CROSSINGS;
  const plateGeometry = new THREE.PlaneGeometry(sign.size, sign.size).translate(0, sign.height, 0);
  const postGeometry = new THREE.CylinderGeometry(0.035, 0.035, sign.height - sign.size / 2, 5).translate(
    0,
    (sign.height - sign.size / 2) / 2,
    0,
  );
  const plates = new THREE.InstancedMesh(
    plateGeometry,
    new THREE.MeshBasicMaterial({ map: zebraSignTexture(), side: THREE.DoubleSide, color: sign.tint }),
    Math.max(1, signs.length),
  );
  const posts = new THREE.InstancedMesh(
    postGeometry,
    new THREE.MeshStandardMaterial({ color: sign.post, metalness: 0.5, roughness: 0.5 }),
    Math.max(1, signs.length),
  );
  signs.forEach(([sx, sz, a], i) => {
    m.compose(p.set(sx, terrain.height(sx, sz), sz), q.setFromAxisAngle(up, -a + Math.PI / 2), sc.set(1, 1, 1));
    plates.setMatrixAt(i, m);
    posts.setMatrixAt(i, m);
  });
  plates.count = posts.count = signs.length;

  group.add(zebra, lines, plates, posts);
  return { group, posts: signs.flatMap(([x, z]) => [x, z]) };
}
