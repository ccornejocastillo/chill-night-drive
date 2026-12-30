import * as THREE from 'three';
import { DISTANCE, FOG } from '../config';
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

/**
 * The mountains across the water to the east: two ranges on rings around the camera, the farther one paler.
 * The night's haze lies in front of them, thickest at their foot, where they are the fog's own color: whatever
 * stands before them, however foggy, is never paler than they are. A hint of snow on the peaks.
 */
function mountains(): THREE.Mesh {
  const { from, to, steps, snowLine, haze, ranges } = DISTANCE.mountains;
  const fog = new THREE.Color(FOG.color);
  const pos: number[] = [];
  const col: number[] = [];
  for (const { radius, height, shift, crest } of ranges) {
    const ridge = (a: number) =>
      Math.max(0, Math.cos(a * 1.15)) * height * (150 + 70 * Math.sin(a * 7.3 + shift) + 35 * Math.sin(a * 17.1 + shift * 2) + 15 * Math.sin(a * 41.7 + shift));
    const top = new THREE.Color(...crest);
    /** How a point `y` m up looks, on a ridge `h` m high there. */
    const color = (y: number, h: number) => {
      const c = fog.clone().lerp(top, Math.min(1, Math.max(0, y) / haze) ** 0.8);
      const snow = y === h ? Math.min(1, Math.max(0, (h - snowLine) / 90)) : 0;
      return [c.r + snow * 0.03, c.g + snow * 0.035, c.b + snow * 0.045];
    };
    // from the foot to the crest in a few rows, for the haze to thin out over them
    const ROWS = 4;
    const column = (i: number) => {
      const a = from + ((to - from) * i) / steps;
      const h = ridge(a);
      return Array.from({ length: ROWS + 1 }, (_, k) => {
        const y = k === 0 ? -30 : (h * k) / ROWS;
        return { at: [Math.cos(a) * radius, y, Math.sin(a) * radius], c: color(y, h) };
      });
    };
    for (let i = 0; i < steps; i++) {
      const [a, b] = [column(i), column(i + 1)];
      for (let k = 0; k < ROWS; k++)
        for (const p of [a[k], b[k], a[k + 1], a[k + 1], b[k], b[k + 1]]) {
          pos.push(...p.at);
          col.push(...p.c);
        }
    }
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
