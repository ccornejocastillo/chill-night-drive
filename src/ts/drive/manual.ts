import * as THREE from 'three';
import { CAR, DRIVE, MOTORCYCLE, type VehicleName, VEHICLES } from '../config';
import { Surface } from '../city/surface';
import { Terrain } from '../city/terrain';
import { ELEVATED, type Road } from '../types';
import { Car, type CarBounds, type CarInput } from './car';
import { Engine } from './engine';
import { Motorcycle } from './motorcycle';
import { DECKS } from './obstacles';
import { Ride } from './ride';
import type { RoadFinder } from './roads';

/**
 * The player drives (Phase D.2): the car (or the motorcycle) follows the input, goes anywhere but
 * through obstacles (Phase D.5) and reads the speed limit and street name from the nearest road.
 */
export class ManualPilot {
  readonly car: Car;
  /** Its engine, for the sound and the tachometer. */
  readonly engine: Engine;
  /** Index of the road under the car, or -1 between roads. */
  road = -1;
  private roll = 0;
  /** How hard the last hit was, 0–1, fading away; nods the camera. */
  private jolt = 0;
  /** Speeding up or braking, m/s², smoothed; pitches the camera. */
  private push = 0;
  private readonly look = new THREE.Vector3();
  private readonly ride: Ride;

  constructor(
    start: { x: number; z: number; heading: number },
    private readonly input: () => CarInput,
    private readonly bounds: CarBounds,
    private readonly roads: Road[],
    private readonly finder: RoadFinder,
    private readonly surface = new Surface(Terrain.flat),
    private readonly level: { y: number } = { y: NaN },
    readonly vehicle: VehicleName = 'car',
  ) {
    this.car = vehicle === 'motorcycle' ? new Motorcycle(start.x, start.z, start.heading) : new Car(start.x, start.z, start.heading);
    this.engine = new Engine(vehicle);
    this.ride = new Ride(surface, VEHICLES[vehicle]);
  }

  /** Whether the car is up on an elevated deck (true), under one (false), or neither (null: where a deck meets the ground). */
  private get onDeck(): boolean | null {
    const deck = this.surface.deckNear(this.car.x, this.car.z, this.level.y);
    if (deck === null || deck - this.surface.height(this.car.x, this.car.z) <= DECKS.off) return null;
    return this.level.y >= deck - DECKS.on;
  }

  get speed(): number {
    return Math.abs(this.car.speed);
  }

  get steer(): number {
    return this.car instanceof Motorcycle ? this.car.bars : this.car.wheel;
  }

  /** The eyes' height over the road, meters: lower as the motorcycle leans. */
  get eyeHeight(): number {
    return VEHICLES[this.vehicle].eyeHeight * Math.cos(this.lean * MOTORCYCLE.lean.head);
  }

  /** The road's height under the vehicle and how it climbs ahead, smoothed as the view is. */
  get floor(): { y: number; climb: number } {
    return { y: this.ride.floor, climb: this.ride.climb };
  }

  /** How far the motorcycle leans, radians (positive = right); a car does not. */
  get lean(): number {
    return this.car instanceof Motorcycle ? this.car.lean : 0;
  }

  get limit(): number {
    return this.roads[this.road]?.[6] || DRIVE.defaultLimit;
  }

  update(dt: number) {
    const before = this.car.speed;
    const input = this.input();
    this.car.step(dt, { ...input, limit: this.limit / 3.6 }, this.bounds);
    // past the limit the throttle eases off (see `CAR.overLimitAccel`): it is held at what keeps the speed
    const held = this.car.speed * 3.6 > this.limit ? 0.35 : 1;
    this.engine.update(dt, this.car.speed, this.car.speed < -0.1 ? Math.max(0, -input.accel) : Math.max(0, input.accel) * held);
    // (a hit is no braking: the jolt shows it)
    if (dt > 0 && !this.car.bump) this.push += ((this.car.speed - before) / dt - this.push) * Math.min(1, dt * 4);
    // a slope takes or gives a little speed (not at a standstill: the car does not roll away)
    if (Math.abs(this.car.speed) > 0.5) this.car.speed -= 9.8 * DRIVE.gravity * this.ride.grade(this.car.x, this.car.z, this.car.heading) * dt;
    // the road for the speed limit and the name: on a deck, the deck, not the street under it
    const deck = this.onDeck;
    const found = this.finder.nearest(this.car.x, this.car.z, CAR.roadSearch, (r) => deck === null || (this.roads[r][7] === ELEVATED) === deck);
    if (found >= 0) this.road = found;
    if (this.car.bump > 0) {
      this.jolt = Math.max(this.jolt, Math.min(1, this.car.bump / CAR.joltSpeed));
      this.car.bump = 0;
    }
  }

  /**
   * The camera at the driver's seat, looking ahead. In the car it leans out a little with the
   * sideways push. On the motorcycle it leans in with the bike, by the share the rider's head takes
   * (the head also swings in and comes down), and looks into the bend.
   */
  placeCamera(camera: THREE.PerspectiveCamera, dt: number) {
    const { x, z, heading } = this.car;
    const { handling, eyeHeight, dip } = VEHICLES[this.vehicle];
    const head = this.lean * MOTORCYCLE.lean.head;
    const fx = Math.cos(heading);
    const fz = Math.sin(heading);
    // left of travel is (fz, -fx)
    const left = handling.seatOffset - Math.sin(head) * eyeHeight;
    const sx = x + fz * left;
    const sz = z - fx * left;
    const gaze = heading + this.lean * MOTORCYCLE.lean.look;
    const [lx, lz] = [sx + Math.cos(gaze) * 16, sz + Math.sin(gaze) * 16];
    const { eye, look } = this.ride.place(sx, sz, lx, lz, dt);
    this.level.y = this.ride.level;
    const down = (1 - Math.cos(head)) * eyeHeight;
    camera.position.set(sx, eye - down, sz);
    this.look.set(lx, look - down, lz);
    camera.lookAt(this.look);
    if (this.vehicle === 'motorcycle') this.roll = -head;
    else {
      const target = Math.max(-DRIVE.maxRoll, Math.min(DRIVE.maxRoll, (this.car.lateral / 9.8) * 0.12));
      this.roll += (target - this.roll) * Math.min(1, dt * 2.5);
    }
    camera.rotateZ(this.roll);
    if (dip) camera.rotateX(this.push * dip);
    if (this.jolt > 0.001) {
      camera.rotateX(-this.jolt * CAR.jolt);
      this.jolt *= Math.exp(-dt * CAR.joltFade);
    } else this.jolt = 0;
  }
}
