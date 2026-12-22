import * as THREE from 'three';
import { Surface } from '../city/surface';
import { Terrain } from '../city/terrain';
import { DRIVE } from '../config';
import type { Pilot } from '../drive/pilot';
import { Ride } from '../drive/ride';
import { type Road, roadMedian } from '../types';
import type { Route } from './route';

/** Smallest signed difference between two angles. */
const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/**
 * Lateral offset of the car's lane from the road's centerline (positive = right of travel).
 * Chile drives on the right: on two-way roads the car takes the inner lane of its half, on one-way
 * roads the second lane from the right on wide roads.
 */
export function laneOffset(road: Road | undefined): number {
  if (!road) return 1.4;
  const [w, , , lanes, oneway] = road;
  const ln = Math.max(1, lanes);
  const median = roadMedian(road);
  const laneW = Math.min(3.6, (w - 0.6 - median) / ln);
  const half = (laneW * ln) / 2;
  if (oneway) {
    const lane = ln >= 3 ? ln - 2 : ln - 1;
    return -half + laneW * (lane + 0.5);
  }
  if (ln === 1) return 0.6;
  const perDirection = Math.max(1, Math.floor(ln / 2));
  const j = perDirection >= 3 ? perDirection - 2 : perDirection - 1;
  return median / 2 + laneW * (j + 0.5) + (ln % 2 ? laneW / 2 : 0);
}

/**
 * The autopilot (Relaxed mode): drives along a route. Speed follows the OSM limit (slowing down
 * before slower stretches and curves), the camera sits in the lane at eye height, looks ahead and
 * leans slightly in curves.
 */
export class Driver implements Pilot {
  /** Distance along the route, m. */
  s = 0;
  /** Speed, m/s. */
  v = 0;
  /** Current speed limit, km/h. */
  limit: number = DRIVE.defaultLimit;
  private lane = 1.4;
  private roll = 0;
  private readonly look = new THREE.Vector3();

  private readonly ride: Ride;

  constructor(
    public route: Route,
    private readonly roads: Road[],
    surface = new Surface(Terrain.flat),
  ) {
    this.ride = new Ride(surface);
  }

  private limitAt(s: number): number {
    return this.roads[this.route.roadAt(s)]?.[6] || DRIVE.defaultLimit;
  }

  update(dt: number) {
    const r = this.route;
    // sharpest bend in the next ~45 m, weighted by how close it is
    let bend = 0;
    for (let d = 6; d <= 46; d += 8) {
      const a = Math.abs(angleDiff(r.heading(this.s + d), r.heading(this.s + d - 8)));
      bend = Math.max(bend, a * (1 - d / 70));
    }
    this.limit = this.limitAt(this.s);
    const limit = Math.min(this.limit, this.limitAt(this.s + 25), this.limitAt(this.s + 50)) / 3.6;
    const want = Math.min(limit, Math.max(DRIVE.minSpeed, limit - bend * DRIVE.curveBrake));
    const rate = want > this.v ? DRIVE.accel : DRIVE.brake;
    this.v += Math.max(-rate * dt, Math.min(rate * dt, want - this.v));
    this.s += this.v * dt;
  }

  get speed(): number {
    return this.v;
  }

  /** Change of heading over the next ~12 m, radians (positive = turning right). Drives the steering wheel. */
  get steer(): number {
    return angleDiff(this.route.heading(this.s + 10), this.route.heading(this.s - 2));
  }

  /** Places the camera: in the lane, looking 16 m ahead, leaning a little into curves. */
  placeCamera(camera: THREE.PerspectiveCamera, dt: number) {
    const r = this.route;
    this.lane += (laneOffset(this.roads[r.roadAt(this.s + 6)]) - this.lane) * Math.min(1, dt * 0.9);
    const p = r.at(this.s);
    const q = r.at(this.s + 16);
    const hp = r.heading(this.s);
    const hq = r.heading(this.s + 16);
    const [sx, sz] = [p.x - Math.sin(hp) * this.lane, p.y + Math.cos(hp) * this.lane];
    const [lx, lz] = [q.x - Math.sin(hq) * this.lane, q.y + Math.cos(hq) * this.lane];
    const { eye, look } = this.ride.place(sx, sz, lx, lz, dt);
    camera.position.set(sx, eye, sz);
    this.look.set(lx, look, lz);
    camera.lookAt(this.look);
    const dh = this.steer;
    const target = Math.max(-DRIVE.maxRoll, Math.min(DRIVE.maxRoll, Math.atan((this.v * this.v * dh) / 12 / 9.8) * 0.12));
    this.roll += (target - this.roll) * Math.min(1, dt * 2.5);
    camera.rotateZ(this.roll);
  }
}
