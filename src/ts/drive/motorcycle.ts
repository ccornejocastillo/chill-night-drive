import { MOTORCYCLE } from '../config';
import { Car, clamp } from './car';

/** Sideways push per tangent of the lean, m/s²: gravity on a real motorcycle, more on this one (`MOTORCYCLE.lean.full`). */
const PULL = MOTORCYCLE.maxLateral / Math.tan(MOTORCYCLE.lean.full);

/**
 * The motorcycle (docs/design.md §5.4): the car's throttle, brakes and bumps, but it turns by
 * leaning. The steering asks for a lean, the bike falls into it and picks itself up again like a
 * heavy pendulum, and the lean sets how tight it turns (`PULL` · tan(lean) = v² / radius): tighter
 * than a real one for the same lean. At walking pace, where a lean turns nothing, the handlebars
 * steer it, as a bicycle.
 */
export class Motorcycle extends Car {
  /** How far it leans, radians (positive = right). */
  lean = 0;
  /** How far the handlebars are turned, radians (positive = right): a lot at walking pace, hardly at speed. */
  bars = 0;
  private leaning = 0;

  constructor(x: number, z: number, heading: number) {
    super(x, z, heading, MOTORCYCLE);
  }

  protected override turn(dt: number, steer: number): number {
    const { wheelbase, maxLateral, lean } = MOTORCYCLE;
    const v = this.speed;
    const byBars = super.turn(dt, steer);
    // the sideways push asked for: all the tires take, or what the front wheel can give when slow
    const push = v > 0 ? steer * Math.min(maxLateral, (v * v * Math.tan(this.lock)) / wheelbase) : 0;
    this.leaning += ((Math.atan(push / PULL) - this.lean) * lean.rate ** 2 - 2 * lean.rate * this.leaning) * dt;
    this.lean += this.leaning * dt;
    const t = clamp((v - lean.from) / (lean.to - lean.from), 0, 1);
    const byLean = (PULL * Math.tan(this.lean)) / Math.max(v, lean.from);
    const yaw = byBars + (byLean - byBars) * t;
    // the front wheel's angle that goes with that turn
    this.bars = this.wheel + (Math.atan((yaw * wheelbase) / Math.max(v, lean.from)) - this.wheel) * t;
    return yaw;
  }
}
