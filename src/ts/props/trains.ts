import * as THREE from 'three';
import { BEAMS, FOG, RAILWAY, TRAINS, WET } from '../config';
import type { Rail } from '../types';
import { Beams } from './beams';
import { glare } from './glare';
import { fronts } from './railTraffic';
import { type Station, stations } from './railwaySite';
import { carModel, trainPictures } from './trainModel';
import { Streaks } from './wet';

// The trains of the Coast Line (docs/design.md §5.7). The timetable (railTraffic.ts) says where each one is; this
// draws the one near the viewer, tells how loud it is, and keeps the player out of its way.

/** A car as it stands: its middle, the way it goes (unit vector, `dy` its climb) and its height. */
interface Pose {
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
}

/** What the trains can move: the player's car. */
interface Movable {
  x: number;
  z: number;
  bump: number;
}

/** The line, read by meters along it; past its ends it goes straight on, into the tunnel. */
export class Track {
  readonly length: number;
  private readonly points: Station[];

  constructor(rail: Rail) {
    this.points = stations(rail, RAILWAY.bed.step);
    this.length = this.points[this.points.length - 1].s;
  }

  at(s: number): [x: number, y: number, z: number] {
    const p = this.points;
    let lo = 0;
    let hi = p.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (p[mid].s <= s) lo = mid;
      else hi = mid;
    }
    const [a, b] = [p[lo], p[hi]];
    const t = (s - a.s) / (b.s - a.s || 1);
    // (level in the tunnel)
    const u = Math.max(0, Math.min(1, t));
    return [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * u, a.z + (b.z - a.z) * t];
  }

  /** The cars of a train whose front is `front` m along, the first one first. */
  cars(front: number): Pose[] {
    const { car, gap, count, bogie } = TRAINS.body;
    return Array.from({ length: count }, (_, i) => {
      const s = front - car / 2 - i * (car + gap);
      const [a, b] = [this.at(s + bogie), this.at(s - bogie)];
      const l = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) || 1;
      return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, z: (a[2] + b[2]) / 2, dx: (a[0] - b[0]) / l, dy: (a[1] - b[1]) / l, dz: (a[2] - b[2]) / l };
    });
  }
}

export class Trains {
  readonly group = new THREE.Group();
  /** How loud the train is to the player, 0 to 1, and from which side: -1 the left, 1 the right. */
  loud = 0;
  pan = 0;
  readonly track: Track | null;
  /** The cars of the nearest one. */
  cars: Pose[] = [];
  /** How far along its front is. */
  front = 0;
  private readonly meshes: { cabs: THREE.InstancedMesh[]; middle: THREE.InstancedMesh[] };
  private readonly heads = glare(TRAINS.lamps.glare, 2);
  private readonly tails = glare(TRAINS.lamps.glare * 0.6, 2);
  private readonly beams = new Beams(2);
  private readonly streaks: Streaks;

  /** `paved`: whether a point is on a street, where the windows' light shows on the wet. */
  constructor(
    rail: Rail | undefined,
    private readonly paved: (x: number, z: number) => boolean,
  ) {
    this.track = rail ? new Track(rail) : null;
    const { paint, light } = trainPictures();
    const skin = new THREE.MeshLambertMaterial({ map: paint, emissive: 0xffffff, emissiveMap: light, emissiveIntensity: TRAINS.picture.bright });
    const rest = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: TRAINS.colors.glow, side: THREE.DoubleSide });
    const part = (cab: boolean, n: number) => {
      const m = carModel(cab);
      return [new THREE.InstancedMesh(m.skin, skin, n), new THREE.InstancedMesh(m.rest, rest, n)];
    };
    this.meshes = { cabs: part(true, 2), middle: part(false, TRAINS.body.count - 2) };
    this.streaks = new Streaks(TRAINS.body.count * 2 * TRAINS.spill.each, WET.signals);
    for (const m of [...this.meshes.cabs, ...this.meshes.middle]) m.frustumCulled = false;
    this.group.add(...this.meshes.cabs, ...this.meshes.middle, this.heads, this.tails, this.beams.mesh, this.streaks.mesh);
    this.group.visible = false;
  }

  /** Every frame: the train nearest to `eye` at time `t`, seen facing `heading`. */
  update(t: number, eye: THREE.Vector3, heading: number) {
    this.loud = 0;
    this.cars = [];
    if (!this.track) return;
    let near = Infinity;
    for (const front of fronts(t, this.track.length)) {
      const cars = this.track.cars(front);
      const d = Math.min(...cars.map((c) => this.distance(c, eye.x, eye.z)));
      if (d < near) [near, this.cars, this.front] = [d, cars, front];
    }
    this.group.visible = near < TRAINS.far;
    if (near < TRAINS.sound.far) {
      this.loud = (1 - near / TRAINS.sound.far) ** 2;
      // heard from its nearest car
      const c = this.cars.reduce((a, b) => (this.distance(b, eye.x, eye.z) < this.distance(a, eye.x, eye.z) ? b : a));
      const [dx, dz] = [c.x - eye.x, c.z - eye.z];
      this.pan = ((dz * Math.cos(heading) - dx * Math.sin(heading)) / (Math.hypot(dx, dz) || 1)) * 0.75;
    }
    if (this.group.visible) this.draw(near);
  }

  /** Whether a circle touches the train. */
  touches(x: number, z: number, r: number): boolean {
    return this.cars.some((c) => this.distance(c, x, z) < r);
  }

  /**
   * Keeps the player out of the train's way: it cannot stop, so what is on the rails before it is pushed to the side
   * it is nearer to, sooner the nearer the front is. Returns whether it had to.
   */
  clear(car: Movable, half: number): boolean {
    const first = this.cars[0];
    if (!this.track || !first || Math.hypot(first.x - car.x, first.z - car.z) > TRAINS.length + 30) return false;
    const { car: length, width } = TRAINS.body;
    const room = width / 2 + half + 0.1;
    /** Moves it to `to` m from the line that goes through (x, z) along (ux, uz), if it is nearer. */
    const aside = (x: number, z: number, ux: number, uz: number, to: number) => {
      const off = (car.z - z) * ux - (car.x - x) * uz;
      if (Math.abs(off) >= to) return false;
      const by = (off < 0 ? -to : to) - off;
      car.x -= uz * by;
      car.z += ux * by;
      car.bump = Math.max(car.bump, 2.5);
      return true;
    };
    const along = (x: number, z: number, ux: number, uz: number) => (car.x - x) * ux + (car.z - z) * uz;
    for (const c of this.cars) {
      const h = Math.hypot(c.dx, c.dz) || 1;
      const [ux, uz] = [c.dx / h, c.dz / h];
      if (Math.abs(along(c.x, c.z, ux, uz)) < length / 2 + 0.5) return aside(c.x, c.z, ux, uz, room);
    }
    // before the front, along the rails
    for (let k = 0; k < TRAINS.push; k++) {
      const [[x, , z], [bx, , bz]] = [this.track.at(this.front + k), this.track.at(this.front + k + 1)];
      const a = along(x, z, bx - x, bz - z);
      if (a >= 0 && a < 1) return aside(x, z, bx - x, bz - z, room * (1 - (k + a) / TRAINS.push) ** 0.5);
    }
    return false;
  }

  /** From a point to a car's side, on the ground plane. */
  private distance(c: Pose, x: number, z: number): number {
    const h = Math.hypot(c.dx, c.dz) || 1;
    const [px, pz] = [x - c.x, z - c.z];
    const along = Math.max(0, Math.abs((px * c.dx + pz * c.dz) / h) - TRAINS.body.car / 2);
    const aside = Math.max(0, Math.abs((pz * c.dx - px * c.dz) / h) - TRAINS.body.width / 2);
    return Math.hypot(along, aside);
  }

  private readonly m = new THREE.Matrix4();
  private readonly v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  private readonly color = new THREE.Color();

  /** A car's own axes; `back` turns it round. */
  private frame(c: Pose, back = false): THREE.Matrix4 {
    const [fore, up, right] = this.v;
    const s = back ? -1 : 1;
    fore.set(c.dx * s, c.dy * s, c.dz * s);
    right.set(-fore.z, 0, fore.x).normalize();
    up.crossVectors(right, fore);
    return this.m.makeBasis(fore, up, right).setPosition(c.x, c.y + RAILWAY.rail.top, c.z);
  }

  private draw(near: number) {
    const last = this.cars.length - 1;
    const { cabs, middle } = this.meshes;
    this.cars.forEach((c, i) => {
      const end = i === 0 || i === last;
      const f = this.frame(c, i === last);
      for (const mesh of end ? cabs : middle) mesh.setMatrixAt(end ? (i ? 1 : 0) : i - 1, f);
    });
    for (const mesh of [...cabs, ...middle]) mesh.instanceMatrix.needsUpdate = true;
    // additive light fades to nothing in the fog, not to the fog's color
    const clear = Math.exp(-((near * FOG.density) ** 2));
    const { aside, height, head, tail } = TRAINS.lamps;
    const p = this.v[3];
    for (const [k, points, hex] of [[0, this.heads, head], [last, this.tails, tail]] as const) {
      const c = this.cars[k];
      const [position, color] = ['position', 'color'].map((a) => points.geometry.getAttribute(a) as THREE.BufferAttribute);
      this.color.setHex(hex).multiplyScalar(clear);
      for (const s of [0, 1]) {
        p.set(TRAINS.body.car / 2 + 0.12, height, s ? aside : -aside).applyMatrix4(this.frame(c, k === last));
        position.setXYZ(s, p.x, p.y, p.z);
        color.setXYZ(s, this.color.r, this.color.g, this.color.b);
        if (k) continue;
        const { lamp, end, drop, gain } = BEAMS.head;
        const length = TRAINS.lamps.beam;
        this.beams.set(s, [p.x, p.y, p.z], [p.x + c.dx * length, p.y + c.dy * length - drop, p.z + c.dz * length], lamp * 1.6, end * 1.4, new THREE.Color(head).multiplyScalar(gain * TRAINS.lamps.beamGain));
      }
      position.needsUpdate = color.needsUpdate = true;
      points.geometry.setDrawRange(0, 2);
    }
    this.beams.commit(2);
    // the windows, on the wet road
    const { each, height: up, color: lit, gain } = TRAINS.spill;
    let n = 0;
    for (const c of this.cars)
      for (const s of [1, -1])
        for (let k = 0; k < each; k++) {
          const f = this.frame(c);
          p.set(((k + 0.5) / each - 0.5) * TRAINS.body.car, up, (s * TRAINS.body.width) / 2).applyMatrix4(f);
          // (looked up a little to that side, where it would lie)
          if (!this.paved(p.x - c.dz * s * 2.5, p.z + c.dx * s * 2.5)) continue;
          this.streaks.set(n++, p.x, up, p.z, this.color.setHex(lit).multiplyScalar(gain), Math.atan2(-c.dz * s, c.dx * s), c.y);
        }
    this.streaks.commit(n);
  }
}
