import { type Handling, type VehicleName, VEHICLES } from '../config';
import type { CarBounds, CarInput } from '../drive/car';
import { ManualPilot } from '../drive/manual';
import type { RoadFinder } from '../drive/roads';
import type { Road } from '../types';
import type { Surface } from '../city/surface';

/** What driving needs: where the car may be, the roads (limits) and street names. */
export interface DriveKit {
  /** For a body of a vehicle's size. */
  bounds: (body: Handling) => CarBounds;
  finder: RoadFinder;
  roads: Road[];
  names: string[];
  /** What the car drives on: the ground and the bridges' decks. */
  surface: Surface;
  /** The height of the surface under the car (NaN until known): which layer it is on, for `bounds`. */
  level: { y: number };
}

/** Where the car stands: a point and the way it faces (atan2(dz, dx)). */
export interface Pose {
  x: number;
  z: number;
  heading: number;
}

export interface SessionDeps {
  drive: DriveKit;
  /** The player's input; called once, when the game starts. */
  input: () => () => CarInput;
  /** What the player starts in (the car when absent). */
  vehicle?: VehicleName;
  /** Hides a jump: black out, call `swap`, fade back in. Until `swap` runs, no other fade starts. */
  fade: (swap: () => void) => void;
}

/**
 * The state of a game in progress (docs/design.md §7, Phase D): the player's car, the pause and the
 * game clock. No DOM and no rendering, so it is tested on its own; main.ts reads it every frame to
 * draw the world.
 */
export class Session {
  /** The player's car; null until the game starts. */
  manual: ManualPilot | null = null;
  paused = false;
  /** Game clock in seconds; stops while paused (traffic lights, rain). */
  clock = 0;
  private fading = false;
  private playerInput: (() => CarInput) | null = null;
  /** What the player drives, or will from the next time they take the wheel. */
  private vehicle: VehicleName;

  constructor(private readonly deps: SessionDeps) {
    this.vehicle = deps.vehicle ?? 'car';
  }

  /** Whether the game moves: it has started and is not paused. */
  get running(): boolean {
    return !this.paused && this.manual !== null;
  }

  /** Starts the game: the car stands, stopped, at `at` (the city's start, already in its lane). */
  start(at: Pose) {
    if (this.manual) return;
    this.takeWheel(at);
  }

  /**
   * Fast travel (the big map): behind a fade, the car stands still on the street at (x, z) facing
   * `heading`. Returns whether the trip started.
   */
  travelTo(x: number, z: number, heading: number): boolean {
    if (!this.manual || this.fading) return false;
    this.fadeThrough(() => this.takeWheel({ x, z, heading }));
    return true;
  }

  /** Sits in another vehicle at once, on the spot, with no fade: while choosing one, before the drive. */
  sit(vehicle: VehicleName) {
    if (!this.manual || vehicle === this.manual.vehicle) return;
    this.vehicle = vehicle;
    const { x, z, heading } = this.manual.car;
    this.takeWheel({ x, z, heading });
  }

  /** Changes to another vehicle, behind a fade, stopped where the player is. Returns whether it started. */
  change(vehicle: VehicleName): boolean {
    if (!this.manual || this.fading || vehicle === this.manual.vehicle) return false;
    this.fadeThrough(() => this.sit(vehicle));
    return true;
  }

  /** One frame: the clock and the car. */
  step(dt: number) {
    if (!this.running) return;
    this.clock += dt;
    this.manual!.update(dt);
  }

  private takeWheel(at: Pose) {
    const kit = this.deps.drive;
    this.playerInput ??= this.deps.input();
    this.manual = new ManualPilot(at, this.playerInput, kit.bounds(VEHICLES[this.vehicle].handling), kit.roads, kit.finder, kit.surface, kit.level, this.vehicle);
  }

  private fadeThrough(swap: () => void) {
    if (this.fading) return;
    this.fading = true;
    this.deps.fade(() => {
      swap();
      this.fading = false;
    });
  }
}
