import * as THREE from 'three';
import { TREES } from '../config';
import type { CityData, Flat } from '../types';
import { Terrain } from '../city/terrain';
import { farCull, tileOf } from '../city/tiles';
import { seeded } from './random';

/** The tallest a tree can be, for the bounds of each tile's trees. */
const MAX_HEIGHT = Math.max(...TREES.atlas.map((k) => k.height)) * TREES.scale[1];


const VERTEX = /* glsl */ `
attribute vec3 aOffset;
attribute vec2 aSize;
attribute vec4 aUv;
attribute float aTint;
varying vec2 vUv;
varying float vTint;
#include <fog_pars_vertex>
void main() {
  // cylindrical billboard: faces the camera, turning on Y only
  vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
  vec3 world = aOffset + right * (position.x * aSize.x) + vec3(0.0, position.y * aSize.y, 0.0);
  vUv = vec2(mix(aUv.x, aUv.y, uv.x), mix(aUv.z, aUv.w, uv.y));
  vTint = aTint;
  vec4 mvPosition = viewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D map;
varying vec2 vUv;
varying float vTint;
#include <fog_pars_fragment>
void main() {
  vec4 c = texture2D(map, vUv);
  if (c.a < 0.5) discard;
  gl_FragColor = vec4(c.rgb * vTint, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/**
 * Real street trees from OSM (docs/design.md §5.3): painted sprites from `trees.webp`, one instanced
 * draw call. Species set the picture and the height; a trunk that lands on a carriageway or over a
 * channel is moved to the nearest free spot within a few meters, or dropped. Also returns where the
 * trunks ended up, for collisions.
 */
export function createTrees(
  city: CityData,
  blocked: (x: number, z: number) => boolean,
  terrain = Terrain.flat,
): { mesh: THREE.Group; trunks: Flat } {
  const random = seeded(1234);
  const between = ([lo, hi]: [number, number]) => lo + random() * (hi - lo);

  const count = city.trees.length / 2;
  const offset = new Float32Array(count * 3);
  const size = new Float32Array(count * 2);
  const uv = new Float32Array(count * 4);
  const tint = new Float32Array(count);
  const trunks: Flat = [];
  for (let i = 0; i < count; i++) {
    const kind = TREES.atlas[city.treeKind[i] ?? 4] ?? TREES.atlas[4];
    const h = kind.height * between(TREES.scale);
    const aspect = ((kind.u1 - kind.u0) * TREES.atlasAspect) / (kind.v1 - kind.v0);
    let x = city.trees[i * 2];
    let z = city.trees[i * 2 + 1];
    let ok = !blocked(x, z);
    // search rings around the trunk for the nearest free spot
    for (let r = 1.5; !ok && r <= TREES.maxShift; r += 1.5) {
      for (let a = 0; a < 8 && !ok; a++) {
        const nx = x + Math.cos((a * Math.PI) / 4) * r;
        const nz = z + Math.sin((a * Math.PI) / 4) * r;
        if (!blocked(nx, nz)) [x, z, ok] = [nx, nz, true];
      }
    }
    const flip = random() < 0.5;
    if (ok) trunks.push(x, z);
    offset.set([x, terrain.height(x, z), z], i * 3);
    size.set(ok ? [h * aspect, h] : [0, 0], i * 2);
    uv.set(flip ? [kind.u1, kind.u0, kind.v0, kind.v1] : [kind.u0, kind.u1, kind.v0, kind.v1], i * 4);
    tint[i] = between(TREES.tint);
  }

  const base = new THREE.PlaneGeometry(1, 1);
  base.translate(0, 0.5, 0);
  const map = new THREE.TextureLoader().load('assets/trees.webp');
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { map: { value: null } }]),
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    fog: true,
    side: THREE.DoubleSide,
  });
  material.uniforms.map.value = map;

  // one instanced mesh per tile (tiles.ts), so only the trees near and in front of the camera are drawn
  const byTile = new Map<string, number[]>();
  for (let i = 0; i < count; i++) {
    const k = tileOf(offset[i * 3], offset[i * 3 + 2]);
    const list = byTile.get(k);
    if (list) list.push(i);
    else byTile.set(k, [i]);
  }
  const group = new THREE.Group();
  for (const ids of byTile.values()) {
    const pick = (src: Float32Array, n: number) => {
      const out = new Float32Array(ids.length * n);
      ids.forEach((i, j) => out.set(src.subarray(i * n, i * n + n), j * n));
      return out;
    };
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = base.index;
    geometry.setAttribute('position', base.getAttribute('position'));
    geometry.setAttribute('uv', base.getAttribute('uv'));
    const o = pick(offset, 3);
    geometry.setAttribute('aOffset', new THREE.InstancedBufferAttribute(o, 3));
    geometry.setAttribute('aSize', new THREE.InstancedBufferAttribute(pick(size, 2), 2));
    geometry.setAttribute('aUv', new THREE.InstancedBufferAttribute(pick(uv, 4), 4));
    geometry.setAttribute('aTint', new THREE.InstancedBufferAttribute(pick(tint, 1), 1));
    geometry.instanceCount = ids.length;
    // the base quad's bounds would cull the instances wrongly: a sphere around this tile's trees
    const center = new THREE.Vector3();
    for (let j = 0; j < ids.length; j++) center.x += o[j * 3] / ids.length;
    for (let j = 0; j < ids.length; j++) center.z += o[j * 3 + 2] / ids.length;
    let r = 0;
    let [low, high] = [Infinity, -Infinity];
    for (let j = 0; j < ids.length; j++) {
      r = Math.max(r, Math.hypot(o[j * 3] - center.x, o[j * 3 + 2] - center.z));
      [low, high] = [Math.min(low, o[j * 3 + 1]), Math.max(high, o[j * 3 + 1])];
    }
    center.y = (low + high + MAX_HEIGHT) / 2;
    geometry.boundingSphere = new THREE.Sphere(center, r + MAX_HEIGHT + (high - low) / 2);
    const mesh = new THREE.Mesh(geometry, material);
    farCull.add(mesh);
    group.add(mesh);
  }
  return { mesh: group, trunks };
}
