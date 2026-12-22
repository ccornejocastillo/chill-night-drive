import * as THREE from 'three';
import { CAR, DRIVE } from '../config';
import { Surface } from '../city/surface';
import { Terrain } from '../city/terrain';
import { ELEVATED, type Road } from '../types';
import { Car, type CarBounds, type CarInput } from './car';
import { DECKS } from './obstacles';
import type { Pilot } from './pilot';
import { Ride } from './ride';
import type { RoadFinder } from './roads';

/**
 * The player drives (Drive mode, Phase D.2): the car follows the input, goes anywhere but through
 * obstacles (Phase D.5) and reads the speed limit and street name from the nearest road.
 */
export class ManualPilot implements Pilot {
  readonly car: Car;
  /** Index of the road under the car, or -1 between roads. */
  road = -1;
  private roll = 0;
  /** How hard the last hit was, 0–1, fading away; nods the camera. */
  private jolt = 0;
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
  ) {
    this.car = new Car(start.x, start.z, start.heading);
    this.ride = new Ride(surface);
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
    return this.car.wheel;
  }

  get limit(): number {
    return this.roads[this.road]?.[6] || DRIVE.defaultLimit;
  }

  update(dt: number) {
    this.car.step(dt, { ...this.input(), limit: this.limit / 3.6 }, this.bounds);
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

  /** The camera at the driver's seat, looking ahead, leaning a little with the sideways push. */
  placeCamera(camera: THREE.PerspectiveCamera, dt: number) {
    const { x, z, heading } = this.car;
    const fx = Math.cos(heading);
    const fz = Math.sin(heading);
    // left of travel is (fz, -fx)
    const sx = x + fz * CAR.seatOffset;
    const sz = z - fx * CAR.seatOffset;
    const { eye, look } = this.ride.place(sx, sz, sx + fx * 16, sz + fz * 16, dt);
    this.level.y = this.ride.level;
    camera.position.set(sx, eye, sz);
    this.look.set(sx + fx * 16, look, sz + fz * 16);
    camera.lookAt(this.look);
    const target = Math.max(-DRIVE.maxRoll, Math.min(DRIVE.maxRoll, (this.car.lateral / 9.8) * 0.12));
    this.roll += (target - this.roll) * Math.min(1, dt * 2.5);
    camera.rotateZ(this.roll);
    if (this.jolt > 0.001) {
      camera.rotateX(-this.jolt * CAR.jolt);
      this.jolt *= Math.exp(-dt * CAR.joltFade);
    } else this.jolt = 0;
  }
}
