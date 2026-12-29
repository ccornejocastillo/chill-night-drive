import * as THREE from 'three';
import { RAIN } from '../config';
import { eye } from './eye';

const VERTEX = /* glsl */ `
attribute vec3 aSeed;
attribute float aTop;
uniform float time;
uniform vec3 box;
// the middle of the box's floor
uniform vec3 center;
uniform float speed;
uniform float len;
uniform vec2 wind;
uniform float intensity;
// the car's headlights: which way they shine (x, z), how much brighter they make a drop and how far
uniform vec2 ahead;
uniform float lit;
uniform float reach;
uniform float eye;
// a roof: its middle (x, z), the way it faces, half its width and its depth, and its height (none: 0 wide)
uniform vec4 roof;
uniform vec3 roofSize;
varying float vTop;
varying float vFade;
varying float vLit;
#include <fog_pars_vertex>
void main() {
  // each drop has a fixed place in a box that follows the camera, wrapping around its edges, so the
  // rain stays put in the world as the car moves through it; it falls by wrapping in height too
  // a lighter rain has fewer drops: each drop has its own threshold
  if (fract(aSeed.x * 91.7 + aSeed.z * 47.3) > intensity) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec3 lo = center - box * 0.5;
  vec3 p;
  p.xz = lo.xz + mod(aSeed.xz * box.xz - lo.xz - wind * time, box.xz);
  p.y = center.y + mod(aSeed.y * box.y - time * speed - center.y, box.y);
  // the top end of the streak trails up and against the wind
  p += vec3(-wind.x, speed, -wind.y) * (len / speed) * aTop;
  vTop = aTop;
  // fade the drops near the edges of the box, so none pop in or out
  vec3 q = abs(p - center) / (box * 0.5);
  vFade = (1.0 - smoothstep(0.7, 1.0, max(q.x, q.z))) * (1.0 - smoothstep(0.8, 1.0, (p.y - center.y) / box.y));
  // none within arm's reach: inside the car, or on the rider's eyes
  if (distance(p, cameraPosition) < 1.6) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  // nor under a roof
  vec2 under = p.xz - roof.xy;
  if (abs(under.x * roof.w - under.y * roof.z) < roofSize.x && abs(dot(under, roof.zw)) < roofSize.y && p.y < roofSize.z) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  // the drops in the beam of the headlights, which opens ahead of the car and stays low
  vec2 rel = p.xz - cameraPosition.xz;
  float along = dot(rel, ahead);
  float aside = abs(rel.x * ahead.y - rel.y * ahead.x) / (1.4 + 0.22 * max(along, 0.0));
  float above = (p.y - (cameraPosition.y - eye)) / (0.9 + 0.09 * max(along, 0.0));
  vLit = 1.0 + lit * smoothstep(1.0, 4.0, along) * exp(-along * along / (reach * reach)) * (1.0 - smoothstep(0.5, 1.2, aside)) * (1.0 - smoothstep(0.6, 1.4, above));
  vec4 mvPosition = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 color;
varying float vTop;
varying float vFade;
varying float vLit;
#include <fog_pars_fragment>
void main() {
  // brighter at the falling end, faint at the tail
  gl_FragColor = vec4(color * mix(1.0, 0.25, vTop) * vFade * vLit, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #ifdef FOG_EXP2
    gl_FragColor.rgb *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  #endif
}`;

/**
 * Falling rain (docs/design.md §7, Phase 5.2): thin streaks in a box around the camera, moved
 * entirely on the GPU (one draw call, no per-frame uploads). Additive, so it shows against the
 * lights and vanishes in the dark, like rain at night.
 */
export class Rain {
  readonly mesh: THREE.LineSegments;
  private readonly material: THREE.ShaderMaterial;

  constructor() {
    const n = RAIN.drops;
    const seed = new Float32Array(n * 6);
    const top = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const s = [Math.random(), Math.random(), Math.random()];
      seed.set(s, i * 6);
      seed.set(s, i * 6 + 3);
      top[i * 2 + 1] = 1;
    }
    const geometry = new THREE.BufferGeometry();
    // the positions are made in the shader; this attribute only gives the vertex count
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    geometry.setAttribute('aTop', new THREE.BufferAttribute(top, 1));
    this.material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          time: { value: 0 },
          box: { value: new THREE.Vector3(...RAIN.box) },
          center: { value: new THREE.Vector3() },
          speed: { value: RAIN.speed },
          len: { value: RAIN.length },
          wind: { value: new THREE.Vector2(...RAIN.wind) },
          intensity: { value: 0 },
          color: { value: new THREE.Color(RAIN.color) },
          ahead: { value: new THREE.Vector2(1, 0) },
          lit: { value: RAIN.lit },
          reach: { value: RAIN.reach },
          roof: { value: new THREE.Vector4(0, 0, 1, 0) },
          roofSize: { value: new THREE.Vector3() },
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
    this.material.uniforms.eye = eye;
    this.mesh = new THREE.LineSegments(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** Keeps the rain out from under a roof: its middle, the way it faces (a unit vector), its sizes and the height of its eaves. */
  shelter(r: { x: number; z: number; fx: number; fz: number; width: number; depth: number; top: number }) {
    (this.material.uniforms.roof.value as THREE.Vector4).set(r.x, r.z, r.fx, r.fz);
    (this.material.uniforms.roofSize.value as THREE.Vector3).set(r.width / 2, r.depth / 2, r.top);
  }

  /** `time` is the game clock, so the rain stops when the game is paused; `intensity` 0–1. */
  update(time: number, intensity: number, camera: THREE.Camera) {
    this.mesh.visible = intensity > 0;
    this.material.uniforms.intensity.value = intensity;
    this.material.uniforms.time.value = time;
    // the box sits a little ahead of the camera: that is where rain can be seen
    const c = this.material.uniforms.center.value as THREE.Vector3;
    camera.getWorldDirection(c);
    (this.material.uniforms.ahead.value as THREE.Vector2).set(c.x, c.z).normalize();
    c.multiplyScalar(RAIN.box[0] * 0.3).add(camera.position);
    // its floor goes up and down with the road (it used to stay at sea level, so from 18 m up, on the
    // Long Bridge or the volcano, it never rained), and a little under it, for a road that falls away
    c.y = camera.position.y - eye.value - RAIN.below;
  }
}
