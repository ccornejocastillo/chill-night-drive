import * as THREE from 'three';
import { CHANNELS, TREES } from '../config';
import type { ChannelMask } from '../city/channels';
import { TopDownMask } from '../city/mask';
import type { CityData } from '../types';

/** Small seeded random generator (mulberry32), so the city looks the same on every visit. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const VERTEX = /* glsl */ `
attribute vec3 aOffset;
attribute vec2 aSize;
attribute vec3 aUv;
attribute float aTint;
varying vec2 vUv;
varying float vTint;
#include <fog_pars_vertex>
void main() {
  // cylindrical billboard: faces the camera, turning on Y only
  vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
  vec3 world = aOffset + right * (position.x * aSize.x) + vec3(0.0, position.y * aSize.y, 0.0);
  vUv = vec2(mix(aUv.x, aUv.y, uv.x), uv.y * aUv.z);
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
  #include <encodings_fragment>
  #include <fog_fragment>
}`;

/**
 * Real street trees from OSM (docs/design.md §5.3): painted sprites from `trees.webp`, one instanced
 * draw call. Species set the picture and the height; a trunk that lands on a carriageway or over a
 * channel is moved to the nearest free spot within a few meters, or dropped.
 */
export function createTrees(city: CityData, channels: ChannelMask): THREE.Mesh {
  const roads = new TopDownMask(
    city.roads.map(([width, flat]) => ({ width: width + TREES.roadMargin, flat })),
    CHANNELS.maskSize,
    CHANNELS.extent,
  );
  const blocked = (x: number, z: number) => roads.at(x, z) || channels.holeAt(x, z);
  const random = seeded(1234);
  const between = ([lo, hi]: [number, number]) => lo + random() * (hi - lo);

  const count = city.trees.length / 2;
  const offset = new Float32Array(count * 3);
  const size = new Float32Array(count * 2);
  const uv = new Float32Array(count * 3);
  const tint = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const kind = TREES.atlas[city.treeKind[i] ?? 4] ?? TREES.atlas[4];
    const h = kind.height * between(TREES.scale);
    const aspect = ((kind.u1 - kind.u0) * TREES.atlasAspect) / kind.v1;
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
    offset.set([x, 0, z], i * 3);
    size.set(ok ? [h * aspect, h] : [0, 0], i * 2);
    uv.set(flip ? [kind.u1, kind.u0, kind.v1] : [kind.u0, kind.u1, kind.v1], i * 3);
    tint[i] = between(TREES.tint);
  }

  const base = new THREE.PlaneGeometry(1, 1);
  base.translate(0, 0.5, 0);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = base.index;
  geometry.setAttribute('position', base.getAttribute('position'));
  geometry.setAttribute('uv', base.getAttribute('uv'));
  geometry.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offset, 3));
  geometry.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 2));
  geometry.setAttribute('aUv', new THREE.InstancedBufferAttribute(uv, 3));
  geometry.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 1));
  geometry.instanceCount = count;

  const map = new THREE.TextureLoader().load('assets/trees.webp');
  map.encoding = THREE.sRGBEncoding;
  map.anisotropy = 4;
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { map: { value: null } }]),
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    fog: true,
    side: THREE.DoubleSide,
  });
  material.uniforms.map.value = map;

  const mesh = new THREE.Mesh(geometry, material);
  // instances are spread over the whole city; the base quad's bounds would cull them wrongly
  mesh.frustumCulled = false;
  return mesh;
}
