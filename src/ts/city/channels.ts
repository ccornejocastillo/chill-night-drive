import * as THREE from 'three';
import { CHANNELS } from '../config';
import type { River } from '../types';
import { drape, groundOf } from './drape';
import { meshFromTriangles, ribbon, toPoints, wallQuads } from './geometry';
import { Terrain } from './terrain';
import { type MaskArea, TopDownMask } from './mask';

/**
 * Sunken channels (the Mapocho and the canals, docs/design.md §5.2). A top-down mask, about 2 m per pixel,
 * marks where the ground is cut away; ground, parks and sidewalks discard their pixels over it.
 */
export class ChannelMask {
  private readonly mask: TopDownMask;
  private readonly texture: THREE.CanvasTexture;

  constructor(
    rivers: River[],
    private readonly area: MaskArea,
  ) {
    // butt caps: a round cap would open the ground past the end of the channel, over nothing
    const lines = rivers.map(([width, flat]) => ({ width: width - CHANNELS.holeInset, flat }));
    this.mask = new TopDownMask(lines, area.size, area.extent, 'butt');
    this.texture = new THREE.CanvasTexture(this.mask.canvas);
  }

  /** Whether the ground is cut away at (x, z). */
  holeAt(x: number, z: number): boolean {
    return this.mask.at(x, z);
  }

  /** Makes a material discard the pixels that fall over a channel (after any shader changes it already has). Returns the same material. */
  cut<M extends THREE.Material>(material: M): M {
    const extent = this.area.extent.toFixed(1);
    const before = material.onBeforeCompile.bind(material);
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => `${key} cut`;
    material.onBeforeCompile = (shader, renderer) => {
      before(shader, renderer);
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
export function createChannels(rivers: River[], waterMaterial: THREE.Material, terrain = Terrain.flat): THREE.Group {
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
  // on a city with relief, the channel follows its banks down (the generator carves them level across)
  const ground = groundOf(terrain);
  const group = new THREE.Group();
  group.add(meshFromTriangles(drape(water, ground), waterMaterial));
  group.add(
    meshFromTriangles(
      drape(walls, ground),
      new THREE.MeshLambertMaterial({
        color: CHANNELS.wall,
        emissive: CHANNELS.wallGlow,
        emissiveIntensity: 0.6,
        side: THREE.DoubleSide,
      }),
    ),
  );
  group.add(meshFromTriangles(drape(line, ground), new THREE.MeshBasicMaterial({ color: CHANNELS.waterLine, side: THREE.DoubleSide })));
  return group;
}
