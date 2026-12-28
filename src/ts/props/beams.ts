import * as THREE from 'three';
import { BEAMS } from '../config';

/** How thick the air is, 0 (clear) to 1 (the heaviest rain): shared by every beam. The weather sets it each frame. */
export const haze = { value: 0 };

/** The color of the street lamps' light in the air. The look sets it before the city is built (`lampAir`). */
export const lampAir = new THREE.Color(0xffffff);

const VERTEX = /* glsl */ `
attribute vec3 aFrom;
attribute vec3 aTo;
attribute vec2 aRadius;
attribute vec3 aColor;
uniform float haze;
uniform vec2 strength;
uniform float maxDistance;
varying vec2 vQuad;
varying vec2 vRadius;
varying vec3 vColor;
#include <fog_pars_vertex>
void main() {
  // position.x in [-0.5, 0.5] across the beam, position.y in [0, 1] along it; the sheet turns on the
  // beam's axis to face the viewer
  vec3 axis = aTo - aFrom;
  float len = length(axis);
  axis /= max(len, 0.001);
  vec3 toCam = cameraPosition - aFrom;
  vec3 across = cross(axis, toCam);
  // how far the viewer is from the axis: inside the beam there is nothing to see, and along it only its lamp
  float off = length(across);
  float d = distance(cameraPosition, (aFrom + aTo) * 0.5);
  float fade = smoothstep(0.7, 2.2, off / aRadius.y) * smoothstep(0.08, 0.35, off / d) * (1.0 - smoothstep(0.7, 1.0, d / maxDistance));
  vColor = aColor * fade * mix(strength.x, strength.y, haze);
  if (len < 0.01 || max(vColor.r, max(vColor.g, vColor.b)) < 0.002) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vQuad = vec2(position.x * 2.0, position.y);
  vRadius = aRadius;
  vec3 p = aFrom + axis * len * position.y + across / off * position.x * 2.0 * aRadius.y;
  vec4 mvPosition = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAGMENT = /* glsl */ `
varying vec2 vQuad;
varying vec2 vRadius;
varying vec3 vColor;
#include <fog_pars_fragment>
void main() {
  // a cone: the look goes through more lit air in its middle than at its edge, and the light thins
  // out as the cone opens, down to nothing at its end, so it never cuts the ground
  float r = mix(vRadius.x, vRadius.y, vQuad.y);
  float x = vQuad.x * vRadius.y / r;
  float through = max(0.0, 1.0 - x * x);
  float light = through * through * (1.0 - vQuad.y) * (1.0 - vQuad.y) + 0.35 * through * (1.0 - vQuad.y);
  gl_FragColor = vec4(vColor * light * smoothstep(0.0, 0.03, vQuad.y), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // additive: the fog fades the beam to nothing, not to the fog color (FogExp2)
  #ifdef FOG_EXP2
    gl_FragColor.rgb *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  #endif
}`;

/**
 * Light seen in the air (docs/design.md §5.3): a soft cone from a lamp to where its light falls,
 * faint on a clear night and stronger in the rain. No real volume: one flat additive sheet per lamp,
 * shaded like a cone, one draw call for a whole set.
 */
export class Beams {
  readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly from: THREE.InstancedBufferAttribute;
  private readonly to: THREE.InstancedBufferAttribute;
  private readonly radius: THREE.InstancedBufferAttribute;
  private readonly color: THREE.InstancedBufferAttribute;

  /** `max` beams at most. */
  constructor(max: number) {
    const base = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    this.geometry.index = base.index;
    this.geometry.setAttribute('position', base.getAttribute('position'));
    const attribute = (name: string, size: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, max) * size), size).setUsage(THREE.DynamicDrawUsage);
      this.geometry.setAttribute(name, a);
      return a;
    };
    this.from = attribute('aFrom', 3);
    this.to = attribute('aTo', 3);
    this.radius = attribute('aRadius', 2);
    this.color = attribute('aColor', 3);
    this.geometry.instanceCount = 0;
    const material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        { strength: { value: new THREE.Vector2(...BEAMS.strength) }, maxDistance: { value: BEAMS.maxDistance } },
      ]),
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      fog: true,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    // shared, not copied
    material.uniforms.haze = haze;
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  /** Beam `i`: from its lamp to the middle of its far end, `r0` and `r1` meters wide (radius) there, of this color. */
  set(i: number, from: readonly [number, number, number], to: readonly [number, number, number], r0: number, r1: number, color: THREE.Color) {
    this.from.setXYZ(i, ...from);
    this.to.setXYZ(i, ...to);
    this.radius.setXY(i, r0, r1);
    this.color.setXYZ(i, color.r, color.g, color.b);
  }

  /** How many beams are in use; uploads the changes. */
  commit(count: number) {
    this.geometry.instanceCount = count;
    for (const a of [this.from, this.to, this.radius, this.color]) a.needsUpdate = true;
  }
}
