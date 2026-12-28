import * as THREE from 'three';
import { NEON, SHOPS, WET } from '../config';
import type { Ground } from '../city/surface';
import { Terrain } from '../city/terrain';
import type { Garland, NeonSign } from '../types';
import { radialTexture } from './textures';
import { Streaks } from './wet';

// The neon district's own lights (Phase C.5, docs/design.md §5.3): blade signs with a word written
// top to bottom, panels on the roofs, some of them failing now and then, and strings of bulbs hung
// across the narrow streets.

/**
 * One atlas cell per word: a dark panel with a tube border and the word in glowing white, so the
 * instance color tints it. Vertical cells for the blades (letters stacked), horizontal for the roofs.
 */
function wordAtlas(words: string[], vertical: boolean): THREE.CanvasTexture {
  const [cw, ch] = vertical ? NEON.cell.blade : NEON.cell.roof;
  const canvas = document.createElement('canvas');
  canvas.width = cw * Math.max(1, words.length);
  canvas.height = ch;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('neon: no 2D context');
  words.forEach((word, i) => {
    const x0 = i * cw;
    const pad = 6;
    g.fillStyle = NEON.panel;
    g.fillRect(x0, 0, cw, ch);
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = 5;
    g.shadowColor = '#fff';
    g.shadowBlur = 10;
    g.strokeRect(x0 + pad, pad, cw - 2 * pad, ch - 2 * pad);
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (vertical) {
      const letters = [...word];
      const step = Math.min((ch - 4 * pad) / letters.length, cw * 0.95);
      g.font = `bold ${Math.floor(step * 0.82)}px "Space Grotesk", sans-serif`;
      const top = ch / 2 - (step * letters.length) / 2 + step / 2;
      letters.forEach((l, k) => g.fillText(l, x0 + cw / 2, top + k * step));
    } else {
      let size = ch * 0.6;
      g.font = `bold ${size}px "Space Grotesk", sans-serif`;
      const w = g.measureText(word).width;
      if (w > cw - 6 * pad) size *= (cw - 6 * pad) / w;
      g.font = `bold ${Math.floor(size)}px "Space Grotesk", sans-serif`;
      g.fillText(word, x0 + cw / 2, ch / 2 + 2);
    }
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Signs of one kind: one instanced quad (two back to back for blades, so the word reads from both
 * sides), each instance pointing at its word's atlas cell. Failing signs dim for a moment now and
 * then, driven by `time` in the shader.
 */
class SignSet {
  readonly mesh: THREE.InstancedMesh;
  readonly time = { value: 0 };

  constructor(signs: NeonSign[], words: string[], vertical: boolean) {
    const texture = wordAtlas(words, vertical);
    const front = new THREE.PlaneGeometry(1, 1);
    const geometry = vertical ? mergeBackToBack(front) : front;
    const n = Math.max(1, signs.length);
    const cell = new Float32Array(n);
    const fail = new Float32Array(n);
    const material = new THREE.MeshBasicMaterial({ map: texture, side: THREE.FrontSide });
    const cells = words.length.toFixed(1);
    const time = this.time;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.time = time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aCell;\nattribute float aFail;\nuniform float time;\nvarying float vOn;')
        .replace(
          '#include <uv_vertex>',
          `#include <uv_vertex>
  vMapUv = vec2((uv.x + aCell) / ${cells}, uv.y);
  vOn = 1.0;
  if (aFail > 0.0) {
    // a failing sign: off for a beat now and then, with a quick stutter
    float t = time * 7.0 + aFail * 131.0;
    float n = fract(sin(floor(t) * 12.9898 + aFail * 78.233) * 43758.5453);
    vOn = n < 0.14 ? 0.08 : (n < 0.22 ? 0.55 + 0.45 * step(0.5, fract(t * 4.0)) : 1.0);
  }`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vOn;')
        .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= vOn;');
    };
    this.mesh = new THREE.InstancedMesh(geometry, material, n);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const color = new THREE.Color();
    signs.forEach(([x, z, a, y, w, h, word, c, , flicker], i) => {
      m.compose(p.set(x, y, z), q.setFromAxisAngle(up, -a), s.set(w, h, 1));
      this.mesh.setMatrixAt(i, m);
      this.mesh.setColorAt(i, color.setHex(SHOPS.colors[c] ?? 0xffffff).multiplyScalar(NEON.brightness));
      cell[i] = Math.max(0, words.indexOf(word));
      fail[i] = flicker ? 0.1 + (i % 97) / 100 : 0;
    });
    geometry.setAttribute('aCell', new THREE.InstancedBufferAttribute(cell, 1));
    geometry.setAttribute('aFail', new THREE.InstancedBufferAttribute(fail, 1));
    this.mesh.count = signs.length;
  }
}

/** A plane and the same plane turned around, so it shows its (unmirrored) face from both sides. */
function mergeBackToBack(front: THREE.PlaneGeometry): THREE.BufferGeometry {
  const back = front.clone().rotateY(Math.PI);
  const out = new THREE.BufferGeometry();
  const pos: number[] = [];
  const uv: number[] = [];
  for (const g of [front, back]) {
    const flat = g.toNonIndexed();
    pos.push(...Array.from(flat.getAttribute('position').array));
    uv.push(...Array.from(flat.getAttribute('uv').array));
  }
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return out;
}

/** Bulbs along each garland (a sagging curve between two facades) and the wire they hang from. */
function garlandMeshes(garlands: Garland[]): THREE.Object3D[] {
  const wire: number[] = [];
  const bulbs: number[] = [];
  const colors: number[] = [];
  const c = new THREE.Color();
  garlands.forEach(([x0, z0, x1, z1, y], gi) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(2, Math.round(len / NEON.garland.spacing));
    const at = (t: number): [number, number, number] => [x0 + (x1 - x0) * t, y - NEON.garland.sag * 4 * t * (1 - t), z0 + (z1 - z0) * t];
    for (let k = 0; k < 12; k++) wire.push(...at(k / 12), ...at((k + 1) / 12));
    for (let k = 1; k < n; k++) {
      const [bx, by, bz] = at(k / n);
      bulbs.push(bx, by - 0.12, bz);
      // mostly warm, a colored bulb now and then
      const pick = (gi * 31 + k * 7) % 10;
      c.setHex(pick < 7 ? NEON.garland.warm : SHOPS.colors[pick % SHOPS.colors.length]);
      colors.push(c.r, c.g, c.b);
    }
  });
  const wires = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(wire, 3)),
    new THREE.LineBasicMaterial({ color: NEON.garland.wire }),
  );
  const points = new THREE.BufferGeometry();
  points.setAttribute('position', new THREE.Float32BufferAttribute(bulbs, 3));
  points.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const lights = new THREE.Points(
    points,
    new THREE.PointsMaterial({
      size: NEON.garland.size,
      map: radialTexture([
        [0, 'rgba(255,255,255,1)'],
        [0.25, 'rgba(255,255,255,0.8)'],
        [1, 'rgba(255,255,255,0)'],
      ]),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  return [wires, lights];
}

/** The neon district's signs and garlands, with their pools of light and wet-road streaks. */
export class NeonLights {
  readonly group = new THREE.Group();
  private readonly sets: SignSet[] = [];

  constructor(signsOnGround: NeonSign[], garlandsOnGround: Garland[], terrain: Ground = Terrain.flat, sidewalk: Ground = terrain) {
    // heights in city.json are above the ground (docs/design.md §4.6): lift them onto it
    const signs = signsOnGround.map((s): NeonSign => {
      const lifted: NeonSign = [...s];
      lifted[3] += terrain.height(s[0], s[1]);
      return lifted;
    });
    const garlands = garlandsOnGround.map((g): Garland => {
      const lifted: Garland = [...g];
      lifted[4] += terrain.height((g[0] + g[2]) / 2, (g[1] + g[3]) / 2);
      return lifted;
    });
    const blades = signs.filter((s) => s[8] === 0);
    const roofs = signs.filter((s) => s[8] === 1);
    for (const [list, vertical] of [
      [blades, true],
      [roofs, false],
    ] as [NeonSign[], boolean][]) {
      if (!list.length) continue;
      const words = [...new Set(list.map((s) => s[6]))].sort();
      const set = new SignSet(list, words, vertical);
      this.sets.push(set);
      this.group.add(set.mesh);
    }
    // blades light the sidewalk under them and streak the wet road, as shop signs do
    if (blades.length) {
      const pools = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(SHOPS.glow.size, SHOPS.glow.size).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({
          map: radialTexture([
            [0, SHOPS.glow.inner],
            [1, 'rgba(255,255,255,0)'],
          ]),
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
        blades.length,
      );
      const streaks = new Streaks(blades.length, WET.shops);
      const m = new THREE.Matrix4();
      const color = new THREE.Color();
      blades.forEach(([x, z, , y, , , , c], i) => {
        color.setHex(SHOPS.colors[c] ?? 0xffffff).multiplyScalar(NEON.brightness);
        const ground = sidewalk.height(x, z);
        pools.setMatrixAt(i, m.makeTranslation(x, ground + SHOPS.glow.height, z));
        pools.setColorAt(i, color);
        streaks.set(i, x, y - ground, z, color, 99, ground);
      });
      streaks.commit(blades.length);
      this.group.add(pools, streaks.mesh);
    }
    if (garlands.length) this.group.add(...garlandMeshes(garlands));
  }

  /** Advances the failing signs (seconds). */
  update(seconds: number) {
    for (const s of this.sets) s.time.value = seconds;
  }
}
