import * as THREE from 'three';
import { CAMERA, CAR, DRIVE } from '../config';
import type { Road } from '../types';
import { Car, type CarBounds, type CarInput } from './car';
import type { Pilot } from './pilot';
import type { RoadFinder } from './roads';

/**
 * The player drives (Drive mode, Phase D.2): the car follows the input, stays on the carriageways
 * (sliding along the curb) and reads the speed limit and street name from the road under it.
 */
export class ManualPilot implements Pilot {
  readonly car: Car;
  /** Index of the road under the car, or -1 between roads. */
  road = -1;
  private roll = 0;
  private readonly look = new THREE.Vector3();

  constructor(
    start: { x: number; z: number; heading: number },
    private readonly input: () => CarInput,
    private readonly bounds: CarBounds,
    private readonly roads: Road[],
    private readonly finder: RoadFinder,
  ) {
    this.car = new Car(start.x, start.z, start.heading);
  }

  get speed(): number {
    return Math.abs(this.car.speed);
  }

  get steer(): number {
    return this.car.wheel;
  }

  get limit(): number {
    return this.roads[this.road]?.[6] || DRIVE.defaultLimit;
  }

  update(dt: number) {
    this.car.step(dt, { ...this.input(), limit: this.limit / 3.6 }, this.bounds);
    const found = this.finder.nearest(this.car.x, this.car.z, CAR.roadSearch);
    if (found >= 0) this.road = found;
  }

  /** The camera at the driver's seat, looking ahead, leaning a little with the sideways push. */
  placeCamera(camera: THREE.PerspectiveCamera, dt: number) {
    const { x, z, heading } = this.car;
    const fx = Math.cos(heading);
    const fz = Math.sin(heading);
    // left of travel is (fz, -fx)
    const sx = x + fz * CAR.seatOffset;
    const sz = z - fx * CAR.seatOffset;
    camera.position.set(sx, CAMERA.eyeHeight, sz);
    this.look.set(sx + fx * 16, 2.2, sz + fz * 16);
    camera.lookAt(this.look);
    const target = Math.max(-DRIVE.maxRoll, Math.min(DRIVE.maxRoll, (this.car.lateral / 9.8) * 0.12));
    this.roll += (target - this.roll) * Math.min(1, dt * 2.5);
    camera.rotateZ(this.roll);
  }
}
