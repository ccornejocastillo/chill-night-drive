import * as THREE from 'three';
import { RELIEF, WET } from '../config';
import { eye } from '../scene/eye';
import { RELIEF_GLSL, reliefUniform } from '../city/relief';
import { WETNESS, wetness } from '../city/wetness';

const VERTEX = /* glsl */ `
attribute vec4 aSource;
attribute vec3 aColor;
attribute float aGround;
attribute float aLayer;
uniform float follow;
uniform float viewLayer;
uniform float eye;
uniform float width;
uniform vec2 spread;
uniform float y;
uniform float maxDistance;
uniform float maxLength;
uniform float wetness;
varying vec2 vQuad;
varying vec3 vColor;
varying float vAlong;
varying vec2 vWorld;
#include <fog_pars_vertex>
void main() {
  // position.x in [-0.5, 0.5] across the streak, position.y in [0, 1] along it
  vec2 foot = aSource.xz;
  vec2 toCam = cameraPosition.xz - foot;
  float d = max(length(toCam), 0.001);
  vec2 dir = toCam / d;
  vec2 side = vec2(-dir.y, dir.x);
  // a mirror would show the light at d * h / (h + eye) from its foot, towards the viewer; a wet,
  // rough road smears that point into a streak along the same line, from spread.x to spread.y times it
  float mirror = d * aSource.y / (aSource.y + eye);
  float a = mirror * spread.x;
  // short enough not to cover the screen near the viewer: every pixel a streak covers is paid for,
  // and the road closer than about 6 m is behind the dashboard anyway
  // (a soaked road stretches it further)
  float b = min(min(mirror * spread.y * mix(1.0, ${WET.stretch.toFixed(2)}, wetness), d - 6.0), a + maxLength);
  vColor = aColor;
  // a light that faces one way (a traffic light) shows no reflection from behind
  if (aSource.w < 10.0) vColor *= smoothstep(0.0, 0.5, dot(vec2(sin(aSource.w), cos(aSource.w)), dir));
  vQuad = vec2(position.x * 2.0, position.y);
  // nothing to draw (too far, too short, dark or seen from behind): put the quad outside the view
  if (d > maxDistance || b < a + 0.5 || dot(vColor, vec3(1.0)) < 0.003) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vAlong = mix(a, b, position.y) + aSource.x * 0.37;
  vec2 p = foot + dir * mix(a, b, position.y) + side * position.x * width * (1.0 + d / 120.0);
  vWorld = p;
  // on a slope the streak lies on the road between the light's foot and the viewer's own road
  // (straight between the two heights); on water (follow = 0), or seen from another layer (a lamp on
  // an elevated deck from the street under it, or the reverse), it stays at the foot's level
  float same = step(abs(aLayer - viewLayer), 0.5);
  float ground = mix(aGround, cameraPosition.y - eye, follow * same * mix(a, b, position.y) / d);
  vec4 mvPosition = viewMatrix * vec4(p.x, y + ground, p.y, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAGMENT = /* glsl */ `
${WETNESS}
${RELIEF_GLSL}
uniform float follow;
varying vec2 vWorld;
varying vec2 vQuad;
varying vec3 vColor;
varying float vAlong;
#include <fog_pars_fragment>
void main() {
  // a narrow, soft line: in near the light's foot, even along most of its length, fading out
  // towards the viewer, so it reads as a streak and not as a pool
  float across = exp(-vQuad.x * vQuad.x * 6.0);
  float along = smoothstep(0.0, 0.08, vQuad.y) * (1.0 - smoothstep(0.45, 1.0, vQuad.y));
  // the wet asphalt breaks the streak into uneven bands (fixed in the world, by meters along it)
  float ripple = 0.6 + 0.4 * sin(vAlong * 2.3) * sin(vAlong * 0.9 + 1.7);
  // the sea (follow = 0) is as wet as ever
  float wet = 1.0;
  if (follow > 0.5) {
    vec3 street = reliefAt(vWorld);
    wet = gloss(vWorld) * max(0.0, 1.0 + ${RELIEF.streaks.toFixed(2)} * mix(1.0, ${RELIEF.soaked.toFixed(2)}, wetness) * (street.z + street.x));
  }
  gl_FragColor = vec4(vColor * across * along * ripple * wet, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // additive: the fog fades the streak to nothing, not to the fog color (FogExp2)
  #ifdef FOG_EXP2
    gl_FragColor.rgb *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  #endif
}`;

/**
 * Reflections of lights on the wet road (docs/design.md §7, Phase 5.1): one long, soft, additive
 * streak per light, lying on the asphalt between the point under the light and the viewer, where a
 * wet road shows it. Each light source keeps its own set (street lamps, traffic lights, shop signs)
 * and sets position, height and color per light.
 */
export class Streaks {
  readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly source: THREE.InstancedBufferAttribute;
  private readonly color: THREE.InstancedBufferAttribute;
  private readonly ground: THREE.InstancedBufferAttribute;
  private readonly layer: THREE.InstancedBufferAttribute;
  /** The layer the viewer is on (0 the ground, 1 an elevated deck) for a camera at (x, y, z); always 0 if unset. */
  viewLayer: ((x: number, y: number, z: number) => number) | null = null;
  private readonly tmp = new THREE.Color();

  /**
   * `max` lights at most; `gain` scales their colors. `onWater`: the streaks lie on water at the
   * lights' own level instead of on the road (boats). `width` in meters, near the viewer.
   */
  constructor(
    max: number,
    private readonly gain: number,
    onWater = false,
    width: number = WET.width,
  ) {
    const base = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    this.geometry.index = base.index;
    this.geometry.setAttribute('position', base.getAttribute('position'));
    this.source = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, max) * 4), 4);
    this.color = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, max) * 3), 3);
    this.geometry.setAttribute('aSource', this.source);
    this.geometry.setAttribute('aColor', this.color);
    this.ground = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, max)), 1);
    this.geometry.setAttribute('aGround', this.ground);
    this.layer = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, max)), 1);
    this.geometry.setAttribute('aLayer', this.layer);
    this.geometry.instanceCount = 0;
    const material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          follow: { value: onWater ? 0 : 1 },
          viewLayer: { value: 0 },
          width: { value: width },
          spread: { value: new THREE.Vector2(...WET.spread) },
          y: { value: WET.height },
          maxDistance: { value: WET.maxDistance },
          maxLength: { value: WET.maxLength },
        },
      ]),
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      fog: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    // shared, not copied: set once a frame for every street (city/wetness.ts)
    material.uniforms.eye = eye;
    material.uniforms.wetness = wetness;
    material.uniforms.relief = reliefUniform();
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.onBeforeRender = (_r, _s, camera) => {
      if (this.viewLayer) material.uniforms.viewLayer.value = this.viewLayer(camera.position.x, camera.position.y, camera.position.z);
    };
  }

  /**
   * Light `i`: under (x, z), `h` meters above the ground there (at height `ground`), of this color.
   * `face` is the direction it shines towards, (sin, cos) of the angle as for the traffic-light
   * heads; leave it out for all around. `layer` is 1 for a light on an elevated deck.
   */
  set(i: number, x: number, h: number, z: number, color: THREE.ColorRepresentation, face = 99, ground = 0, layer = 0) {
    this.source.setXYZW(i, x, h, z, face);
    this.ground.setX(i, ground);
    this.layer.setX(i, layer);
    this.recolor(i, color);
  }

  /** Changes only the color of light `i` (traffic lights). */
  recolor(i: number, color: THREE.ColorRepresentation) {
    const c = this.tmp.set(color).multiplyScalar(this.gain);
    this.color.setXYZ(i, c.r, c.g, c.b);
  }

  /** How many lights are in use; uploads the changes. */
  commit(count: number) {
    this.geometry.instanceCount = count;
    this.source.needsUpdate = true;
    this.color.needsUpdate = true;
    this.ground.needsUpdate = true;
    this.layer.needsUpdate = true;
  }
}
