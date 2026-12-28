import { WET } from '../config';

/**
 * How wet the streets are, 0 (damp) to 1 (soaked): one uniform shared by everything that reflects on
 * them (the asphalt's sheen and the streaks of the lights). The weather sets it each frame.
 */
export const wetness = { value: 0 };

const f = (v: number) => v.toFixed(3);
const range = ([damp, soaked]: readonly [number, number]) => `mix(${f(damp)}, ${f(soaked)}, wetness)`;

/**
 * GLSL for a fragment shader: `gloss(p)` and `shine(p)`, how strongly the street at p (world x, z)
 * reflects a light and the sky. On a soaked street the water gathers in puddles, which stay put in the world.
 */
export const WETNESS = /* glsl */ `
uniform float wetness;
float wetHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wetNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wetHash(i), wetHash(i + vec2(1.0, 0.0)), f.x), mix(wetHash(i + vec2(0.0, 1.0)), wetHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float puddle(vec2 p) {
  if (wetness <= 0.0) return 1.0;
  vec2 q = p / ${f(WET.puddles.size)};
  float n = 0.7 * wetNoise(q) + 0.3 * wetNoise(q * 2.7 + 5.3);
  // they grow as the street gets wetter
  return 1.0 + ${f(WET.puddles.gain)} * wetness * smoothstep(0.72 - 0.2 * wetness, 0.8 - 0.2 * wetness, n);
}
float gloss(vec2 p) { return ${range(WET.gloss)} * puddle(p); }
float shine(vec2 p) { return ${range(WET.shine)} * puddle(p); }
`;
