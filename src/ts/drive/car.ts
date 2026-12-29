import { CAR, type Handling } from '../config';

/**
 * What the player asks for: `accel` from -1 (brake, then reverse) to 1 (throttle), `steer` from
 * -1 (left) to 1 (right), and the speed limit of the road (m/s), past which the throttle eases off.
 */
export interface CarInput {
  accel: number;
  steer: number;
  limit?: number;
}

/** Whether the car may stand at (x, z) facing `heading` (on the layer it is on: see `carBody`). */
export type CarBounds = (x: number, z: number, heading: number) => boolean;

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * A simple car (docs/design.md §7, Phase D.2): a bicycle model with throttle,
 * brakes, reverse, coasting, steering that tightens less at speed, and limited grip (understeer).
 * It slides along what it grazes and bumps softly into what it hits head-on (Phase D.5).
 * Coordinates as everywhere: x east, z south; heading is atan2(dz, dx), so turning right raises it.
 */
export class Car {
  /** Signed speed along the heading, m/s (negative = reversing). */
  speed = 0;
  /** Front-wheel angle, radians (positive = right). */
  wheel = 0;
  /** Sideways acceleration in the last step, m/s² (positive = pushed left in a right turn). */
  lateral = 0;
  /** Speed of the last hit, m/s, until the camera reads it and sets it back to 0. */
  bump = 0;

  constructor(
    public x: number,
    public z: number,
    public heading: number,
    protected readonly spec: Handling = CAR,
  ) {}

  /** The size of its body, meters. */
  get length(): number {
    return this.spec.length;
  }

  get width(): number {
    return this.spec.width;
  }

  step(dt: number, input: CarInput, bounds: CarBounds) {
    // pedals: up and down brake first when the car rolls the other way, then drive that way
    const a = clamp(input.accel, -1, 1);
    const v = this.speed;
    let nv = v;
    if (a > 0) {
      if (v < 0) nv = Math.min(0, v + this.spec.brake * a * dt);
      else {
        const ease = input.limit !== undefined && v >= input.limit ? this.spec.overLimitAccel : 1;
        nv = v + this.spec.accel * ease * a * (1 - Math.max(v, 0) / this.spec.topSpeed) * dt;
      }
    } else if (a < 0) {
      if (v > 0) nv = Math.max(0, v + this.spec.brake * a * dt);
      else nv = v + this.spec.reverseAccel * a * (1 - Math.max(-v, 0) / this.spec.reverseSpeed) * dt;
    }
    // rolling resistance (when coasting) and air drag oppose the motion
    const resist = (a === 0 ? this.spec.coast : 0) + this.spec.drag * nv * nv;
    if (Math.abs(nv) <= resist * dt) nv = a === 0 ? 0 : nv;
    else nv -= Math.sign(nv) * resist * dt;
    this.speed = clamp(nv, -this.spec.reverseSpeed, this.spec.topSpeed);

    // a pose that is already blocked (it should not happen) must not trap the car: let it move out
    const h0 = this.heading;
    const stuck = !bounds(this.x, this.z, h0);

    const yaw = this.turn(dt, clamp(input.steer, -1, 1));
    this.lateral = yaw * this.speed;
    this.heading += yaw * dt;

    const h = this.heading;
    const dx = Math.cos(h) * this.speed * dt;
    const dz = Math.sin(h) * this.speed * dt;
    if (stuck || bounds(this.x + dx, this.z + dz, h)) {
      this.x += dx;
      this.z += dz;
      return;
    }
    // a glancing touch slides along the obstacle: try directions turned 15° and 30° from the motion,
    // either way, and keep the part of the step along the first free one, losing some speed
    const len = Math.hypot(dx, dz);
    const dir = Math.atan2(dz, dx);
    for (let k = 1; k <= this.spec.grazeSteps; k++) {
      const off = (k * Math.PI) / 12;
      for (const a of [dir + off, dir - off]) {
        const nx = this.x + Math.cos(a) * len * Math.cos(off);
        const nz = this.z + Math.sin(a) * len * Math.cos(off);
        if (bounds(nx, nz, h)) {
          this.x = nx;
          this.z = nz;
          this.speed *= Math.pow(this.spec.grazeFriction, dt);
          return;
        }
      }
    }
    // a real hit: a soft bump. The car stays put, bounces back a little and the camera feels it
    this.heading = h0;
    this.bump = Math.abs(this.speed);
    this.speed = -Math.sign(this.speed) * Math.min(Math.abs(this.speed) * this.spec.rebound, this.spec.maxRebound);
  }

  /** Steers and returns how fast the car turns, radians per second (positive = right). */
  protected turn(dt: number, steer: number): number {
    const { spec } = this;
    this.turnWheel(dt, steer);
    // bicycle model, capped by grip: past maxLateral the car turns less than the wheels ask
    const yaw = (this.speed * Math.tan(this.wheel)) / spec.wheelbase;
    const grip = spec.maxLateral / Math.max(Math.abs(this.speed), 0.1);
    return clamp(yaw, -grip, grip);
  }

  /** The most the front wheels turn at this speed: less lock the faster it goes. */
  protected get lock(): number {
    return this.spec.maxWheelAngle / (1 + Math.abs(this.speed) / this.spec.steerFade);
  }

  /** The front wheels turn towards the input. */
  protected turnWheel(dt: number, steer: number) {
    const step = this.spec.steerRate * dt;
    this.wheel += clamp(steer * this.lock - this.wheel, -step, step);
  }
}
