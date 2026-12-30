import * as THREE from 'three';
import { HEADLIGHTS, RELIEF, ROADS, VEHICLES, type VehicleSpec } from '../config';
import { RELIEF_GLSL, reliefUniform } from '../city/relief';
import { wetness } from '../city/wetness';
import { SIDEWALK_REACH, type Surface } from '../city/surface';

// The car's headlights (docs/design.md §5.3): no real light, only a fan-shaped sheet of additive
// light lying on the street ahead of the car. Its rays start at the car's nose, and every point of
// them takes the height of what is under it, so the light climbs and dips with the road.

/** Distances of the sheet's rows from the car's nose, meters: closer together near the car. */
export function rowDistances(): number[] {
  const { rows, near, range } = HEADLIGHTS;
  return Array.from({ length: rows }, (_, i) => near + (range - near) * (i / (rows - 1)) ** 1.5);
}

/**
 * How much of the light gets to each point of one ray (1 all, 0 none), from the street's height at
 * each of its points, `dist` meters along it. Where the ground drops or rises steeper than
 * `HEADLIGHTS.steep` (a bridge's edge, a sea wall, a cutting) the ray ends: the light does not pour
 * down the side of a bridge. From there on `heights` is rewritten to go straight on at the street's
 * own grade, and the first point past the edge is still lit: the sheet then reaches the edge whole and
 * fades out beyond it, behind the railing. (Points left on the ground below dragged the sheet under
 * the road between them, and its edge showed as teeth.) `out[at + i * stride]` gets the result for point i.
 */
export function rayReach(heights: number[], dist: readonly number[], out: Float32Array, at = 0, stride = 1) {
  let end = heights.length;
  for (let i = 1; i < heights.length; i++)
    if (Math.abs(heights[i] - heights[i - 1]) > HEADLIGHTS.steep * (dist[i] - dist[i - 1]) + HEADLIGHTS.curb) {
      end = i;
      break;
    }
  const last = end - 1;
  const grade = last > 0 ? (heights[last] - heights[last - 1]) / (dist[last] - dist[last - 1]) : 0;
  for (let i = 0; i < heights.length; i++) {
    if (i >= end) heights[i] = heights[last] + grade * (dist[i] - dist[last]);
    out[at + i * stride] = i <= end ? 1 : 0;
  }
}

const VERTEX = /* glsl */ `
attribute vec2 aBeam;
attribute float aLit;
varying vec2 vBeam;
varying vec3 vWorld;
varying float vLit;
#include <fog_pars_vertex>
void main() {
  vBeam = aBeam;
  vLit = aLit;
  vWorld = position;
  // the positions are already in the world: the sheet is laid on the street every frame
  vec4 mvPosition = viewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAGMENT = /* glsl */ `
${RELIEF_GLSL}
uniform float wetness;
uniform vec2 nose;
uniform vec3 color;
uniform float gain;
uniform float range;
uniform float lampSide;
uniform vec2 spread;
varying vec2 vBeam;
varying vec3 vWorld;
varying float vLit;
uniform vec4 floorAt;
uniform vec3 floorSize;
#include <fog_pars_fragment>
/** One lamp's light at s meters to the side of its axis, d meters ahead: a bright core in a wide, dim skirt. */
float lamp(float s, float d) {
  float w = spread.x + spread.y * d;
  float x = s / w;
  return exp(-x * x * 2.0) + 0.3 * exp(-x * x * 0.55);
}
void main() {
  float s = vBeam.x;
  float d = vBeam.y;
  float beam = lamp(s - lampSide, d) + lamp(s + lampSide, d);
  // it comes up over the first meters, weakens with the distance and is gone at the end of its range
  beam *= smoothstep(0.0, 5.0, d) / (1.0 + d * d / 260.0) * (1.0 - smoothstep(0.45, 1.0, d / range));
  // the light skims the street, so its relief shows: what climbs away from the car faces the lamps;
  // it stays put in the world, and averages out far away
  // (it is read where the street itself is seen, under the sheet: read on the sheet, it slid over the street as the car moved)
  vec2 at = vWorld.xz + (vWorld.xz - cameraPosition.xz) * ${(HEADLIGHTS.height - ROADS.height).toFixed(2)} / max(cameraPosition.y - vWorld.y, 0.3);
  vec3 street = reliefAt(at);
  // a smooth floor has none
  vec2 q = at - floorAt.xy;
  float u = abs(q.x * floorAt.w - q.y * floorAt.z);
  float v = dot(q, floorAt.zw);
  street *= clamp(max(u - floorSize.x, max(floorSize.y - v, v - floorSize.z)) * 4.0, 0.0, 1.0);
  float face = 1.0 + (dot(street.xy, normalize(at - nose)) * ${RELIEF.headlights.slope.toFixed(2)} + street.z * ${RELIEF.headlights.tone.toFixed(2)}) * mix(1.0, ${RELIEF.soaked.toFixed(2)}, wetness);
  gl_FragColor = vec4(color * gain * beam * max(face, 0.0) * vLit, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // additive: the fog fades the light to nothing, not to the fog color (FogExp2)
  #ifdef FOG_EXP2
    gl_FragColor.rgb *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  #endif
}`;

/** The light of the car's headlights on the street ahead: one additive draw, laid on the street each time the car moves. */
export class Headlights {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly dist = rowDistances();
  private readonly position: THREE.BufferAttribute;
  private readonly lit: THREE.BufferAttribute;
  private readonly heights: number[] = [];
  /** From the vehicle's middle to its lamps, meters. */
  private nose = 0;
  /** The smooth floors (`smooth`): middle, way (a unit vector), half width, and from where to where. */
  private readonly floors: number[][] = [];
  /** Where the sheet was last laid: x, z, heading and the level of the car. */
  private laid = [NaN, NaN, NaN, NaN];

  constructor(private readonly surface: Surface) {
    const { rows, columns, halfWidth, flare, range } = HEADLIGHTS;
    const n = rows * columns;
    const beam = new Float32Array(n * 2);
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < columns; j++) {
        const u = (j / (columns - 1)) * 2 - 1;
        beam.set([u * (halfWidth + flare * this.dist[i]), this.dist[i]], (i * columns + j) * 2);
      }
    const index: number[] = [];
    for (let i = 0; i + 1 < rows; i++)
      for (let j = 0; j + 1 < columns; j++) {
        const a = i * columns + j;
        const b = a + columns;
        // counterclockwise from above (j grows to the right of travel, i ahead)
        index.push(a, a + 1, b, a + 1, b + 1, b);
      }
    const geometry = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.lit = new THREE.BufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage);
    geometry.setIndex(index);
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('aBeam', new THREE.BufferAttribute(beam, 2));
    geometry.setAttribute('aLit', this.lit);
    const material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          nose: { value: new THREE.Vector2() },
          color: { value: new THREE.Vector3(...HEADLIGHTS.color) },
          gain: { value: 0 },
          range: { value: range },
          lampSide: { value: 0 },
          spread: { value: new THREE.Vector2(...HEADLIGHTS.spread) },
          floorAt: { value: new THREE.Vector4(0, 0, 0, 1) },
          floorSize: { value: new THREE.Vector3(-1, 1, -1) },
        },
      ]),
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      fog: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    // shared, not copied
    material.uniforms.relief = reliefUniform();
    material.uniforms.wetness = wetness;
    this.mesh = new THREE.Mesh(geometry, material);
    // it is always right ahead of the camera, and its bounds change every frame
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.fit(VEHICLES.car);
  }

  /** The lamps of the vehicle the player drives now. */
  fit({ lamps }: VehicleSpec) {
    const { gain, lampSide } = this.mesh.material.uniforms;
    gain.value = lamps.gain;
    lampSide.value = lamps.side;
    this.nose = lamps.nose;
    this.laid = [NaN, NaN, NaN, NaN];
  }

  /** A smooth floor, which shows none of the street's relief: its middle, the way it faces (a unit vector), half its width, and from where to where it goes that way. */
  smooth(x: number, z: number, fx: number, fz: number, half: number, from: number, to: number) {
    this.floors.push([x, z, fx, fz, half, from, to]);
  }

  /**
   * Lays the light ahead of a car at (x, z) facing `heading`; `level` is the height of the surface
   * under it (NaN if not known yet), which tells a deck from the street below it.
   */
  update(x: number, z: number, heading: number, level: number) {
    const [lx, lz, lh, ll] = this.laid;
    if (x === lx && z === lz && heading === lh && Object.is(level, ll)) return;
    this.laid = [x, z, heading, level];
    // the smooth floor nearest to the car, if there is any
    const far = ([fx, fz, ux, uz, , from, to]: number[]) => Math.hypot(x - fx - (ux * (from + to)) / 2, z - fz - (uz * (from + to)) / 2);
    if (this.floors.length) {
      const [ox, oz, ux, uz, ...size] = this.floors.reduce((a, b) => (far(b) < far(a) ? b : a));
      const { floorAt, floorSize } = this.mesh.material.uniforms;
      (floorAt.value as THREE.Vector4).set(ox, oz, ux, uz);
      (floorSize.value as THREE.Vector3).set(size[0], size[1], size[2]);
    }
    const { rows, columns, height } = HEADLIGHTS;
    const { nose } = this;
    const fx = Math.cos(heading);
    const fz = Math.sin(heading);
    (this.mesh.material.uniforms.nose.value as THREE.Vector2).set(x + fx * nose, z + fz * nose);
    const beam = this.mesh.geometry.getAttribute('aBeam');
    const pos = this.position.array as Float32Array;
    for (let j = 0; j < columns; j++) {
      // each ray follows the layer it is on, from the car's own level outwards
      let y = level;
      for (let i = 0; i < rows; i++) {
        const k = i * columns + j;
        const s = beam.getX(k);
        const d = beam.getY(k) + nose;
        const px = x + fx * d - fz * s;
        const pz = z + fz * d + fx * s;
        y = this.street(px, pz, y);
        this.heights[i] = y;
        pos[k * 3] = px;
        pos[k * 3 + 2] = pz;
      }
      rayReach(this.heights, this.dist, this.lit.array as Float32Array, j, columns);
      for (let i = 0; i < rows; i++) pos[(i * columns + j) * 3 + 1] = this.heights[i] + height;
    }
    this.position.needsUpdate = true;
    this.lit.needsUpdate = true;
  }

  /**
   * The street's height at (x, z), for a ray at height `y`: a road or deck, else the level of the
   * sidewalk beside it. Past a bridge's edge, where the ground is far below that level, or on a bank
   * above it, it is the ground.
   */
  private street(x: number, z: number, y: number): number {
    const deck = this.surface.deckNear(x, z, y);
    if (deck !== null) return this.surface.under(x, z, y);
    const road = this.surface.deck(x, z);
    if (road !== null) return road;
    const ground = this.surface.ground(x, z);
    const walk = this.surface.street(x, z, SIDEWALK_REACH);
    return walk - ground > HEADLIGHTS.drop ? ground : Math.max(walk, ground);
  }
}
