import * as THREE from 'three';
import { BEAMS, LAMPS, RELIEF, WET } from '../config';
import { toned } from '../city/relief';
import type { Ground } from '../city/surface';
import { Terrain } from '../city/terrain';
import { ELEVATED, type Flat, type Road } from '../types';
import { radialTexture } from './textures';
import { Beams, lampAir } from './beams';
import { Streaks } from './wet';

const VERTEX = /* glsl */ `
attribute vec3 aOffset;
attribute vec3 aSize;
attribute vec3 aUv;
attribute vec2 aToward;
varying vec2 vUv;
#include <fog_pars_vertex>
void main() {
  // cylindrical billboard pivoting on the pole (aSize.z = pole x as a fraction of the width)
  vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
  // the picture's arm points right; where the road (aToward, from the pole) is on the screen's
  // left, as seen from here, mirror it, so the arm points at the road whichever way the car goes
  bool flip = dot(right.xz, aToward) < 0.0;
  float pole = flip ? 1.0 - aSize.z : aSize.z;
  vec2 u = flip ? aUv.yx : aUv.xy;
  vec3 world = aOffset + right * ((position.x + 0.5 - pole) * aSize.x) + vec3(0.0, position.y * aSize.y, 0.0);
  vUv = vec2(mix(u.x, u.y, position.x + 0.5), uv.y * aUv.z);
  vec4 mvPosition = viewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform float bulbGain;
uniform vec3 bulbTint;
varying vec2 vUv;
#include <fog_pars_fragment>
void main() {
  vec4 c = texture2D(map, vUv);
  if (c.a < 0.5) discard;
  // what is painted as a lit bulb really glows (bloom picks it up); the pole stays dim
  float lum = dot(c.rgb, vec3(0.3, 0.6, 0.1));
  float hot = smoothstep(0.55, 0.75, lum) * step(0.5, c.r);
  gl_FragColor = vec4(mix(c.rgb * 0.85, c.rgb * bulbTint * bulbGain, hot), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/** A lamp spot: a point on a road centerline, the road's direction there, and which side. */
export interface Site {
  x: number;
  z: number;
  h: number;
  side: 1 | -1;
  road: number;
  /** Mixes the lamp types deterministically. */
  seed: number;
}

/** Every lamp spot of the city: one every `spacing` meters along each street (the first 10 m in), alternating sides. */
export function streetSites(roads: Road[], spacing: number): Site[] {
  const sites: Site[] = [];
  roads.forEach(([, flat], r) => {
    let walked = 0;
    let next = 10;
    let k = 0;
    for (let i = 0; i + 3 < flat.length; i += 2) {
      const [ax, az, bx, bz] = [flat[i], flat[i + 1], flat[i + 2], flat[i + 3]];
      const len = Math.hypot(bx - ax, bz - az);
      if (len === 0) continue;
      const h = Math.atan2(bz - az, bx - ax);
      while (next <= walked + len) {
        const t = (next - walked) / len;
        sites.push({ x: ax + (bx - ax) * t, z: az + (bz - az) * t, h, side: k % 2 ? 1 : -1, road: r, seed: r * 4099 + k });
        next += spacing;
        k++;
      }
      walked += len;
    }
  });
  return sites;
}

/** Where the lamps beside the streets stand (x, z), about: before one that is in the way steps outwards. */
export function lampSpots(roads: Road[]): [number, number][] {
  return streetSites(roads, LAMPS.spacing).map(({ x, z, h, side, road }) => {
    const d = roads[road][0] / 2 + LAMPS.aside;
    return [x - Math.sin(h) * d * side, z + Math.cos(h) * d * side];
  });
}

/**
 * Lamp type by street: double arm on wide two-way avenues, heritage lamps and short posts on
 * narrow streets, single-arm LED elsewhere. `i` mixes them deterministically.
 */
function lampType(road: Road | undefined, i: number): number {
  const lanes = road ? road[3] : 2;
  const oneway = road ? road[4] : 0;
  const h = Math.imul(i + 1, 2654435761) >>> 0;
  const pick = h % 100;
  if (lanes >= 4 && !oneway) return pick < 45 ? 1 : 0;
  if (lanes <= 2) return pick < 30 ? 2 : pick < 45 ? 3 : 0;
  return pick < 15 ? 3 : 0;
}

/**
 * Street lamps (docs/design.md §5.3): painted sprites from `lamps.webp`, mirrored as seen from the
 * camera so the arm points at the road whichever way the car drives, with an amber light pool under each bulb. They stand at the edge of the
 * real road (half its width plus the sidewalk), never on a carriageway or over a channel. They light
 * every street near the car.
 */
export class StreetLamps {
  readonly group = new THREE.Group();
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly offset: THREE.InstancedBufferAttribute;
  private readonly size: THREE.InstancedBufferAttribute;
  private readonly uv: THREE.InstancedBufferAttribute;
  /** From each pole towards its road (x, z): the shader mirrors the picture so its arm points there. */
  private readonly toward: THREE.InstancedBufferAttribute;
  private readonly pools: THREE.InstancedMesh;
  /** Their reflections on the wet road, one per bulb. */
  readonly streaks = new Streaks(LAMPS.max * 2, WET.lamps);
  /** Their light in the air, one cone per bulb. */
  private readonly beams = new Beams(LAMPS.max * 2);
  /** Where the bulbs are: x, height, z per bulb (the cabin's light follows them). */
  readonly bulbs: number[] = [];
  /** Called with where the poles stand each time the lamps are placed, for collisions. */
  onPlace?: (poles: Flat) => void;
  /** Where the lamps were last placed around the car. */
  private center: [number, number] | null = null;
  private allSites: Site[] | null = null;

  constructor(
    private readonly roads: Road[],
    private readonly blocked: (x: number, z: number) => boolean,
    private readonly terrain: Ground = Terrain.flat,
    /** What the lamps of an elevated road stand on (its deck). */
    private readonly decks: Ground = terrain,
    /** Where an elevated deck is overhead: the streets under it get no lamps there. */
    private readonly underDeck: (x: number, z: number) => boolean = () => false,
    /** Whether (x, z) is on an elevated road other than `road` (where a ramp leaves the deck): no lamp there. */
    private readonly onOtherDeck: (x: number, z: number, road: number) => boolean = () => false,
  ) {
    const n = LAMPS.max;
    const base = new THREE.PlaneGeometry(1, 1);
    base.translate(0, 0.5, 0);
    this.geometry.index = base.index;
    this.geometry.setAttribute('position', base.getAttribute('position'));
    this.geometry.setAttribute('uv', base.getAttribute('uv'));
    this.offset = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.size = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.uv = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.toward = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
    this.geometry.setAttribute('aOffset', this.offset);
    this.geometry.setAttribute('aToward', this.toward);
    this.geometry.setAttribute('aSize', this.size);
    this.geometry.setAttribute('aUv', this.uv);
    this.geometry.instanceCount = 0;

    const map = new THREE.TextureLoader().load('assets/lamps.webp');
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        { map: { value: null }, bulbGain: { value: LAMPS.bulbGain }, bulbTint: { value: new THREE.Vector3(...LAMPS.bulbTint) } },
      ]),
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      fog: true,
      side: THREE.DoubleSide,
    });
    material.uniforms.map.value = map;
    const lamps = new THREE.Mesh(this.geometry, material);
    // instances follow the car; the base quad's bounds would cull them wrongly
    lamps.frustumCulled = false;

    const poolGeometry = new THREE.PlaneGeometry(1, 1);
    poolGeometry.rotateX(-Math.PI / 2);
    const poolMaterial = toned(new THREE.MeshBasicMaterial({
      map: radialTexture([
        [0, LAMPS.pool.inner],
        [1, LAMPS.pool.outer],
      ]),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }), RELIEF.pools);
    this.pools = new THREE.InstancedMesh(poolGeometry, poolMaterial, n * 2);
    this.pools.count = 0;
    this.pools.frustumCulled = false;
    this.group.add(lamps, this.pools, this.streaks.mesh, this.beams.mesh);
  }

  /**
   * Places the lamps on every street within `LAMPS.radius` of (x, z). Each lamp has a fixed spot on its street, so moving on only adds lamps ahead and
   * drops the ones far behind, out in the fog. Re-placed after the car moves `LAMPS.refresh` meters.
   */
  around(x: number, z: number) {
    if (this.center && Math.hypot(x - this.center[0], z - this.center[1]) < LAMPS.refresh) return;
    this.center = [x, z];
    this.allSites ??= streetSites(this.roads, LAMPS.spacing);
    const r2 = LAMPS.radius * LAMPS.radius;
    const near = this.allSites
      .map((site) => ({ site, d: (site.x - x) ** 2 + (site.z - z) ** 2 }))
      .filter(({ d }) => d < r2)
      .sort((a, b) => a.d - b.d)
      .slice(0, LAMPS.max)
      .map(({ site }) => site);
    this.place(near);
  }

  /** Puts a lamp at each site, at the edge of its road, with a light pool under each bulb. */
  private place(sites: Site[]) {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const tilt = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const normal = new THREE.Vector3();
    let pools = 0;
    this.bulbs.length = 0;
    const poles: Flat = [];
    sites.forEach(({ x: px, z: pz, h, side, road: r, seed }, i) => {
      // unit vector to the right of travel
      const rx = -Math.sin(h);
      const rz = Math.cos(h);
      const road = this.roads[r];
      const type = LAMPS.atlas[lampType(road, seed)];
      const w = type.height * type.aspect;
      // at the edge of the real road (half its width plus the sidewalk); if that lands on another
      // carriageway or over a channel, step outwards, or leave this lamp out
      let d = (road ? road[0] : 12) / 2 + (type.height < 6 ? 2 : LAMPS.aside);
      let x = NaN;
      let z = NaN;
      // on an elevated deck the lamp stands on it, just inside the railing; under one, none
      const elevated = road?.[7] === ELEVATED;
      const ground = elevated ? this.decks : this.terrain;
      if (elevated) {
        d = road[0] / 2 - 0.4;
        x = px + rx * d * side;
        z = pz + rz * d * side;
        if (this.onOtherDeck(x, z, r)) x = z = NaN;
      }
      for (let k = 0; k < 3 && !elevated && !this.underDeck(px, pz); k++, d += 3) {
        const cx = px + rx * d * side;
        const cz = pz + rz * d * side;
        if (!this.blocked(cx, cz)) {
          [x, z] = [cx, cz];
          break;
        }
      }
      if (Number.isNaN(x)) {
        this.size.setXYZ(i, 0, 0, 0);
        return;
      }
      this.offset.setXYZ(i, x, ground.height(x, z), z);
      // a lamp on a deck stops nothing: a car on the deck keeps between its edges, and one under it never reaches it
      if (!elevated) poles.push(x, z);
      this.size.setXYZ(i, w, type.height, type.pole);
      this.uv.setXYZ(i, type.u0, type.u1, type.v1);
      // the road is back across from the side the lamp stands on
      this.toward.setXY(i, -rx * side, -rz * side);
      // a light pool on the ground under each bulb; the arm reaches towards the road
      for (const [fx, fy] of type.lights) {
        if (pools >= LAMPS.max * 2) break;
        const reach = (fx - type.pole) * w;
        const size = Math.max(LAMPS.pool.minSize, fy * type.height * 1.05);
        const bx = x - rx * side * reach;
        const bz = z - rz * side * reach;
        // the pool lies on the ground under the bulb, tilted with it; the bulb hangs over the pole's foot
        const foot = ground.height(x, z);
        const under = ground.height(bx, bz);
        tilt.setFromUnitVectors(up, normal.set(...ground.normal(bx, bz))).multiply(q);
        m.compose(pos.set(bx, under + LAMPS.pool.height, bz), tilt, scale.set(size, 1, size));
        this.streaks.set(pools, bx, foot + fy * type.height - under, bz, WET.lampColor, 99, under, elevated ? 1 : 0);
        this.bulbs.push(bx, foot + fy * type.height, bz);
        const high = foot + fy * type.height - under;
        this.beams.set(pools, [bx, under + high, bz], [bx, under, bz], BEAMS.lamp.bulb, high * BEAMS.lamp.spread, lampAir);
        this.pools.setMatrixAt(pools++, m);
      }
    });
    for (const a of [this.offset, this.size, this.uv, this.toward]) a.needsUpdate = true;
    this.geometry.instanceCount = sites.length;
    this.pools.count = pools;
    this.streaks.commit(pools);
    this.beams.commit(pools);
    this.pools.instanceMatrix.needsUpdate = true;
    this.onPlace?.(poles);
  }
}
