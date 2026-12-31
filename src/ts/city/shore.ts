import * as THREE from 'three';
import { RELIEF, SHORE, STREETSCAPE } from '../config';
import { seeded } from '../props/random';
import type { Flat } from '../types';
import type { Ground } from './surface';
import { type Stone, stoneMeshes } from './stones';

// The shore of an island (docs/design.md §5.2): a strip of sand all along the sea, or of rock where the ground is
// steep. It is wherever the land is low, so it follows the water by itself, wider where the coast is flatter; the
// terrain's shader paints it (SHORE_GLSL), and what grows asks `shoreAt`. Both must say the same.

const f = (v: number) => v.toFixed(4);

/** How high the sand goes up at (x, z), in meters over the sea: it wanders along the coast. */
export function shoreTop(x: number, z: number): number {
  return SHORE.top + SHORE.wander * (Math.sin(x * 0.043 + Math.sin(z * 0.031) * 1.7) * 0.6 + Math.sin(z * 0.087 - x * 0.061) * 0.4);
}

/** How much of the ground at (x, z), `y` m over the sea, is shore: 0 none, 1 all. */
export function shoreAt(x: number, z: number, y: number): number {
  const t = Math.max(0, Math.min(1, (shoreTop(x, z) - y) / SHORE.fade + 0.5));
  return t * t * (3 - 2 * t);
}

/** GLSL: `shoreAt(p, y)`, the same; `shorePaint(p, y, up)`, its color: dry sand, grayer up a beach, darker where the sea has wet it, foam at its edge, and rock where the ground's normal goes less than `SHORE.steep` up. Needs RELIEF_GLSL. */
export const SHORE_GLSL = /* glsl */ `
float shoreAt(vec2 p, float y) {
  float top = ${f(SHORE.top)} + ${f(SHORE.wander)} * (sin(p.x * 0.043 + sin(p.y * 0.031) * 1.7) * 0.6 + sin(p.y * 0.087 - p.x * 0.061) * 0.4);
  float t = clamp((top - y) / ${f(SHORE.fade)} + 0.5, 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}
vec3 shorePaint(vec2 p, float y, float up) {
  // (blurred: sand has the relief's blotches and none of its cracks)
  float grain = texture2D(relief, p / ${RELIEF.tile.toFixed(1)}, 3.0).b * 2.0 - 1.0;
  float ripple = reliefAt(p * 0.21).z;
  vec3 sand = mix(${vec(SHORE.sand)}, ${vec(SHORE.high)}, smoothstep(${f(SHORE.highFrom[0])}, ${f(SHORE.highFrom[1])}, y)) * (1.0 + 0.3 * grain + 0.2 * ripple);
  sand = mix(sand, ${vec(SHORE.wet)}, 1.0 - smoothstep(${f(SHORE.wetTo[0])}, ${f(SHORE.wetTo[1])}, y + 0.12 * ripple));
  sand = mix(sand, ${vec(SHORE.foam)}, (1.0 - smoothstep(0.0, ${f(SHORE.foamTo)}, abs(y - ${f(STREETSCAPE.water.height + 0.09)} - 0.08 * ripple))) * (0.45 + 0.35 * grain));
  vec3 rock = ${vec(SHORE.rock)} * (1.0 + 0.7 * grain + 0.4 * ripple);
  return mix(rock, sand, smoothstep(${f(SHORE.steep[0])}, ${f(SHORE.steep[1])}, up));
}
`;

function vec(color: number): string {
  const c = new THREE.Color(color);
  return `vec3(${f(c.r)}, ${f(c.g)}, ${f(c.b)})`;
}

/** The points of a grid (`cols` × `rows`, every `cell` m from (`x0`, `z0`)) within `reach` m of any point of the `lines`, as indexes. */
export function gridNear({ cols, rows, cell, x0, z0 }: { cols: number; rows: number; cell: number; x0: number; z0: number }, lines: Flat[], reach: number): Set<number> {
  const out = new Set<number>();
  for (const line of lines)
    for (let i = 0; i + 1 < line.length; i += 2) {
      const [x, z] = [(line[i] - x0) / cell, (line[i + 1] - z0) / cell];
      const d = reach / cell;
      for (let r = Math.max(0, Math.ceil(z - d)); r <= Math.min(rows - 1, z + d); r++)
        for (let c = Math.max(0, Math.ceil(x - d)); c <= Math.min(cols - 1, x + d); c++) if (Math.hypot(c - x, r - z) <= d) out.add(r * cols + c);
    }
  return out;
}

/** Stones along the coast, `coast` its outlines: a few on the sand, many where it is steep. None where it is `taken`. */
export function shoreStones(coast: Flat[], land: Ground, taken: (x: number, z: number) => boolean): Stone[] {
  const { every, spread, size, rocky } = SHORE.stones;
  const random = seeded(53);
  const out: Stone[] = [];
  for (const ring of coast)
    for (let i = 0; i + 3 < ring.length; i += 2) {
      const [ax, az, bx, bz] = ring.slice(i, i + 4);
      const l = Math.hypot(bx - ax, bz - az);
      for (let s = random() * every; s < l; s += every * (0.5 + random())) {
        // (in heaps, with bare sand between)
        const [t, aside, pick, keep] = [s / l, (random() - 0.5) * spread, random(), random()];
        const x = ax + (bx - ax) * t - ((bz - az) / l) * aside;
        const z = az + (bz - az) * t + ((bx - ax) / l) * aside;
        const y = land.height(x, z);
        const steep = land.normal(x, z)[1] < SHORE.steep[1];
        const heap = 0.5 + 0.5 * Math.sin(x * 0.07 + Math.sin(z * 0.05) * 2);
        if (y < -0.6 || y > 3 || keep > (steep ? 1 : heap ** 3 * 0.55) || taken(x, z)) continue;
        const s1 = size[0] + (size[1] - size[0]) * pick ** (steep ? 1.4 : 3);
        out.push({ x, y: y + s1 * 0.1, z, size: s1 * (steep ? rocky : 1), pick });
      }
    }
  return out;
}

export function createShoreStones(coast: Flat[], land: Ground, taken: (x: number, z: number) => boolean): THREE.Group {
  return new THREE.Group().add(...stoneMeshes(shoreStones(coast, land, taken), SHORE.stones.color, SHORE.stones.far));
}
