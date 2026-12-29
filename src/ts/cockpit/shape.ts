import * as THREE from 'three';

// Simple solids for what the player rides in (docs/design.md §5.5): plain shapes in flat colors, shaded in
// a few steps with a dark outline, as the drawings they come from. They stand in the scene, so they go
// through its fog, glow and color with everything else.

/** Local axes: +x ahead, +y up, +z right, meters; the origin is on the road under the vehicle's middle. */
export type V3 = [number, number, number];

/** Collects parts of one solid, each in its color, and joins them in one geometry. */
export class Shape {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly color: number[] = [];

  /** Adds a geometry, moved by `m`. */
  add(g: THREE.BufferGeometry, color: number, m = new THREE.Matrix4()): this {
    const part = (g.index ? g.toNonIndexed() : g).applyMatrix4(m);
    const [p, n] = [part.getAttribute('position'), part.getAttribute('normal')];
    const c = new THREE.Color(color);
    // a mirrored part has its faces inside out: turn them
    const order = m.determinant() < 0 ? [0, 2, 1] : [0, 1, 2];
    for (let i = 0; i < p.count; i += 3)
      for (const k of order) {
        this.position.push(p.getX(i + k), p.getY(i + k), p.getZ(i + k));
        this.normal.push(n.getX(i + k), n.getY(i + k), n.getZ(i + k));
        this.color.push(c.r, c.g, c.b);
      }
    return this;
  }

  /** A round bar from `a` to `b`, `ra` and `rb` thick at each end. */
  rod(a: V3, b: V3, ra: number, rb: number, color: number, sides = Math.max(ra, rb) < 0.02 ? 9 : 14): this {
    const [p, q] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.clone().sub(p).normalize());
    return this.add(new THREE.CylinderGeometry(rb, ra, p.distanceTo(q), sides), color, new THREE.Matrix4().compose(p.lerp(q, 0.5), turn, new THREE.Vector3(1, 1, 1)));
  }

  /** A pipe along a smooth curve through `points`. */
  pipe(points: V3[], r: number, color: number, pieces = 28, sides = 10): this {
    return this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), pieces, r, sides), color);
  }

  /** A box with its middle at `at`, turned by Euler angles. */
  box(at: V3, size: V3, color: number, turn: V3 = [0, 0, 0]): this {
    return this.add(new THREE.BoxGeometry(...size), color, place(at, turn));
  }

  /** An egg: a ball `size` across on each axis; the small ones have fewer faces. */
  egg(at: V3, size: V3, color: number, turn: V3 = [0, 0, 0]): this {
    const small = Math.max(...size) < 0.05;
    return this.add(new THREE.SphereGeometry(0.5, small ? 10 : 16, small ? 7 : 10), color, place(at, turn, size));
  }

  /**
   * A body of round sections along x: each `[x, half width, top, bottom, squareness]` (2 an ellipse, more a
   * rounder box). `tint` may color a point by where it is on its section (0 at the top, ±1 at the bottom).
   */
  loft(sections: [number, number, number, number, number][], color: number, tint?: (around: number) => number | null, around = 40): this {
    const ring = ([x, w, top, bottom, n]: (typeof sections)[number]) =>
      Array.from({ length: around + 1 }, (_, i) => {
        const a = (i / around) * Math.PI * 2 + Math.PI / 2;
        const [c, s] = [Math.cos(a), Math.sin(a)];
        const e = 2 / n;
        return new THREE.Vector3(x, (top + bottom) / 2 + (Math.sign(s) * Math.abs(s) ** e * (top - bottom)) / 2, Math.sign(c) * Math.abs(c) ** e * w);
      });
    const rings = sections.map(ring);
    const positions: number[] = [];
    const colors: number[] = [];
    for (let i = 0; i + 1 < rings.length; i++)
      for (let k = 0; k < around; k++) {
        const [a, b, c, d] = [rings[i][k], rings[i][k + 1], rings[i + 1][k], rings[i + 1][k + 1]];
        const mid = ((k + 0.5) / around) * 2;
        const col = new THREE.Color(tint?.(mid > 1 ? mid - 2 : mid) ?? color);
        for (const p of [a, c, b, b, c, d]) {
          positions.push(p.x, p.y, p.z);
          colors.push(col.r, col.g, col.b);
        }
      }
    // which way round the faces came out depends on which way the sections run: make them face outwards
    if (sections[sections.length - 1][0] < sections[0][0])
      for (let i = 0; i < positions.length; i += 9) for (let k = 0; k < 3; k++) [positions[i + 3 + k], positions[i + 6 + k]] = [positions[i + 6 + k], positions[i + 3 + k]];
    const smooth = smoothNormals(positions);
    this.position.push(...positions);
    this.normal.push(...smooth);
    this.color.push(...colors);
    return this;
  }

  /** Adds everything here to `other`, moved by `m` (which may mirror it). */
  copyInto(other: Shape, m: THREE.Matrix4) {
    const flip = m.determinant() < 0 ? [0, 2, 1] : [0, 1, 2];
    const turn = new THREE.Matrix3().getNormalMatrix(m);
    const v = new THREE.Vector3();
    for (let i = 0; i < this.position.length; i += 9)
      for (const k of flip) {
        const j = i + k * 3;
        other.position.push(...v.fromArray(this.position, j).applyMatrix4(m).toArray());
        other.normal.push(...v.fromArray(this.normal, j).applyMatrix3(turn).normalize().toArray());
        other.color.push(this.color[j], this.color[j + 1], this.color[j + 2]);
      }
  }

  /** The solid and its outline. */
  build(material: THREE.Material, outline: THREE.Material): THREE.Group {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setAttribute('outward', new THREE.Float32BufferAttribute(smoothNormals(this.position), 3));
    const group = new THREE.Group();
    for (const m of [material, outline]) {
      const mesh = new THREE.Mesh(g, m);
      // always right in front of the camera
      mesh.frustumCulled = false;
      group.add(mesh);
    }
    return group;
  }
}

export function place(at: V3, turn: V3 = [0, 0, 0], size: V3 = [1, 1, 1]): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(...size));
}

/** A normal for each corner of a triangle list, the mean of the faces that meet there: the outline has no gaps at edges. */
export function smoothNormals(positions: number[]): number[] {
  const at = new Map<string, THREE.Vector3>();
  const key = (i: number) => `${Math.round(positions[i] * 2e4)},${Math.round(positions[i + 1] * 2e4)},${Math.round(positions[i + 2] * 2e4)}`;
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < positions.length; i += 9) {
    a.fromArray(positions, i);
    b.fromArray(positions, i + 3).sub(a);
    c.fromArray(positions, i + 6).sub(a);
    const n = b.clone().cross(c);
    for (let k = 0; k < 9; k += 3) {
      const sum = at.get(key(i + k));
      if (sum) sum.add(n);
      else at.set(key(i + k), n.clone());
    }
  }
  const out: number[] = [];
  for (let i = 0; i < positions.length; i += 3) out.push(...at.get(key(i))!.clone().normalize().toArray());
  return out;
}

/** The light on what the player rides in: the night all round it, and the nearest street lamps as they go by. */
export interface RideLight {
  /** Where up to two lamps are, in the world, and how bright each is on it, 0…1. */
  lamps: { value: THREE.Vector4[] };
}

export const rideLight: RideLight = { lamps: { value: [new THREE.Vector4(), new THREE.Vector4()] } };

/** Lights what the player rides in, at (x, z), with the nearest two of the street lamps' `bulbs` (x, y and z of each). */
export function lightRide(x: number, z: number, bulbs: ArrayLike<number>) {
  const near: { d: number; i: number }[] = [];
  for (let i = 0; i + 2 < bulbs.length; i += 3) near.push({ d: Math.hypot(bulbs[i] - x, bulbs[i + 2] - z), i });
  near.sort((a, b) => a.d - b.d);
  rideLight.lamps.value.forEach((lamp, k) => {
    const n = near[k];
    if (n) lamp.set(bulbs[n.i], bulbs[n.i + 1], bulbs[n.i + 2], Math.exp(-((n.d / 11) ** 2)));
    else lamp.set(0, 0, 0, 0);
  });
}

/** Flat colors lit in soft steps: a blue night from above, the street lamps (`lit`: how much of them gets there), and a thin light along the edges. */
export function solidMaterial(lit = 1): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { lamps: rideLight.lamps, lit: { value: lit } },
    vertexShader: /* glsl */ `
attribute vec3 color;
varying vec3 vColor;
varying vec3 vNormal;
varying vec3 vWorld;
void main() {
  vColor = color;
  vNormal = mat3(modelMatrix) * normal;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`,
    fragmentShader: /* glsl */ `
uniform vec4 lamps[2];
uniform float lit;
varying vec3 vColor;
varying vec3 vNormal;
varying vec3 vWorld;
/** Light in three steps with narrow, soft borders, as painted. */
float steps(float d) { return 0.34 * smoothstep(0.02, 0.1, d) + 0.33 * smoothstep(0.36, 0.46, d) + 0.33 * smoothstep(0.7, 0.8, d); }
void main() {
  vec3 n = normalize(vNormal);
  vec3 eye = normalize(cameraPosition - vWorld);
  vec3 light = mix(vec3(0.055, 0.065, 0.08), vec3(0.22, 0.26, 0.32), 0.35 + 0.65 * steps(0.5 + 0.5 * n.y));
  float shine = 0.0;
  for (int i = 0; i < 2; i++) {
    vec3 to = lamps[i].xyz - vWorld;
    vec3 l = normalize(to);
    light += vec3(0.86, 0.92, 1.0) * lamps[i].w * lit * 0.95 * steps(dot(n, l));
    shine += lamps[i].w * lit * smoothstep(0.93, 0.97, dot(n, normalize(l + eye)));
  }
  float rim = smoothstep(0.62, 0.8, 1.0 - max(dot(n, eye), 0.0)) * smoothstep(-0.1, 0.5, n.y);
  // metal shines; leather and cloth hardly do
  float pale = max(vColor.r, max(vColor.g, vColor.b));
  gl_FragColor = vec4(vColor * light + vColor * rim * vec3(0.2, 0.27, 0.34) + vec3(0.75, 0.85, 1.0) * shine * (0.01 + 1.1 * pale * pale), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
}

/** The dark outline: the same solid seen from inside, a little bigger, by as much on the screen near and far. */
export function outlineMaterial(line = 0.0022, color = 0x04060b): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { line: { value: line }, ink: { value: new THREE.Color(color) } },
    vertexShader: /* glsl */ `
attribute vec3 outward;
uniform float line;
void main() {
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  p.xyz += normalize(normalMatrix * outward) * line * clamp(-p.z, 0.3, 1.5);
  gl_Position = projectionMatrix * p;
}`,
    fragmentShader: /* glsl */ `
uniform vec3 ink;
void main() {
  gl_FragColor = vec4(ink, 1.0);
  #include <colorspace_fragment>
}`,
  });
}
