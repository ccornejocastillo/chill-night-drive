import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Ground } from '../city/surface';
import { FOG, GATES, RAILWAY, ROADS, WET } from '../config';
import type { Gate } from '../traffic/sim';
import type { CityData } from '../types';
import { type GateState, gateState } from './railTraffic';
import { alongLine, type Level, levels, stations, type Warning, warnings } from './railwaySite';
import { radialTexture } from './textures';
import { Streaks } from './wet';

// The level crossings' barriers and lights (docs/design.md §5.7): on each way a half barrier, two red lights that
// swap under the crossed boards, small ones along the arm, and a white line before it. When they close is
// railTraffic.ts's; what they look like and what the arms stop is here.

/** One street over the line: where it is along it, its two barriers, and how it stands now. */
interface Crossing {
  at: Level;
  s: number;
  arms: Arm[];
  state: GateState;
  /** How far the viewer is. */
  near: number;
}

/** A barrier: its foot, the way its driver looks at it, and how long its arm is. */
interface Arm extends Warning {
  y: number;
  length: number;
}

export class LevelCrossings {
  readonly group = new THREE.Group();
  /** The crossings as the other cars see them. */
  readonly gates: Gate[];
  /** How loud the nearest bell is now, 0 to 1. */
  bell = 0;
  private readonly crossings: Crossing[];
  private readonly arms: Arm[];
  private readonly bars: THREE.InstancedMesh;
  private readonly lenses: THREE.InstancedMesh;
  private readonly glare: THREE.Points;
  private readonly streaks: Streaks;
  private readonly on = new THREE.Color(GATES.lights.on);
  private readonly off = new THREE.Color(GATES.lights.off);
  private readonly black = new THREE.Color(0);

  constructor(city: Pick<CityData, 'roads' | 'rails' | 'railCross'>, surface: Ground, land: (x: number, z: number) => number) {
    const line = (city.rails ?? []).map((r) => stations(r, RAILWAY.bed.step))[0] ?? [];
    this.crossings = levels({ ...city, tracks: [] }).map((at) => {
      const arms = warnings(at).map((w): Arm => ({ ...w, y: land(w.x, w.z), length: at.half + RAILWAY.warning.aside - 0.15 }));
      const s = alongLine(line, at.x, at.z);
      return { at, s, arms, state: gateState(s, 0), near: 0 };
    });
    this.arms = this.crossings.flatMap((c) => c.arms);
    this.gates = this.crossings.map(({ at, arms, s }) => ({ x: at.x, z: at.z, road: at.street!, back: [arms[0].back, arms[1].back], shut: (t) => gateState(s, t).shut }));

    const n = Math.max(1, this.arms.length);
    const { along, radius } = GATES.lights;
    const each = 2 + along.length;
    const metal = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: GATES.arm.glow });
    // (the arms' stripes are reflecting paint: they show whatever light falls on them)
    this.bars = new THREE.InstancedMesh(arm(this.arms[0]?.length ?? 4), new THREE.MeshBasicMaterial({ vertexColors: true }), n);
    const boxes = new THREE.InstancedMesh(box(), metal, n);
    this.lenses = new THREE.InstancedMesh(new THREE.CylinderGeometry(radius, radius, 0.2, 12).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial(), n * each);
    const points = new THREE.BufferGeometry();
    points.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * each * 3), 3));
    points.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * each * 3), 3));
    const halo = radialTexture([[0, 'rgba(255,255,255,1)'], [0.15, 'rgba(255,255,255,0.5)'], [0.45, 'rgba(255,255,255,0.12)'], [1, 'rgba(255,255,255,0)']], 64);
    this.glare = new THREE.Points(points, new THREE.PointsMaterial({ size: GATES.lights.glare, map: halo, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.streaks = new Streaks(n * 2, WET.signals);
    this.arms.forEach((a, i) => {
      boxes.setMatrixAt(i, this.frame(a));
      for (let k = 0; k < 2; k++) {
        const [x, , z] = this.lamp(a, k, 0);
        this.streaks.set(i * 2 + k, x, GATES.lights.height, z, 0, Math.atan2(a.nx, a.nz), a.y);
      }
    });
    this.streaks.commit(this.arms.length * 2);
    // they go from one end of the city to the other, and are hidden as a whole when none is near
    for (const o of [this.bars, boxes, this.lenses, this.glare]) o.frustumCulled = false;
    this.group.add(this.bars, boxes, this.lenses, this.glare, this.streaks.mesh, this.lines(surface));
    this.pose();
  }

  /** Every frame: the crossings at time `t`, seen (and heard) from (x, z). */
  update(t: number, x: number, z: number) {
    let near = Infinity;
    this.bell = 0;
    for (const c of this.crossings) {
      const d = (c.near = Math.hypot(c.at.x - x, c.at.z - z));
      near = Math.min(near, d);
      c.state = gateState(c.s, t);
      if (c.state.lit) this.bell = Math.max(this.bell, Math.max(0, 1 - d / GATES.bell.far) ** 2);
    }
    this.group.visible = near < GATES.far;
    if (this.group.visible) this.pose(t);
  }

  /** Whether a circle touches a barrier that is down. */
  touches(x: number, z: number, r: number): boolean {
    for (const c of this.crossings) {
      if (c.state.down < 0.75 || Math.hypot(c.at.x - x, c.at.z - z) > 25) continue;
      for (const a of c.arms) {
        // the arm goes from its foot to the left of its driver
        const [ax, az] = [-a.nz, a.nx];
        const s = Math.max(0, Math.min(a.length, (x - a.x) * ax + (z - a.z) * az));
        if (Math.hypot(x - a.x - ax * s, z - a.z - az * s) < r + GATES.arm.thick / 2) return true;
      }
    }
    return false;
  }

  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();

  /** A barrier's own axes: x to the right of its driver, z towards them. */
  private frame(a: Arm): THREE.Matrix4 {
    return this.m.makeRotationY(Math.atan2(a.nx, a.nz)).setPosition(a.x, a.y, a.z);
  }

  /** Where light `k` of a barrier is: the two on the post, then those along the arm, which is `up` radians up. */
  private lamp(a: Arm, k: number, up: number): [number, number, number] {
    const { height, apart, along } = GATES.lights;
    if (k < 2) this.p.set(k ? apart : -apart, height, 0.1);
    else {
      const d = a.length * along[k - 2];
      this.p.set(-Math.cos(up) * d, GATES.arm.height + Math.sin(up) * d + GATES.arm.thick, 0.2);
    }
    this.p.applyMatrix4(this.frame(a));
    return [this.p.x, this.p.y, this.p.z];
  }

  private pose(t = 0) {
    const { along, blink, small, radius } = GATES.lights;
    const each = 2 + along.length;
    const [position, color] = ['position', 'color'].map((k) => this.glare.geometry.getAttribute(k) as THREE.BufferAttribute);
    const swap = Math.floor(t / blink) % 2;
    const size = small / radius;
    const turn = new THREE.Matrix4();
    let i = 0;
    for (const { arms, state, near } of this.crossings) {
      // additive light fades to nothing in the fog, not to the fog's color
      const clear = Math.exp(-((near * FOG.density) ** 2));
      for (const a of arms) {
        const up = (1 - state.down) * GATES.arm.up;
        this.bars.setMatrixAt(i, this.frame(a).multiply(turn.makeRotationZ(-up).setPosition(0, GATES.arm.height, 0.2)));
        for (let k = 0; k < each; k++) {
          const n = i * each + k;
          const [x, y, z] = this.lamp(a, k, up);
          this.lenses.setMatrixAt(n, this.frame(a).setPosition(x, y, z).scale(this.p.setScalar(k < 2 ? 1 : size)));
          const lit = state.lit && (k >= 2 || k === swap);
          this.lenses.setColorAt(n, lit ? this.on : this.off);
          position.setXYZ(n, x + a.nx * 0.15, y, z + a.nz * 0.15);
          const glow = lit ? (k < 2 ? 1 : 0.35) * clear : 0;
          color.setXYZ(n, this.on.r * glow, this.on.g * glow, this.on.b * glow);
          if (k < 2) this.streaks.recolor(i * 2 + k, lit ? this.on : this.black);
        }
        i++;
      }
    }
    for (const mesh of [this.bars, this.lenses]) mesh.instanceMatrix.needsUpdate = true;
    if (this.lenses.instanceColor) this.lenses.instanceColor.needsUpdate = true;
    position.needsUpdate = color.needsUpdate = true;
    this.streaks.commit(i * 2);
  }

  /** The white line across the lane before each barrier. */
  private lines(surface: Ground): THREE.Mesh {
    const { before, width, color } = GATES.line;
    const out: number[] = [];
    for (const { at, arms } of this.crossings)
      for (const a of arms) {
        // from the lane's edge to the middle of the street, on the driver's side of the arm
        const side = RAILWAY.warning.aside;
        const spot = (left: number, back: number) => {
          const [x, z] = [a.x - a.nz * left + a.nx * back, a.z + a.nx * left + a.nz * back];
          return [x, surface.height(x, z) + ROADS.height + 0.055, z];
        };
        const [l0, l1, b0, b1] = [side + 0.25, side + at.half - 0.15, before - width, before];
        const [p, q, r, s] = [spot(l0, b0), spot(l1, b0), spot(l0, b1), spot(l1, b1)];
        out.push(...p, ...q, ...r, ...q, ...s, ...r);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
    g.computeVertexNormals();
    return new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color, emissive: 0x1a1e24, side: THREE.DoubleSide }));
  }
}

function part(w: number, h: number, d: number, x: number, y: number, z: number, color: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed();
  const c = new THREE.Color(color);
  const n = g.getAttribute('position').count;
  g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
  return g;
}

/** An arm `length` m long to the left (-x) of its axle, in stripes, with its weight on the other side. */
function arm(length: number): THREE.BufferGeometry {
  const { thick, stripe, pale, red, box: weight } = GATES.arm;
  const n = Math.round(length / stripe);
  const l = length / n;
  const parts = Array.from({ length: n }, (_, i) => part(l, thick * (1.25 - (0.5 * i) / n), 0.05, -(i + 0.5) * l, 0, 0, i % 2 ? pale : red));
  parts.push(part(0.6, 0.09, 0.05, 0.3, 0, 0, weight), part(0.24, 0.3, 0.14, 0.62, -0.02, 0, weight));
  return mergeGeometries(parts);
}

/** What stays still on the post: the motor's box and the board of the lights with their hoods. */
function box(): THREE.BufferGeometry {
  const { height, apart, radius, board } = GATES.lights;
  const parts = [part(0.34, 0.62, 0.26, 0, GATES.arm.height - 0.12, 0, GATES.arm.box), part(0.3, 0.75, 0.3, 0, 0.3, 0, GATES.arm.box), part(apart * 2, 0.07, 0.07, 0, height, 0.02, GATES.arm.box)];
  for (const s of [-1, 1]) {
    parts.push(part(radius * 3.2, radius * 3.2, 0.06, s * apart, height, 0.08, board));
    for (const f of [-1, 1]) parts.push(part(radius * 2.4, 0.03, 0.2, s * apart, height + radius + 0.03, 0.1 + f * 0.13, board));
  }
  return mergeGeometries(parts);
}
