import * as THREE from 'three';
import { SHOPS, WET } from '../config';
import type { Ground } from '../city/surface';
import { Terrain } from '../city/terrain';
import type { Poi } from '../types';
import { seeded } from './random';
import { radialTexture } from './textures';
import { Streaks } from './wet';

/**
 * Neon signs where OSM has real shops (food, cafes, bars, pharmacies, banks, shops), docs/design.md
 * §5.2: a glowing box, vertical or horizontal along the shop front, with a soft pool of the same
 * color on the sidewalk below and a reflection on the wet road.
 */
export function createShopSigns(pois: Poi[], terrain: Ground = Terrain.flat): THREE.Group {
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
  const streaks = new Streaks(pois.length, WET.shops);
  pois.forEach(([x, z, a, kind], i) => {
    const vertical = random() < SHOPS.vertical;
    s.set(vertical ? 0.45 : 2.5 + random() * 3, vertical ? 2 + random() * 3 : 0.55, 0.2);
    const y = 3.6 + random() * 2.5;
    const ground = terrain.height(x, z);
    m.compose(p.set(x, ground + y, z), q.setFromAxisAngle(up, -a), s);
    signs.setMatrixAt(i, m);
    color.setHex(SHOPS.colors[kind] ?? 0xffffff).multiplyScalar(SHOPS.brightness);
    signs.setColorAt(i, color);
    glows.setMatrixAt(i, m.makeTranslation(x, ground + SHOPS.glow.height, z));
    glows.setColorAt(i, color);
    streaks.set(i, x, y, z, color, 99, ground);
  });
  signs.count = glows.count = pois.length;
  const group = new THREE.Group();
  streaks.commit(pois.length);
  group.add(signs, glows, streaks.mesh);
  return group;
}

/**
 * The reflections on the street of lit windows (their light is part of the facades): wide, soft streaks,
 * `gain` strong and `width` m wide, of windows whose middle is `height` m up.
 */
export function createWindowStreaks(
  windows: { x: number; z: number; out: [number, number]; light: THREE.Color }[],
  { gain, width, height }: { gain: number; width: number; height: number },
  ground: Ground,
): THREE.Mesh {
  const streaks = new Streaks(windows.length, gain, false, width);
  windows.forEach(({ x, z, out, light }, i) => streaks.set(i, x, height, z, light, Math.atan2(out[0], out[1]), ground.height(x + out[0], z + out[1])));
  streaks.commit(windows.length);
  return streaks.mesh;
}
