import { DRIVE, VEHICLES } from '../config';
import type { Surface } from '../city/surface';

/**
 * The driver's eye over a road with slopes (docs/design.md §4.6): the seat follows the surface
 * under it, and the point the driver looks at follows the surface ahead, so the view pitches with
 * the road. Both are smoothed a little, so the 10 m terrain grid never shows as a kink; a jump
 * (a fast travel) is taken at once.
 */
export class Ride {
  private seat = NaN;
  private ahead = NaN;
  /** The height of the surface under the seat, unsmoothed (NaN until placed): which layer the car is on. */
  level = NaN;

  constructor(
    private readonly surface: Surface,
    private readonly eyes: { eyeHeight: number; lookHeight: number } = VEHICLES.car,
  ) {}

  /** Eye and look-at heights for a seat at (x, z) looking at (lx, lz). */
  place(x: number, z: number, lx: number, lz: number, dt: number): { eye: number; look: number } {
    // the layer is the one the seat is on: on a deck the car keeps to the deck, under it to the street
    const s = this.surface.under(x, z, this.seat);
    // ahead, the road the car is on: past a deck's edge, or over a spiral's lower turn, the surface
    // there is far below, and the view would dive at it
    const reach = Math.hypot(lx - x, lz - z) * DRIVE.rideLookGrade;
    const a = Math.min(s + reach, Math.max(s - reach, this.surface.under(lx, lz, this.seat)));
    this.level = s;
    const follow = (now: number, target: number, rate: number) =>
      Number.isNaN(now) || Math.abs(target - now) > DRIVE.rideJump ? target : now + (target - now) * Math.min(1, dt * rate);
    this.seat = follow(this.seat, s, DRIVE.rideSeat);
    this.ahead = follow(this.ahead, a, DRIVE.rideLook);
    return { eye: this.seat + this.eyes.eyeHeight, look: this.ahead + this.eyes.lookHeight };
  }

  /** The road's height under the seat, smoothed as the view is, and how it climbs ahead (rise over run). */
  get floor(): number {
    return this.seat;
  }

  get climb(): number {
    return (this.ahead - this.seat) / 16;
  }

  /** The grade under the car along its heading (rise over run, positive uphill). */
  grade(x: number, z: number, heading: number): number {
    const fx = Math.cos(heading);
    const fz = Math.sin(heading);
    const y = this.seat;
    return (this.surface.under(x + fx, z + fz, y) - this.surface.under(x - fx, z - fz, y)) / 2;
  }
}
