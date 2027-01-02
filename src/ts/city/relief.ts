import * as THREE from 'three';
import { RELIEF } from '../config';

// The fine relief of the streets (docs/design.md §5.2): grains, bumps and cracks, in one small tile
// made at load. Almost all the light on the streets is drawn as additive sheets, not by three.js's
// lights, so a normal map on the asphalt would show next to nothing: each sheet reads this instead.

/** A repeatable random number in 0–1 for a point of a grid that repeats every `n` cells. */
function hash(x: number, y: number, n: number, seed: number): number {
  let h = Math.imul(((x % n) + n) % n, 374761393) + Math.imul(((y % n) + n) % n, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}

/** Smooth noise in 0–1 at (u, v), both 0–1, with `n` cells across the tile; it repeats at the tile's edges. */
function noise(u: number, v: number, n: number, seed: number): number {
  const [x, y] = [u * n, v * n];
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const [a, b] = [smooth(x - i), smooth(y - j)];
  const near = hash(i, j, n, seed) * (1 - a) + hash(i + 1, j, n, seed) * a;
  const far = hash(i, j + 1, n, seed) * (1 - a) + hash(i + 1, j + 1, n, seed) * a;
  return near * (1 - b) + far * b;
}

/**
 * The tile, `n` × `n` texels of RGBA: red and green are how the surface climbs along x and z, blue is
 * how light it is, all around a middle of 128, so from far away (where the texture averages out) the
 * street looks as it does without it.
 */
export function reliefTile(n: number): Uint8Array {
  const height = new Float32Array(n * n);
  const tone = new Float32Array(n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const [u, v] = [x / n, y / n];
      // worn and mended areas some 1.5 m across, blotches of 20 to 50 cm (what shows from the wheel, 6 m
      // away and more), then bumps and single grains, for the street under a lamp
      const wear = noise(u, v, 5, 1);
      const blotches = noise(u, v, 17, 2) + 0.7 * noise(u, v, 41, 8);
      const bumps = noise(u, v, n / 6, 3);
      const grain = hash(x, y, n, 4);
      // a crack runs where a smooth noise crosses its middle, only in some places, and its walk is bent by a finer one
      const line = Math.abs(noise(u, v, 5, 5) + 0.12 * noise(u, v, 40, 6) - 0.56);
      const crack = Math.max(0, 1 - line / 0.013) * Math.min(1, Math.max(0, (noise(u, v, 4, 7) - 0.5) * 8));
      const k = y * n + x;
      height[k] = 5 * blotches + 1.1 * bumps + 0.4 * grain - 1.6 * crack;
      tone[k] = 0.7 * wear + 0.65 * blotches + 0.35 * bumps + 0.3 * grain - 1.4 * crack;
    }
  const mean = tone.reduce((sum, t) => sum + t, 0) / tone.length;
  const out = new Uint8Array(n * n * 4);
  const byte = (t: number) => Math.round(128 + 127 * Math.max(-1, Math.min(1, t)));
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const at = (i: number, j: number) => height[((j + n) % n) * n + ((i + n) % n)];
      const k = y * n + x;
      out.set([byte((at(x + 1, y) - at(x - 1, y)) * 0.6), byte((at(x, y + 1) - at(x, y - 1)) * 0.6), byte(tone[k] - mean), 255], k * 4);
    }
  return out;
}

let uniform: { value: THREE.DataTexture } | null = null;

/** The tile as a uniform shared by every material that reads it (made the first time it is asked for). */
export function reliefUniform(): { value: THREE.DataTexture } {
  if (uniform) return uniform;
  const { texels } = RELIEF;
  const map = new THREE.DataTexture(reliefTile(texels), texels, texels);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  // far away it averages out to its middle, so nothing flickers there
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return (uniform = { value: map });
}

/** GLSL: `reliefAt(p)`, the street at p (world x, z): how it climbs along x and z, and how light it is, -1 to 1. One texture read. */
export const RELIEF_GLSL = /* glsl */ `
uniform sampler2D relief;
vec3 reliefAt(vec2 p) { return texture2D(relief, p / ${RELIEF.tile.toFixed(1)}).rgb * 2.0 - 1.0; }
`;

/** Makes a built-in material lighter and darker with the street's relief, by `gain`; it may be instanced. Returns the same material. */
export function toned<M extends THREE.Material>(material: M, gain: number): M {
  const before = material.onBeforeCompile.bind(material);
  // three.js tells programs apart by the text of this function, which is the same for any gain
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key} toned ${gain}`;
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    shader.uniforms.relief = reliefUniform();
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vReliefXZ;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vec4 reliefPos = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  reliefPos = instanceMatrix * reliefPos;
#endif
vReliefXZ = (modelMatrix * reliefPos).xz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vReliefXZ;\n${RELIEF_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\ndiffuseColor.rgb *= 1.0 + ${gain.toFixed(2)} * reliefAt(vReliefXZ).z;`);
  };
  return material;
}
