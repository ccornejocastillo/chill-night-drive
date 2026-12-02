import type * as THREE from 'three';

/** How the car is driven, chosen on entry and fixed for the visit (docs/design.md §7, Phase D). */
export type Mode = 'relaxed' | 'drive';

/**
 * Whoever drives the car: the autopilot (Relaxed) or the player (Drive). Both give the same
 * outputs, so the camera, steering wheel, needles and mirrors work with either.
 */
export interface Pilot {
  /** Speed, m/s. */
  readonly speed: number;
  /** Steering, radians (positive = turning right). Drives the steering wheel. */
  readonly steer: number;
  /** Speed limit of the road under the car, km/h. */
  readonly limit: number;
  /** Moves the car forward by `dt` seconds. */
  update(dt: number): void;
  /** Puts the camera at the driver's eyes. */
  placeCamera(camera: THREE.PerspectiveCamera, dt: number): void;
}
