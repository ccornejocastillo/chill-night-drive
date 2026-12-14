import * as THREE from 'three';
import { SIGNALS, WET } from '../config';
import type { Route } from '../route/route';
import type { Flat, Signal } from '../types';
import { seeded } from './random';
import { radialTexture } from './textures';
import { Streaks } from './wet';

const CYCLE = SIGNALS.green + SIGNALS.amber + SIGNALS.red;
type Face = keyof typeof SIGNALS.atlas;

/**
 * A signal head: painted faces from `signals.webp` on a thin box. From the front you see the
 * lenses, from the side the visors, from behind the black housing.
 */
function headGeometry(pedestrian: boolean): THREE.BufferGeometry {
  const h = pedestrian ? 0.915 : 1.15;
  const w = pedestrian ? 0.466 : 0.48;
  const depth = 0.362;
  const zBack = -0.13;
  const halfW = pedestrian ? 0.2 : 0.17;
  const parts: THREE.BufferGeometry[] = [];
  const face = (fw: number, fh: number, key: Face, place: (g: THREE.PlaneGeometry) => void) => {
    const g = new THREE.PlaneGeometry(fw, fh);
    const [u0, u1, v1] = SIGNALS.atlas[key];
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), uv.getY(i) * v1);
    place(g);
    parts.push(g);
  };
  face(w, h, pedestrian ? 'ped' : 'front', (g) => g.translate(0, 0, 0.005));
  face(w, h, 'back', (g) => g.rotateY(Math.PI).translate(0, 0, zBack));
  for (const sx of [-halfW, halfW]) {
    face(depth, h, pedestrian ? 'pedSide' : 'side', (g) => g.rotateY(-Math.PI / 2).translate(sx, 0, zBack + depth / 2));
  }
  // the housing between the faces, colored from the middle of the back face
  const box = new THREE.BoxGeometry(halfW * 2, h * 0.97, -zBack - 0.01).translate(0, 0, zBack / 2);
  const [bu0, bu1, bv1] = SIGNALS.atlas.back;
  const buv = box.getAttribute('uv');
  for (let i = 0; i < buv.count; i++) buv.setXY(i, (bu0 + bu1) / 2, bv1 * 0.5);
  parts.push(box);

  const pos: number[] = [];
  const uvs: number[] = [];
  for (const g of parts) {
    const flat = g.index ? g.toNonIndexed() : g;
    pos.push(...Array.from(flat.getAttribute('position').array));
    uvs.push(...Array.from(flat.getAttribute('uv').array));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return out;
}

/** Pedestrian figure: standing (stop) or walking. */
function figureTexture(walking: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const x = canvas.getContext('2d');
  if (x) {
    x.fillStyle = '#fff';
    x.strokeStyle = '#fff';
    x.lineCap = 'round';
    x.lineWidth = 7;
    x.beginPath();
    x.arc(32, 12, 6, 0, Math.PI * 2);
    x.fill();
    x.beginPath();
    if (walking) {
      x.moveTo(31, 22);
      x.lineTo(29, 40);
      x.lineTo(20, 56);
      x.moveTo(29, 40);
      x.lineTo(40, 56);
      x.moveTo(31, 26);
      x.lineTo(20, 36);
      x.moveTo(31, 26);
      x.lineTo(42, 34);
    } else {
      x.moveTo(32, 22);
      x.lineTo(32, 42);
      x.moveTo(27, 42);
      x.lineTo(27, 58);
      x.moveTo(37, 42);
      x.lineTo(37, 58);
      x.moveTo(25, 24);
      x.lineTo(25, 40);
      x.moveTo(39, 24);
      x.lineTo(39, 40);
    }
    x.stroke();
  }
  return new THREE.CanvasTexture(canvas);
}

/** A head placed in the world: position, facing angle and the signal it belongs to. */
type Head = { x: number; y: number; z: number; face: number; signal: number };
/** An intersection: signals within `groupRadius` share one clock. */
type Group = { x: number; z: number; a: number; offset: number };

/**
 * Traffic lights (docs/design.md §5.3). Each OSM signal gets one head per traffic direction, on a
 * pole at the right of the incoming cars and, on wide roads, also hanging from a mast arm over the
 * lanes; pedestrian heads sit lower on the same poles, facing across the road. The 30 s cycle is
 * shared per intersection, with the cross street half a cycle out of phase. The car never runs a
 * red: signals ahead on the route turn green in time.
 */
export class TrafficSignals {
  readonly group = new THREE.Group();
  /** Where the poles stand, for collisions. */
  readonly poles: Flat = [];
  /** Kept signals: position and road direction. */
  private readonly signals: { x: number; z: number; a: number }[] = [];
  private readonly groupOf: Group[] = [];
  /** 0 for signals along their intersection's main axis, half a cycle for the cross street. */
  private readonly baseAxisOffset: number[] = [];
  /** The axis offset in use: the base one, or the leader's while a signal follows it (clearAhead). */
  private readonly axisOffset: number[] = [];
  /** Signals currently following another signal of their intersection. */
  private readonly following = new Set<number>();
  private readonly vehicleHeads: Head[] = [];
  private readonly pedHeads: Head[] = [];
  private readonly lensOwner: { head: Head; lens: number }[] = [];
  private readonly lenses: THREE.InstancedMesh;
  private readonly pedStop: THREE.InstancedMesh;
  private readonly pedWalk: THREE.InstancedMesh;
  private readonly lit = SIGNALS.lit.map((c) => new THREE.Color(c));
  private readonly dim = SIGNALS.dim.map((c) => new THREE.Color(c));
  private readonly off = new THREE.Color(0x000000);
  private readonly stopColor = new THREE.Color(SIGNALS.pedStop);
  private readonly walkColor = new THREE.Color(SIGNALS.pedWalk);
  private lastUpdate = -Infinity;
  /** Reflections on the wet road, one per vehicle head, in the color of its lit lens. */
  private readonly streaks: Streaks;

  constructor(signals: Signal[]) {
    const random = seeded(4321);
    // OSM often maps the same signal twice; drop near-duplicates facing the same way
    const kept: Signal[] = [];
    for (const sg of signals) {
      const [x, z, a] = sg;
      if (kept.some(([kx, kz, ka]) => Math.hypot(kx - x, kz - z) < 14 && Math.abs(Math.sin(ka - a)) < 0.5)) continue;
      kept.push(sg);
    }
    const groups: Group[] = [];
    const posts: [number, number, number][] = [];
    const arms: [number, number, number, number][] = [];
    kept.forEach(([cx, cz, a, w, oneway], si) => {
      let g = groups.find((G) => Math.hypot(G.x - cx, G.z - cz) < SIGNALS.groupRadius);
      if (!g) groups.push((g = { x: cx, z: cz, a, offset: random() * CYCLE }));
      this.groupOf.push(g);
      this.baseAxisOffset.push(Math.abs(Math.cos(a - g.a)) > 0.7 ? 0 : CYCLE / 2);
      this.axisOffset.push(this.baseAxisOffset[si]);
      this.signals.push({ x: cx, z: cz, a });

      const ux = Math.cos(a);
      const uz = Math.sin(a);
      const nx = -uz;
      const nz = ux;
      for (const side of oneway ? [1] : [1, -1]) {
        const px = cx + side * nx * (w / 2 + 1);
        const pz = cz + side * nz * (w / 2 + 1);
        const face = Math.atan2(-side * ux, -side * uz);
        posts.push([px, pz, 4.05]);
        // the head is mounted in front of the pole
        this.vehicleHeads.push({ x: px + Math.sin(face) * 0.24, y: 3.575, z: pz + Math.cos(face) * 0.24, face, signal: si });
        if (w >= SIGNALS.armMinWidth) {
          const len = Math.min(w * 0.55, 7);
          const ex = px - side * nx * len;
          const ez = pz - side * nz * len;
          posts.push([px + side * ux * 0.6, pz + side * uz * 0.6, 6.4]);
          arms.push([(px + ex) / 2 + side * ux * 0.6, (pz + ez) / 2 + side * uz * 0.6, a, len]);
          this.vehicleHeads.push({ x: ex + side * ux * 0.6, y: 5.675, z: ez + side * uz * 0.6, face, signal: si });
        }
      }
      // pedestrian heads: on the vehicle pole, lower, facing the opposite sidewalk (own pole if there is none)
      for (const side of [1, -1]) {
        const px = cx + side * nx * (w / 2 + 1);
        const pz = cz + side * nz * (w / 2 + 1);
        const face = Math.atan2(-side * nx, -side * nz);
        if (oneway && side < 0) posts.push([px, pz, 2.95]);
        this.pedHeads.push({ x: px + Math.sin(face) * 0.24, y: 2.36, z: pz + Math.cos(face) * 0.24, face, signal: si });
      }
    });

    for (const [x, z] of posts) this.poles.push(x, z);
    this.streaks = new Streaks(this.vehicleHeads.length, WET.signals);
    this.vehicleHeads.forEach((h, i) => this.streaks.set(i, h.x, h.y, h.z, 0, h.face));
    this.streaks.commit(this.vehicleHeads.length);
    this.group.add(this.streaks.mesh);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3(1, 1, 1);
    const up = new THREE.Vector3(0, 1, 0);
    const instanced = <T>(geometry: THREE.BufferGeometry, material: THREE.Material, list: T[], place: (e: T) => void) => {
      const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, list.length));
      list.forEach((e, i) => {
        place(e);
        mesh.setMatrixAt(i, m);
      });
      mesh.count = list.length;
      this.group.add(mesh);
      return mesh;
    };
    const atHead = (h: Head, dy = 0, dz = 0) => {
      q.setFromAxisAngle(up, h.face);
      p.set(0, dy, dz).applyQuaternion(q).add(new THREE.Vector3(h.x, h.y, h.z));
      m.compose(p, q, s.set(1, 1, 1));
    };

    const map = new THREE.TextureLoader().load('assets/signals.webp');
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const faces = new THREE.MeshBasicMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide, color: SIGNALS.faceTint });
    instanced(headGeometry(false), faces, this.vehicleHeads, (h) => atHead(h));
    instanced(headGeometry(true), faces, this.pedHeads, (h) => atHead(h));
    const steel = new THREE.MeshStandardMaterial({
      color: SIGNALS.steel,
      metalness: 0.5,
      roughness: 0.5,
      emissive: 0x0c0f18,
      emissiveIntensity: 1,
    });
    instanced(new THREE.CylinderGeometry(0.07, 0.09, 1, 6).translate(0, 0.5, 0), steel, posts, ([x, z, h]) =>
      m.compose(p.set(x, 0, z), q.identity(), s.set(1, h, 1)),
    );
    instanced(new THREE.BoxGeometry(1, 0.12, 0.12), steel, arms, ([x, z, a, len]) =>
      m.compose(p.set(x, 6.3, z), q.setFromAxisAngle(up, -a + Math.PI / 2), s.set(len, 1, 1)),
    );

    // lights: additive discs over each lens (red top, amber, green bottom) and figures on the pedestrian heads
    const additive = (map: THREE.Texture) =>
      new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const lensY = [0.5 - 0.194, 0.5 - 0.484, 0.5 - 0.767].map((f) => f * 1.15);
    for (const head of this.vehicleHeads) for (let k = 0; k < 3; k++) this.lensOwner.push({ head, lens: k });
    this.lenses = instanced(new THREE.PlaneGeometry(0.44, 0.44), additive(
        radialTexture(
          [
            [0, '#fff'],
            [0.42, '#fff'],
            [0.5, 'rgba(255,255,255,0.45)'],
            [1, 'rgba(255,255,255,0)'],
          ],
          64,
        ),
      ), this.lensOwner, ({ head, lens }) =>
      atHead(head, lensY[lens], 0.03),
    );
    this.pedStop = instanced(new THREE.PlaneGeometry(0.26, 0.26), additive(figureTexture(false)), this.pedHeads, (h) =>
      atHead(h, (0.5 - 0.266) * 0.915, 0.03),
    );
    this.pedWalk = instanced(new THREE.PlaneGeometry(0.26, 0.26), additive(figureTexture(true)), this.pedHeads, (h) =>
      atHead(h, (0.5 - 0.747) * 0.915, 0.03),
    );
    this.paint(0);
  }

  /** Where signal `i` is in its cycle at time `t`, in seconds from the start of its green. */
  private phase(i: number, t: number): number {
    return (t + this.groupOf[i].offset + this.axisOffset[i]) % CYCLE;
  }

  /** Shifts signal `i`'s intersection so that, at time `t`, the signal is at `target` in its cycle. */
  private setPhase(i: number, t: number, target: number) {
    this.groupOf[i].offset = (((target - t - this.axisOffset[i]) % CYCLE) + 2 * CYCLE) % CYCLE;
  }

  /**
   * The car never runs a red. Signals ahead on the route, facing the car's direction: red or amber
   * at ~85 m skips to a few seconds before green (the cross street still gets its amber); under
   * 60 m, a green about to end is stretched. When the route turns inside an intersection and passes
   * two of its signals on different axes, the farther one follows the nearer one, so both are green;
   * once the car is past it, it goes back to its own axis, so the cross streets alternate again.
   */
  private clearAhead(t: number, route: Route, s: number) {
    const { green, lookAhead, skipTo, extendWithin } = SIGNALS;
    const leaders = new Map<Group, number>();
    const seen = new Set<number>();
    for (let d = 8; d <= lookAhead; d += 6) {
      const q = route.at(s + d);
      const h = route.heading(s + d);
      this.signals.forEach(({ x, z, a }, i) => {
        if (seen.has(i)) return;
        if (Math.abs(x - q.x) > 10 || Math.abs(z - q.y) > 10 || Math.hypot(x - q.x, z - q.y) > 10) return;
        if (Math.abs(Math.cos(a - h)) < 0.7) return;
        seen.add(i);
        const group = this.groupOf[i];
        const leader = leaders.get(group);
        if (leader !== undefined) {
          this.axisOffset[i] = this.axisOffset[leader];
          this.following.add(i);
          return;
        }
        leaders.set(group, i);
        const c = this.phase(i, t);
        if (c >= green && c < CYCLE - skipTo) this.setPhase(i, t, CYCLE - skipTo);
        else if (d < extendWithin && c >= green - 3) this.setPhase(i, t, 5);
      });
    }
    // a follower that is no longer ahead and is not right next to the car has been passed (or the
    // route went elsewhere): back to its own axis
    const car = route.at(s);
    for (const i of this.following) {
      const { x, z } = this.signals[i];
      if (seen.has(i) || Math.hypot(x - car.x, z - car.y) < 15) continue;
      this.axisOffset[i] = this.baseAxisOffset[i];
      this.following.delete(i);
    }
  }

  /** Lights every lens and pedestrian figure for time `t`. */
  private paint(t: number) {
    const { green, amber } = SIGNALS;
    this.lensOwner.forEach(({ head, lens }, i) => {
      const c = this.phase(head.signal, t);
      // lens 0 red, 1 amber, 2 green
      const on = c < green ? 2 : c < green + amber ? 1 : 0;
      this.lenses.setColorAt(i, lens === on ? this.lit[lens] : this.dim[lens]);
      // lensOwner holds three lenses per head, in order
      if (lens === on) this.streaks.recolor(Math.floor(i / 3), this.lit[lens]);
    });
    this.streaks.commit(this.vehicleHeads.length);
    this.pedHeads.forEach((head, i) => {
      const c = this.phase(head.signal, t);
      // pedestrians cross while this road is red; the walking figure blinks for the last few seconds
      const redStart = green + amber;
      const walk = c >= redStart + 0.5 && c < CYCLE - 0.5 && (c < CYCLE - 4 || Math.floor(c * 2) % 2 === 0);
      this.pedStop.setColorAt(i, walk ? this.off : this.stopColor);
      this.pedWalk.setColorAt(i, walk ? this.walkColor : this.off);
    });
    for (const mesh of [this.lenses, this.pedStop, this.pedWalk]) if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  /** Advances the lights (throttled). `t` is the clock in seconds; the route keeps the way ahead green. */
  update(now: number, t: number, route: Route | null, s: number) {
    if (now - this.lastUpdate < SIGNALS.updateMs) return;
    this.lastUpdate = now;
    if (route) this.clearAhead(t, route, s);
    this.paint(t);
  }
}
