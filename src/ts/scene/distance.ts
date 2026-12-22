import * as THREE from 'three';
import { DISTANCE } from '../config';
import { seeded } from '../props/random';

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

/** A blanket of city lights on a ring around the camera, dense to the west, sparse toward the Andes. */
function farLights(): { points: THREE.Points; material: THREE.ShaderMaterial } {
  const { candidates, ring, eastShare, maxHeight } = DISTANCE.lights;
  const random = seeded(99);
  const pos: number[] = [];
  const col: number[] = [];
  const size: number[] = [];
  const phase: number[] = [];
  for (let i = 0; i < candidates; i++) {
    const th = random() * Math.PI * 2;
    // 0 due east, 1 due west (x points east)
    const west = (1 - Math.cos(th)) / 2;
    if (random() > eastShare + (1 - eastShare) * west * west) continue;
    const d = ring[0] + random() * (ring[1] - ring[0]);
    const y = Math.pow(random(), 3) * maxHeight + (random() < 0.1 ? random() * 40 : 0);
    pos.push(Math.cos(th) * d, y, Math.sin(th) * d);
    // mostly sodium amber, some warm white, a few cool LEDs
    const k = random();
    const c = k < 0.6 ? [1, 0.62 + random() * 0.15, 0.3] : k < 0.88 ? [1, 0.88, 0.7] : [0.7, 0.85, 1];
    const b = 0.5 + random() * 0.8;
    col.push(c[0] * b, c[1] * b, c[2] * b);
    size.push(1.2 + Math.pow(random(), 4) * 3.2);
    phase.push(random() * 100);
  }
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
