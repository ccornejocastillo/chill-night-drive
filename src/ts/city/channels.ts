import * as THREE from 'three';
import { CHANNELS } from '../config';
import type { River } from '../types';
import { meshFromTriangles, ribbon, toPoints, wallQuads } from './geometry';

/**
 * Sunken channels (the Mapocho and the canals, docs/design.md §5.2). A top-down mask, 2 m per pixel,
 * marks where the ground is cut away; ground, parks and sidewalks discard their pixels over it.
 */
export class ChannelMask {
  private readonly texture: THREE.CanvasTexture;
  private readonly data: Uint8ClampedArray;

  constructor(rivers: River[]) {
    const { maskSize: n, extent } = CHANNELS;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = n;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('channels: no 2D context');
    const px = (2 * extent) / n;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, n, n);
    ctx.strokeStyle = '#fff';
    // butt caps: a round cap would open the ground past the end of the channel, over nothing
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';
    for (const [width, flat] of rivers) {
      ctx.lineWidth = Math.max(0.5, (width - CHANNELS.holeInset) / px);
      ctx.beginPath();
      for (let i = 0; i + 1 < flat.length; i += 2) {
        const x = (flat[i] + extent) / px;
        const z = (flat[i + 1] + extent) / px;
        if (i === 0) ctx.moveTo(x, z);
        else ctx.lineTo(x, z);
      }
      ctx.stroke();
    }
    this.data = ctx.getImageData(0, 0, n, n).data;
    this.texture = new THREE.CanvasTexture(canvas);
  }

  /** Whether the ground is cut away at (x, z). For placing props later (trees, lamps). */
  holeAt(x: number, z: number): boolean {
    const { maskSize: n, extent } = CHANNELS;
    const px = (2 * extent) / n;
    const i = Math.floor((x + extent) / px);
    const j = Math.floor((z + extent) / px);
    return i >= 0 && j >= 0 && i < n && j < n && this.data[(j * n + i) * 4] > 60;
  }

  /** Makes a material discard the pixels that fall over a channel. Returns the same material. */
  cut<M extends THREE.Material>(material: M): M {
    const extent = CHANNELS.extent.toFixed(1);
    material.onBeforeCompile = (shader) => {
      shader.uniforms.channelMask = { value: this.texture };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vChannelXZ;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvChannelXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
      // the canvas texture is flipped vertically on upload, hence 1 - v
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D channelMask;\nvarying vec2 vChannelXZ;')
        .replace(
          'void main() {',
          `void main() {\n  vec2 channelUv = (vChannelXZ + ${extent}) / (2.0 * ${extent});\n  if (texture2D(channelMask, vec2(channelUv.x, 1.0 - channelUv.y)).r > 0.5) discard;`,
        );
    };
    // the material may already be compiled (the ground is drawn before the city loads)
    material.needsUpdate = true;
    return material;
  }
}

/** The channels themselves: water down below, concrete walls and a light line at the water level. */
export function createChannels(rivers: River[], waterMaterial: THREE.Material): THREE.Group {
  const water: number[] = [];
  const walls: number[] = [];
  const line: number[] = [];
  for (const [w, flat, depth] of rivers) {
    const pts = toPoints(flat);
    const y = -depth + CHANNELS.waterAboveFloor;
    ribbon(pts, w, y, water);
    for (const side of [1, -1]) {
      wallQuads(pts, (side * w) / 2, 0, y - 0.2, walls);
      wallQuads(pts, side * (w / 2 - 0.02), y, y + 0.16, line);
    }
    // close both ends, so you never look past the channel into the void under the ground
    if (pts.length >= 2) {
      const n = pts.length;
      for (const [p, q] of [[pts[0], pts[1]], [pts[n - 1], pts[n - 2]]]) {
        const dir = new THREE.Vector2().subVectors(q, p).normalize();
        const a = new THREE.Vector2(p.x - dir.y * (w / 2), p.y + dir.x * (w / 2));
        const b = new THREE.Vector2(p.x + dir.y * (w / 2), p.y - dir.x * (w / 2));
        wallQuads([a, b], 0, 0, y - 0.2, walls);
      }
    }
  }
  const group = new THREE.Group();
  group.add(meshFromTriangles(water, waterMaterial));
  group.add(
    meshFromTriangles(
      walls,
      new THREE.MeshStandardMaterial({
        color: CHANNELS.wall,
        roughness: 0.95,
        emissive: CHANNELS.wallGlow,
        emissiveIntensity: 0.6,
        side: THREE.DoubleSide,
      }),
    ),
  );
  group.add(meshFromTriangles(line, new THREE.MeshBasicMaterial({ color: CHANNELS.waterLine, side: THREE.DoubleSide })));
  return group;
}
