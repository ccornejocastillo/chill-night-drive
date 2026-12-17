import * as THREE from 'three';
import type { Ground } from '../city/surface';
import { WELCOME } from '../config';
import type { Welcome } from '../types';
import { radialTexture } from './textures';

/**
 * The face of the sign, drawn on a canvas: "WELCOME TO" over "LOWLIGHT" in cyan, a red rule and a
 * line under it, on a dark panel (the game's look: cyan light, red accents). The page's font is
 * loaded by then, as the sign is built after the city data.
 */
function faceTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = Math.round((1024 * WELCOME.height) / WELCOME.width);
  const c = canvas.getContext('2d');
  if (c) {
    const w = canvas.width;
    const h = canvas.height;
    c.fillStyle = '#06101d';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#5ad8ff';
    c.lineWidth = 6;
    c.strokeRect(18, 18, w - 36, h - 36);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#a9e9ff';
    c.font = '600 44px "Space Grotesk", sans-serif';
    c.letterSpacing = '14px';
    c.fillText('WELCOME TO', w / 2 + 7, h * 0.26);
    c.fillStyle = '#e8fbff';
    c.font = '600 150px "Space Grotesk", sans-serif';
    c.letterSpacing = '22px';
    c.fillText('LOWLIGHT', w / 2 + 11, h * 0.54);
    c.fillStyle = '#ff4a5e';
    c.fillRect(w / 2 - 160, h * 0.73, 320, 6);
    c.fillStyle = '#7fb8d6';
    c.font = '400 34px "Space Grotesk", sans-serif';
    c.letterSpacing = '6px';
    c.fillText('DRIVE SLOW · ENJOY THE NIGHT', w / 2 + 3, h * 0.84);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * The welcome sign (docs/design.md §5.7): a lit panel on two posts beside the road ahead of the
 * start, facing the coming car, with a soft cyan pool on the ground under it. Returns its posts too,
 * for collisions.
 */
export function createWelcome([x, z, angle]: Welcome, ground: Ground): { group: THREE.Group; posts: number[] } {
  const group = new THREE.Group();
  const base = ground.height(x, z);
  group.position.set(x, base, z);
  // the panel's face (+z in the group) looks along `angle`
  group.rotation.y = Math.PI / 2 - angle;

  const { width, height, bottom, postInset } = WELCOME;
  const metal = new THREE.MeshLambertMaterial({ color: WELCOME.frame });
  const frame = new THREE.Mesh(new THREE.BoxGeometry(width + 0.3, height + 0.3, 0.25), metal);
  frame.position.set(0, bottom + height / 2, -0.14);
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ map: faceTexture(), color: new THREE.Color(1, 1, 1).multiplyScalar(WELCOME.brightness) }),
  );
  face.position.set(0, bottom + height / 2, 0);
  const postGeometry = new THREE.BoxGeometry(0.2, bottom + height, 0.2);
  // posts go a little into the ground, as the ground under the sign is not level
  const postDepth = 1;
  const posts: number[] = [];
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(postGeometry, metal);
    const px = side * (width / 2 - postInset);
    post.scale.y = (bottom + height + postDepth) / (bottom + height);
    post.position.set(px, (bottom + height - postDepth) / 2, -0.3);
    group.add(post);
    // the post's place in the world, for collisions
    const c = Math.cos(group.rotation.y);
    const s = Math.sin(group.rotation.y);
    posts.push(x + px * c, z - px * s);
  }
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(WELCOME.glow.size, WELCOME.glow.size).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: radialTexture([
        [0, WELCOME.glow.color],
        [1, 'rgba(90,216,255,0)'],
      ]),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  glow.position.set(0, 0.08, 1.5);
  group.add(frame, face, glow);
  return { group, posts };
}
