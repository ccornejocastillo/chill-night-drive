import { CAR, DRIVE } from '../config';
import type { CarBounds, CarInput } from '../drive/car';
import { ManualPilot } from '../drive/manual';
import type { Mode, Pilot } from '../drive/pilot';
import type { RoadFinder } from '../drive/roads';
import type { Driver } from '../route/driver';
import type { Route } from '../route/route';
import type { Road } from '../types';
import type { Surface } from '../city/surface';

/** What Drive mode needs: where the car may be, the roads (limits) and street names. */
export interface DriveKit {
  bounds: CarBounds;
  finder: RoadFinder;
  roads: Road[];
  names: string[];
  /** What the car drives on: the ground and the bridges' decks. */
  surface: Surface;
  /** The height of the surface under the car (NaN until known): which layer it is on, for `bounds`. */
  level: { y: number };
}

/** The routes the autopilot drives: the next one from where it is, or one from wherever the car is. */
export interface RoutePlanner {
  next(current: Route, fromS: number): Route | null;
  from(x: number, z: number, heading: number): Route | null;
}

export interface SessionDeps {
  driver: Driver;
  planner: RoutePlanner;
  /** Null without Drive mode (Relaxed only). */
  drive: DriveKit | null;
  /** The player's input; called once, the first time the player takes the wheel. */
  input: () => () => CarInput;
  /** Hides a jump: black out, call `swap`, fade back in. Until `swap` runs, no other fade starts. */
  fade: (swap: () => void) => void;
}

/**
 * The state of a game in progress (docs/design.md §7, Phase D): the mode, who drives, the pause,
 * the game clock and the autopilot's routes. No DOM and no rendering, so it is tested on its own;
 * main.ts reads it every frame to draw the world.
 */
export class Session {
  /** Set when the game starts; nothing moves until then. */
  mode: Mode | null = null;
  /** The player's car in Drive mode, null in Relaxed. */
  manual: ManualPilot | null = null;
  paused = false;
  /** Game clock in seconds; stops while paused (traffic lights, rain). */
  clock = 0;
  /** Whether the next route has already been requested for the current one. */
  private chained = false;
  private fading = false;
  private playerInput: (() => CarInput) | null = null;

  constructor(private readonly deps: SessionDeps) {}

  get driver(): Driver {
    return this.deps.driver;
  }

  /** Who drives now: the player in Drive mode, the autopilot otherwise. */
  get pilot(): Pilot {
    return this.manual ?? this.deps.driver;
  }

  /** Whether the game moves: a mode is chosen and it is not paused. */
  get running(): boolean {
    return !this.paused && this.mode !== null;
  }

  /** Whether a mode switch is possible (the city supports Drive mode). */
  get canSwitch(): boolean {
    return this.deps.drive !== null;
  }

  /**
   * Starts the game in a mode. Drive starts, stopped, at `at` (the city's start, already in its lane)
   * or else where the first route starts.
   */
  choose(mode: Mode, at?: { x: number; z: number; heading: number }) {
    if (this.mode) return;
    if (mode === 'drive' && this.deps.drive) {
      if (at) this.takeWheel(at.x, at.z, at.heading, 0);
      else {
        const r = this.driver.route;
        const p = r.at(0);
        this.takeWheel(p.x, p.y, r.heading(4), 0);
      }
    }
    this.mode = this.manual ? 'drive' : 'relaxed';
  }

  /** Swaps in a new route that starts where the car is now, so there is no jump (Relaxed only). */
  newRoute(): boolean {
    if (this.mode !== 'relaxed') return false;
    const r = this.deps.planner.next(this.driver.route, this.driver.s);
    if (!r) return false;
    this.driver.route = r;
    this.driver.s = 0;
    this.chained = false;
    return true;
  }

  /**
   * Switches mode while driving. Relaxed → Drive: the player takes the car where the autopilot has
   * it (`seat`, the camera's position), at the same speed, with no jump. Drive → Relaxed: the
   * autopilot starts a route on the nearest street going the car's way; the car moves onto it
   * behind a fade. Returns whether the switch started.
   */
  switchMode(seat: { x: number; z: number }): boolean {
    if (!this.mode || !this.deps.drive || this.fading) return false;
    const driver = this.driver;
    if (this.mode === 'relaxed') {
      // the car stands where the driver's seat is, minus the seat offset to the left of travel
      const h = driver.route.heading(driver.s);
      this.takeWheel(seat.x - Math.sin(h) * CAR.seatOffset, seat.z + Math.cos(h) * CAR.seatOffset, h, driver.v);
      this.mode = 'drive';
      return true;
    }
    const car = this.manual?.car;
    if (!car) return false;
    const r = this.deps.planner.from(car.x, car.z, car.heading);
    if (!r) return false;
    const start = nearestS(r, car.x, car.z);
    const speed = Math.max(0, car.speed);
    this.fadeThrough(() => {
      driver.route = r;
      driver.s = start;
      driver.v = speed;
      this.chained = false;
      this.manual = null;
      this.mode = 'relaxed';
    });
    return true;
  }

  /**
   * Fast travel (the big map): behind a fade, the car stands still on the street at (x, z) facing
   * `heading`. In Drive mode the player takes it from there; in Relaxed the autopilot starts a
   * route from there. Returns whether the trip started.
   */
  travelTo(x: number, z: number, heading: number): boolean {
    if (!this.mode || this.fading) return false;
    if (this.manual) {
      this.fadeThrough(() => this.takeWheel(x, z, heading, 0));
      return true;
    }
    const r = this.deps.planner.from(x, z, heading);
    if (!r) return false;
    const driver = this.driver;
    this.fadeThrough(() => {
      driver.route = r;
      driver.s = nearestS(r, x, z);
      driver.v = 0;
      this.chained = false;
    });
    return true;
  }

  /** One frame: the clock, the pilot, and in Relaxed the next route before this one ends. */
  step(dt: number) {
    if (!this.running) return;
    this.clock += dt;
    this.pilot.update(dt);
    if (this.manual) return;
    const d = this.driver;
    // chain the next route well before this one ends
    if (!this.chained && d.s > d.route.length - DRIVE.chainBeforeEnd) {
      this.chained = true;
      this.newRoute();
    }
    // fallback if no new route could be found: fade out, start over, fade in
    if (d.s > d.route.length - DRIVE.fadeBeforeEnd)
      this.fadeThrough(() => {
        d.s = 0;
        d.v = 0;
        this.chained = false;
      });
  }

  private takeWheel(x: number, z: number, heading: number, speed: number) {
    const kit = this.deps.drive;
    if (!kit) return;
    this.playerInput ??= this.deps.input();
    this.manual = new ManualPilot({ x, z, heading }, this.playerInput, kit.bounds, kit.roads, kit.finder, kit.surface, kit.level);
    this.manual.car.speed = speed;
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

/** Distance along `r` (within its first 200 m) of the point nearest to (x, z). */
function nearestS(r: Route, x: number, z: number): number {
  let best = Infinity;
  let at = 0;
  for (let s = 0; s < Math.min(r.length, 200); s++) {
    const q = r.at(s);
    const d = Math.hypot(q.x - x, q.y - z);
    if (d < best) [best, at] = [d, s];
  }
  return at;
}
