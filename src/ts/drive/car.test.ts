import { describe, expect, it } from 'vitest';
import { CAR } from '../config';
import { Car, type CarBounds, type CarInput } from './car';

const open: CarBounds = () => true;
const DT = 1 / 60;

/** Runs the car for `seconds` with the same input. */
function drive(car: Car, input: CarInput, seconds: number, bounds: CarBounds = open, each?: () => void) {
  for (let t = 0; t < seconds; t += DT) {
    car.step(DT, input, bounds);
    each?.();
  }
}

describe('Car', () => {
  it('speeds up towards about 120 km/h and never goes faster', () => {
    const car = new Car(0, 0, 0);
    let top = 0;
    drive(car, { accel: 1, steer: 0 }, 120, open, () => (top = Math.max(top, car.speed)));
    expect(car.speed * 3.6).toBeGreaterThan(110);
    expect(top <= CAR.topSpeed).toBe(true);
    // driving east: x grows, z stays
    expect(car.x).toBeGreaterThan(1000);
    expect(car.z).toBeCloseTo(0);
  });

  it('with ↑ held, reaches the speed limit and then creeps past it slowly', () => {
    const limit = 50 / 3.6;
    const car = new Car(0, 0, 0);
    let reached = -1;
    let t = 0;
    drive(car, { accel: 1, steer: 0, limit }, 15, open, () => {
      t += DT;
      if (reached < 0 && car.speed >= limit) reached = t;
    });
    expect(reached > 0 && reached < 10).toBe(true);
    // five seconds after reaching it, still close to the limit
    expect(car.speed * 3.6 < 58).toBe(true);
    // but holding on, the car does go faster
    drive(car, { accel: 1, steer: 0, limit }, 60);
    expect(car.speed * 3.6).toBeGreaterThan(65);
  });

  it('brakes to a stop without rolling back, then reverses slowly', () => {
    const car = new Car(0, 0, 0);
    drive(car, { accel: 1, steer: 0 }, 10);
    // holding down: the car stops (passes through exactly 0, no jump into reverse), then backs up
    let stopped = false;
    let last = car.speed;
    drive(car, { accel: -1, steer: 0 }, 5, open, () => {
      if (car.speed === 0) stopped = true;
      expect(last - car.speed <= (CAR.brake + 1) / 60).toBe(true);
      last = car.speed;
    });
    expect(stopped).toBe(true);
    drive(car, { accel: -1, steer: 0 }, 10);
    expect(car.speed).toBeCloseTo(-CAR.reverseSpeed, 0);
  });

  it('coasts to a stop with no pedal', () => {
    const car = new Car(0, 0, 0);
    drive(car, { accel: 1, steer: 0 }, 5);
    drive(car, { accel: 0, steer: 0 }, 120);
    expect(car.speed).toBe(0);
  });

  it('turns right with right steering (heading grows: east towards south)', () => {
    const car = new Car(0, 0, 0);
    drive(car, { accel: 1, steer: 0 }, 3);
    drive(car, { accel: 0.3, steer: 1 }, 1);
    expect(car.heading).toBeGreaterThan(0.2);
    expect(car.wheel).toBeGreaterThan(0);
    expect(car.z).toBeGreaterThan(0);
  });

  it('does not turn while standing still', () => {
    const car = new Car(0, 0, 0);
    drive(car, { accel: 0, steer: 1 }, 2);
    expect(car.heading).toBe(0);
  });

  it('turns less at high speed: grip limits the sideways push', () => {
    const car = new Car(0, 0, 0);
    drive(car, { accel: 1, steer: 0 }, 60);
    let push = 0;
    drive(car, { accel: 1, steer: 1 }, 3, open, () => (push = Math.max(push, Math.abs(car.lateral))));
    expect(push <= CAR.maxLateral + 1e-9).toBe(true);
  });

  it('slides along a wall it grazes instead of crossing it', () => {
    // a wall along z = 5; the car heads into it at a shallow angle
    const wall: CarBounds = (_x, z) => z < 5;
    const car = new Car(0, 0, 0.3);
    drive(car, { accel: 1, steer: 0 }, 6, wall);
    expect(car.z < 5).toBe(true);
    expect(car.x).toBeGreaterThan(10);
    // and loses speed to the friction
    const free = new Car(0, 0, 0.3);
    drive(free, { accel: 1, steer: 0 }, 6);
    expect(free.speed).toBeGreaterThan(car.speed);
  });

  it('slides along a wall at any angle, not only along the x and z axes', () => {
    // a wall along a line at 30°; the car heads into it at a shallow angle
    const a = Math.PI / 6;
    const wall: CarBounds = (x, z) => -Math.sin(a) * x + Math.cos(a) * z < 3;
    const car = new Car(0, 0, a + 0.4);
    drive(car, { accel: 1, steer: 0 }, 6, wall);
    expect(Math.hypot(car.x, car.z)).toBeGreaterThan(15);
    expect(car.speed).toBeGreaterThan(0);
  });

  it('bumps softly into what it hits head-on: it stops, bounces back a little and reports the hit', () => {
    const wall: CarBounds = (x) => x < 30;
    const car = new Car(0, 0, 0);
    let hit = 0;
    let rebound = 0;
    drive(car, { accel: 1, steer: 0 }, 8, wall, () => {
      if (car.bump > 0 && !hit) [hit, rebound] = [car.bump, car.speed];
    });
    expect(car.x < 30).toBe(true);
    expect(hit).toBeGreaterThan(5);
    expect(rebound < 0 && rebound >= -CAR.maxRebound).toBe(true);
  });

  it('a hit at 45° is a bump, not a slide', () => {
    const wall: CarBounds = (_x, z) => z < 5;
    const car = new Car(0, 0, Math.PI / 4);
    let bumped = false;
    drive(car, { accel: 1, steer: 0 }, 4, wall, () => (bumped ||= car.bump > 0));
    expect(bumped).toBe(true);
    expect(car.z < 5).toBe(true);
  });

  it('checks the turned body: it does not spin into a wall', () => {
    // free only while the heading stays under 0.1 rad (as if the nose would swing into something)
    const narrow: CarBounds = (_x, _z, h) => Math.abs(h) < 0.1;
    const car = new Car(0, 0, 0);
    drive(car, { accel: 1, steer: 1 }, 3, narrow);
    expect(Math.abs(car.heading) < 0.1).toBe(true);
  });

  it('can always drive out of a pose that is already blocked', () => {
    const car = new Car(0, 0, 0);
    drive(car, { accel: 1, steer: 0 }, 2, () => false);
    expect(car.x).toBeGreaterThan(1);
  });
});
