import * as THREE from 'three';
import { DISTANCE, MIRROR, SKY } from '../config';
import { seeded } from '../props/random';

// What the water and the glass towers mirror (docs/design.md §5.3): no second drawing of the scene,
// only two small pictures of the night made at load, always the same, each read once per pixel.
// The sky is the dome's own gradient, so it has no picture.

/** One of the city lights on the horizon, from the camera in the middle of their ring. */
export interface FarLight {
  x: number;
  y: number;
  z: number;
  color: [number, number, number];
  size: number;
}

/** The blanket of city lights on a ring around the camera, dense to the west, sparse toward the Andes. */
export function farLightList(): FarLight[] {
  const { candidates, ring, eastShare, maxHeight } = DISTANCE.lights;
  const random = seeded(99);
  const lights: FarLight[] = [];
  for (let i = 0; i < candidates; i++) {
    const th = random() * Math.PI * 2;
    // 0 due east, 1 due west (x points east)
    const west = (1 - Math.cos(th)) / 2;
    if (random() > eastShare + (1 - eastShare) * west * west) continue;
    const d = ring[0] + random() * (ring[1] - ring[0]);
    const y = Math.pow(random(), 3) * maxHeight + (random() < 0.1 ? random() * 40 : 0);
    // mostly sodium amber, some warm white, a few cool LEDs
    const k = random();
    const c = k < 0.6 ? [1, 0.62 + random() * 0.15, 0.3] : k < 0.88 ? [1, 0.88, 0.7] : [0.7, 0.85, 1];
    const b = 0.5 + random() * 0.8;
    lights.push({ x: Math.cos(th) * d, y, z: Math.sin(th) * d, color: [c[0] * b, c[1] * b, c[2] * b], size: 1.2 + Math.pow(random(), 4) * 3.2 });
  }
  return lights;
}

/** Which of `n` columns around the horizon a direction falls in: column 0 starts due east (+x), and they turn towards +z. */
export function columnOf(x: number, z: number, n: number): number {
  return Math.floor(((Math.atan2(z, x) / (Math.PI * 2) + 1) % 1) * n) % n;
}

/**
 * The lights of the horizon as the water smears them: `n` columns around it, RGBA bytes, each the
 * light of the lamps in it, spread a little to its sides. The brightest is 255.
 */
export function horizonColumns(n: number, lights = farLightList()): Uint8Array {
  const sum = new Float32Array(n * 3);
  const spread = [0.25, 0.7, 1, 0.7, 0.25];
  for (const { x, z, color, size } of lights) {
    const at = columnOf(x, z, n);
    spread.forEach((share, i) => {
      const k = (at + i - 2 + n) % n;
      for (let c = 0; c < 3; c++) sum[k * 3 + c] += color[c] * size * share;
    });
  }
  const max = sum.reduce((a, b) => Math.max(a, b), 1e-6);
  const out = new Uint8Array(n * 4);
  for (let k = 0; k < n; k++) out.set([0, 1, 2].map((c) => Math.round((sum[k * 3 + c] / max) * 255)).concat(255), k * 4);
  return out;
}

/**
 * A street of towers at night all around, as a glass wall opposite shows it: `w` columns around the
 * horizon by `h` rows from the horizon up (the sine of the elevation), RGBA bytes. Red, green and
 * blue are the light of windows, alpha how much of the sky shows (none behind a tower).
 */
export function towersAround(w: number, h: number): Uint8Array {
  const random = seeded(7);
  const out = new Uint8Array(w * h * 4);
  for (let k = 0; k < w * h; k++) out[k * 4 + 3] = 255;
  let x = 0;
  while (x < w) {
    const wide = Math.min(w - x, 9 + Math.floor(random() * 16));
    const tall = Math.floor(h * (0.2 + 0.55 * random() * random() + 0.1 * random()));
    const cool = random() < 0.7;
    for (let y = 0; y < tall; y++) {
      // whole floors are lit or dark, every third row is a slab between them
      const lit = random() < 0.45;
      for (let i = 0; i < wide; i++) {
        const k = (y * w + x + i) * 4;
        out[k + 3] = 0;
        if (y % 3 === 2 || i === 0 || !lit || random() < 0.35) continue;
        const b = 90 + random() * 165;
        out.set(cool ? [b * 0.72, b * 0.88, b] : [b, b * 0.8, b * 0.5], k);
      }
    }
    x += wide + (random() < 0.35 ? Math.floor(random() * 8) : 0);
  }
  return out;
}

/** The pictures as uniforms shared by every material that reads them (made the first time they are asked for). */
let pictures: { horizon: { value: THREE.DataTexture }; towers: { value: THREE.DataTexture } } | null = null;

export function mirrorUniforms() {
  if (pictures) return pictures;
  const picture = (data: Uint8Array, w: number, h: number) => {
    const t = new THREE.DataTexture(data, w, h);
    // round the horizon they repeat; no mipmaps, whose seam would show where the angle jumps
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return { value: t };
  };
  const { columns, towers } = MIRROR;
  return (pictures = { horizon: picture(horizonColumns(columns), columns, 1), towers: picture(towersAround(...towers), ...towers) });
}

/** Seconds, for the waves; the game sets it each frame. */
export const waves = { value: 0 };

const v3 = (c: readonly number[]) => `vec3(${c.map((x) => x.toFixed(3)).join(', ')})`;

/** GLSL: `nightSky(h)`, the sky at a height (the sine of the elevation, 0 at the horizon to 1). */
export const NIGHT_SKY = /* glsl */ `
vec3 nightSky(float h) {
  return mix(${v3(SKY.horizon)}, ${v3(SKY.zenith)}, pow(h, 0.45)) + ${v3(SKY.glow)} * exp(-h * 14.0);
}`;

/** GLSL: `around(d)`, where a direction falls round the horizon, 0–1 (see `columnOf`). */
export const AROUND = /* glsl */ `
float around(vec3 d) { return atan(d.z, d.x) * ${(1 / (Math.PI * 2)).toFixed(6)}; }`;
