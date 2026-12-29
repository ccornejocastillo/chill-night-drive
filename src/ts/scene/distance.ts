import * as THREE from 'three';
import { DISTANCE } from '../config';
import { seeded } from '../props/random';
import { farLightList } from './nightMirror';

const LIGHTS_VERTEX = /* glsl */ `
attribute vec3 color;
attribute float size;
attribute float phase;
uniform float time;
uniform float pixelRatio;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  // a faint, slow twinkle, each light at its own pace
  float twinkle = 0.75 + 0.25 * sin(time * (0.6 + fract(phase) * 1.8) + phase);
  vColor = color * twinkle;
  gl_PointSize = size * pixelRatio;
}`;

const LIGHTS_FRAGMENT = /* glsl */ `
varying vec3 vColor;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  gl_FragColor = vec4(vColor * (1.0 - r * r), 1.0);
}`;

/** The city lights on the horizon, as points that twinkle. */
function farLights(): { points: THREE.Points; material: THREE.ShaderMaterial } {
  const random = seeded(100);
  const lights = farLightList();
  const pos = lights.flatMap(({ x, y, z }) => [x, y, z]);
  const col = lights.flatMap(({ color }) => color);
  const size = lights.map((l) => l.size);
  const phase = lights.map(() => random() * 100);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('size', new THREE.Float32BufferAttribute(size, 1));
  g.setAttribute('phase', new THREE.Float32BufferAttribute(phase, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, pixelRatio: { value: Math.min(devicePixelRatio, 2) } },
    vertexShader: LIGHTS_VERTEX,
    fragmentShader: LIGHTS_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(g, material);
  points.frustumCulled = false;
  points.renderOrder = -8;
  return { points, material };
}

/** The Andes to the east: a dark ridge on a ring around the camera, with a hint of snow on the peaks. */
function mountains(): THREE.Mesh {
  const { radius: R, from, to, steps, snowLine, color: dark } = DISTANCE.mountains;
  const ridge = (a: number) =>
    Math.max(0, Math.cos(a * 1.15)) *
    0.75 *
    (150 + 70 * Math.sin(a * 7.3 + 1) + 35 * Math.sin(a * 17.1 + 2) + 15 * Math.sin(a * 41.7));
  const snow = (h: number) => {
    const k = Math.min(1, Math.max(0, (h - snowLine) / 90));
    return [dark[0] + k * 0.07, dark[1] + k * 0.08, dark[2] + k * 0.1];
  };
  const at = (a: number, y: number) => [Math.cos(a) * R, y, Math.sin(a) * R];
  const pos: number[] = [];
  const col: number[] = [];
  for (let i = 0; i < steps; i++) {
    const a0 = from + ((to - from) * i) / steps;
    const a1 = from + ((to - from) * (i + 1)) / steps;
    const h0 = ridge(a0);
    const h1 = ridge(a1);
    const b0 = at(a0, -30);
    const b1 = at(a1, -30);
    const t0 = at(a0, h0);
    const t1 = at(a1, h1);
    pos.push(...b0, ...b1, ...t0, ...t0, ...b1, ...t1);
    col.push(...dark, ...dark, ...snow(h0), ...snow(h0), ...dark, ...snow(h1));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
  mesh.renderOrder = -9;
  return mesh;
}

/** The far city lights and the mountain range (docs/design.md §5.2). Both follow the camera. */
export class Distance {
  readonly group = new THREE.Group();
  private readonly material: THREE.ShaderMaterial;

  constructor() {
    const lights = farLights();
    this.material = lights.material;
    this.group.add(mountains(), lights.points);
  }

  /** The scene's resolution changed (dynamic resolution): lights keep their size on screen. */
  setScale(scale: number) {
    this.material.uniforms.pixelRatio.value = Math.min(devicePixelRatio, 2) * scale;
  }

  /** Keeps the horizon centered on the camera; `time` drives the twinkle. */
  update(camera: THREE.Camera, time: number) {
    this.group.position.set(camera.position.x, 0, camera.position.z);
    this.material.uniforms.time.value = time;
  }
}
