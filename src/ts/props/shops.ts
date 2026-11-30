import * as THREE from 'three';
import { SHOPS } from '../config';
import type { Poi } from '../types';
import { seeded } from './random';
import { radialTexture } from './textures';

/**
 * Neon signs where OSM has real shops (food, cafes, bars, pharmacies, banks, shops), docs/design.md
 * §5.2: a glowing box, vertical or horizontal along the shop front, with a soft pool of the same
 * color on the sidewalk below.
 */
export function createShopSigns(pois: Poi[]): THREE.Group {
  const n = Math.max(1, pois.length);
  const signs = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
  const glowGeometry = new THREE.PlaneGeometry(SHOPS.glow.size, SHOPS.glow.size).rotateX(-Math.PI / 2);
  const glows = new THREE.InstancedMesh(
    glowGeometry,
    new THREE.MeshBasicMaterial({
      map: radialTexture([
        [0, SHOPS.glow.inner],
        [1, 'rgba(255,255,255,0)'],
      ]),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
    n,
  );
  const random = seeded(777);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const color = new THREE.Color();
  pois.forEach(([x, z, a, kind], i) => {
    const vertical = random() < SHOPS.vertical;
    s.set(vertical ? 0.45 : 2.5 + random() * 3, vertical ? 2 + random() * 3 : 0.55, 0.2);
    m.compose(p.set(x, 3.6 + random() * 2.5, z), q.setFromAxisAngle(up, -a), s);
    signs.setMatrixAt(i, m);
    color.setHex(SHOPS.colors[kind] ?? 0xffffff).multiplyScalar(SHOPS.brightness);
    signs.setColorAt(i, color);
    glows.setMatrixAt(i, m.makeTranslation(x, SHOPS.glow.height, z));
    glows.setColorAt(i, color);
  });
  signs.count = glows.count = pois.length;
  const group = new THREE.Group();
  group.add(signs, glows);
  return group;
}
