import { CAMERA, DRIVE } from '../config';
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

  constructor(private readonly surface: Surface) {}

  /** Eye and look-at heights for a seat at (x, z) looking at (lx, lz). */
  place(x: number, z: number, lx: number, lz: number, dt: number): { eye: number; look: number } {
    const s = this.surface.height(x, z);
    const a = this.surface.height(lx, lz);
    const follow = (now: number, target: number, rate: number) =>
      Number.isNaN(now) || Math.abs(target - now) > DRIVE.rideJump ? target : now + (target - now) * Math.min(1, dt * rate);
    this.seat = follow(this.seat, s, DRIVE.rideSeat);
    this.ahead = follow(this.ahead, a, DRIVE.rideLook);
    return { eye: this.seat + CAMERA.eyeHeight, look: this.ahead + CAMERA.lookHeight };
  }

  /** The grade under the car along its heading (rise over run, positive uphill). */
  grade(x: number, z: number, heading: number): number {
    const fx = Math.cos(heading);
    const fz = Math.sin(heading);
    return (this.surface.height(x + fx, z + fz) - this.surface.height(x - fx, z - fz)) / 2;
  }
}
