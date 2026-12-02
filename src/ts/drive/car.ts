import { CAR } from '../config';

/**
 * What the player asks for: `accel` from -1 (brake, then reverse) to 1 (throttle), `steer` from
 * -1 (left) to 1 (right), and the speed limit of the road (m/s), past which the throttle eases off.
 */
export interface CarInput {
  accel: number;
  steer: number;
  limit?: number;
}

/** Whether the car's center may be at (x, z). Drive mode keeps it on the carriageways (Phase D.5 adds obstacles). */
export type CarBounds = (x: number, z: number) => boolean;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * A simple car for Drive mode (docs/design.md §7, Phase D.2): a bicycle model with throttle,
 * brakes, reverse, coasting, steering that tightens less at speed, and limited grip (understeer).
 * Coordinates as everywhere: x east, z south; heading is atan2(dz, dx), so turning right raises it.
 */
export class Car {
  /** Signed speed along the heading, m/s (negative = reversing). */
  speed = 0;
  /** Front-wheel angle, radians (positive = right). */
  wheel = 0;
  /** Sideways acceleration in the last step, m/s² (positive = pushed left in a right turn). */
  lateral = 0;

  constructor(
    public x: number,
    public z: number,
    public heading: number,
  ) {}

  step(dt: number, input: CarInput, bounds: CarBounds) {
    // pedals: up and down brake first when the car rolls the other way, then drive that way
    const a = clamp(input.accel, -1, 1);
    const v = this.speed;
    let nv = v;
    if (a > 0) {
      if (v < 0) nv = Math.min(0, v + CAR.brake * a * dt);
      else {
        const ease = input.limit !== undefined && v >= input.limit ? CAR.overLimitAccel : 1;
        nv = v + CAR.accel * ease * a * (1 - Math.max(v, 0) / CAR.topSpeed) * dt;
      }
    } else if (a < 0) {
      if (v > 0) nv = Math.max(0, v + CAR.brake * a * dt);
      else nv = v + CAR.reverseAccel * a * (1 - Math.max(-v, 0) / CAR.reverseSpeed) * dt;
    }
    // rolling resistance (when coasting) and air drag oppose the motion
    const resist = (a === 0 ? CAR.coast : 0) + CAR.drag * nv * nv;
    if (Math.abs(nv) <= resist * dt) nv = a === 0 ? 0 : nv;
    else nv -= Math.sign(nv) * resist * dt;
    this.speed = clamp(nv, -CAR.reverseSpeed, CAR.topSpeed);

    // steering: the front wheels turn towards the input; less lock at speed
    const lock = CAR.maxWheelAngle / (1 + Math.abs(this.speed) / CAR.steerFade);
    const target = clamp(input.steer, -1, 1) * lock;
    this.wheel += clamp(target - this.wheel, -CAR.steerRate * dt, CAR.steerRate * dt);
    // bicycle model, capped by grip: past maxLateral the car turns less than the wheels ask
    let yaw = (this.speed * Math.tan(this.wheel)) / CAR.wheelbase;
    const grip = CAR.maxLateral / Math.max(Math.abs(this.speed), 0.1);
    yaw = clamp(yaw, -grip, grip);
    this.lateral = yaw * this.speed;
    this.heading += yaw * dt;

    // move, sliding along the edge when the full step would leave the allowed area
    const dx = Math.cos(this.heading) * this.speed * dt;
    const dz = Math.sin(this.heading) * this.speed * dt;
    if (bounds(this.x + dx, this.z + dz)) {
      this.x += dx;
      this.z += dz;
      return;
    }
    // slide: try directions turned 15°, 30° … 75° from the motion, either way, and keep the part of
    // the step along the first free one (the edge's line); if none is free, it was head-on: stop
    const len = Math.hypot(dx, dz);
    const dir = Math.atan2(dz, dx);
    let moved = false;
    for (let k = 1; k <= 5 && !moved; k++) {
      const off = (k * Math.PI) / 12;
      for (const a of [dir + off, dir - off]) {
        const nx = this.x + Math.cos(a) * len * Math.cos(off);
        const nz = this.z + Math.sin(a) * len * Math.cos(off);
        if (bounds(nx, nz)) {
          this.x = nx;
          this.z = nz;
          moved = true;
          break;
        }
      }
    }
    if (!moved) {
      this.speed = 0;
      return;
    }
    this.speed *= Math.pow(CAR.curbFriction, dt);
  }
}
