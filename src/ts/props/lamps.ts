import * as THREE from 'three';
import { LAMPS } from '../config';
import type { Route } from '../route/route';
import type { Road } from '../types';

const VERTEX = /* glsl */ `
attribute vec3 aOffset;
attribute vec3 aSize;
attribute vec3 aUv;
varying vec2 vUv;
#include <fog_pars_vertex>
void main() {
  // cylindrical billboard pivoting on the pole (aSize.z = pole x as a fraction of the width)
  vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
  vec3 world = aOffset + right * ((position.x + 0.5 - aSize.z) * aSize.x) + vec3(0.0, position.y * aSize.y, 0.0);
  vUv = vec2(mix(aUv.x, aUv.y, position.x + 0.5), uv.y * aUv.z);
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
  #include <encodings_fragment>
  #include <fog_fragment>
}`;

/** Radial gradient texture for the light pools. */
function glowTexture(inner: string, outer: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, inner);
    g.addColorStop(1, outer);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(canvas);
}

/**
 * Lamp type by street: double arm on wide two-way avenues, heritage lamps and short posts on
 * narrow streets, single-arm LED elsewhere. `i` mixes them deterministically along the route.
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
 * Street lamps along the current route (docs/design.md §5.3): painted sprites from `lamps.webp`,
 * mirrored by side so the arm points at the road, with an amber light pool under each bulb.
 * They stand at the edge of the real road (half its width plus the sidewalk), never on a
 * carriageway or over a channel. Re-placed every time the route changes.
 */
export class RouteLamps {
  readonly group = new THREE.Group();
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly offset: THREE.InstancedBufferAttribute;
  private readonly size: THREE.InstancedBufferAttribute;
  private readonly uv: THREE.InstancedBufferAttribute;
  private readonly pools: THREE.InstancedMesh;
  private route: Route | null = null;

  constructor(
    private readonly roads: Road[],
    private readonly blocked: (x: number, z: number) => boolean,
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
    this.geometry.setAttribute('aOffset', this.offset);
    this.geometry.setAttribute('aSize', this.size);
    this.geometry.setAttribute('aUv', this.uv);
    this.geometry.instanceCount = 0;

    const map = new THREE.TextureLoader().load('assets/lamps.webp');
    map.encoding = THREE.sRGBEncoding;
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
    // instances follow the route; the base quad's bounds would cull them wrongly
    lamps.frustumCulled = false;

    const poolGeometry = new THREE.PlaneGeometry(1, 1);
    poolGeometry.rotateX(-Math.PI / 2);
    const poolMaterial = new THREE.MeshBasicMaterial({
      map: glowTexture(LAMPS.pool.inner, LAMPS.pool.outer),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.pools = new THREE.InstancedMesh(poolGeometry, poolMaterial, n * 2);
    this.pools.count = 0;
    this.pools.frustumCulled = false;
    this.group.add(lamps, this.pools);
  }

  /** Places the lamps along `route` (does nothing if it is the route they already follow). */
  follow(route: Route) {
    if (route === this.route) return;
    this.route = route;
    const n = Math.min(LAMPS.max, Math.floor(route.length / LAMPS.spacing));
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    let pools = 0;
    for (let i = 0; i < n; i++) {
      const s = i * LAMPS.spacing + 10;
      const p = route.at(s);
      const h = route.heading(s);
      const side = i % 2 ? 1 : -1;
      // unit vector to the right of travel
      const rx = -Math.sin(h);
      const rz = Math.cos(h);
      const road = this.roads[route.roadAt(s)];
      const type = LAMPS.atlas[lampType(road, i)];
      const w = type.height * type.aspect;
      // on the right, mirror the picture so the arm points back at the road
      const flip = side > 0;
      // at the edge of the real road (half its width plus the sidewalk); if that lands on another
      // carriageway or over a channel, step outwards, or leave this lamp out
      let d = (road ? road[0] : 12) / 2 + (type.height < 6 ? 2 : 1.3);
      let x = NaN;
      let z = NaN;
      for (let k = 0; k < 3; k++, d += 3) {
        const cx = p.x + rx * d * side;
        const cz = p.y + rz * d * side;
        if (!this.blocked(cx, cz)) {
          [x, z] = [cx, cz];
          break;
        }
      }
      if (Number.isNaN(x)) {
        this.size.setXYZ(i, 0, 0, 0);
        continue;
      }
      this.offset.setXYZ(i, x, 0, z);
      this.size.setXYZ(i, w, type.height, flip ? 1 - type.pole : type.pole);
      this.uv.setXYZ(i, flip ? type.u1 : type.u0, flip ? type.u0 : type.u1, type.v1);
      // a light pool on the ground under each bulb; the arm reaches towards the road
      for (const [fx, fy] of type.lights) {
        if (pools >= LAMPS.max * 2) break;
        const reach = (fx - type.pole) * w;
        const size = Math.max(LAMPS.pool.minSize, fy * type.height * 1.05);
        m.compose(pos.set(x - rx * side * reach, LAMPS.pool.height, z - rz * side * reach), q, scale.set(size, 1, size));
        this.pools.setMatrixAt(pools++, m);
      }
    }
    for (const a of [this.offset, this.size, this.uv]) a.needsUpdate = true;
    this.geometry.instanceCount = n;
    this.pools.count = pools;
    this.pools.instanceMatrix.needsUpdate = true;
  }
}
