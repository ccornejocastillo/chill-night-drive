import { describe, expect, it } from 'vitest';
import { MOTORCYCLE } from '../config';
import type { CarInput } from './car';
import { Motorcycle } from './motorcycle';

const DT = 1 / 60;

function ride(bike: Motorcycle, input: CarInput, seconds: number, each?: () => void) {
  for (let t = 0; t < seconds - 1e-9; t += DT) {
    bike.step(DT, input, () => true);
    each?.();
  }
}

/** A motorcycle already going at `kmh`. */
function at(kmh: number) {
  const bike = new Motorcycle(0, 0, 0);
  bike.speed = kmh / 3.6;
  return bike;
}

describe('Motorcycle', () => {
  it('leans into the turn: right steering leans it right and turns it right', () => {
    const bike = at(50);
    ride(bike, { accel: 0.2, steer: 1 }, 1.5);
    expect(bike.lean).toBeGreaterThan(0.4);
    expect(bike.heading).toBeGreaterThan(0.3);
    const left = at(50);
    ride(left, { accel: 0.2, steer: -1 }, 1.5);
    expect(left.lean).toBeCloseTo(-bike.lean);
    expect(left.heading).toBeCloseTo(-bike.heading);
  });

  it('takes a moment to fall into the lean, never swings past it, and picks itself up', () => {
    const bike = at(60);
    ride(bike, { accel: 0.2, steer: 1 }, 0.15);
    expect(bike.lean).toBeLessThan(0.2);
    let most = 0;
    ride(bike, { accel: 0.2, steer: 1 }, 4, () => (most = Math.max(most, bike.lean)));
    const full = Math.atan(MOTORCYCLE.maxLateral / 9.8);
    expect(bike.lean).toBeCloseTo(full, 2);
    expect(most).toBeLessThan(full + 0.01);
    ride(bike, { accel: 0.2, steer: 0 }, 3);
    expect(Math.abs(bike.lean)).toBeLessThan(0.01);
    expect(Math.abs(bike.lateral)).toBeLessThan(0.1);
  });

  it('turns as tight as it leans once it is moving: sideways push = g tan(lean)', () => {
    const bike = at(70);
    ride(bike, { accel: 0.3, steer: 0.5 }, 3);
    expect(bike.lateral).toBeCloseTo(9.8 * Math.tan(bike.lean), 1);
    // half the stick is half the push
    expect(bike.lateral).toBeCloseTo(MOTORCYCLE.maxLateral / 2, 1);
  });

  it('at walking pace the handlebars turn it, almost upright', () => {
    const bike = at(6);
    ride(bike, { accel: 0, steer: 1 }, 1);
    expect(bike.bars).toBeGreaterThan(0.3);
    expect(bike.lean).toBeLessThan(0.2);
    expect(bike.heading).toBeGreaterThan(0.2);
    // at speed they hardly move
    const fast = at(80);
    ride(fast, { accel: 0.2, steer: 1 }, 2);
    expect(fast.bars).toBeLessThan(0.05);
  });

  it('stands still upright, whatever the steering', () => {
    const bike = new Motorcycle(0, 0, 0);
    ride(bike, { accel: 0, steer: 1 }, 2);
    expect(bike.lean).toBe(0);
    expect(bike.heading).toBe(0);
  });

  it('is quicker than the car, and is pushed backwards at walking pace', () => {
    const bike = new Motorcycle(0, 0, 0);
    ride(bike, { accel: 1, steer: 0 }, 5);
    expect(bike.speed * 3.6).toBeGreaterThan(45);
    ride(bike, { accel: -1, steer: 0 }, 8);
    expect(bike.speed).toBeLessThan(0);
    expect(bike.speed).toBeGreaterThanOrEqual(-MOTORCYCLE.reverseSpeed);
  });

  it('is steady at a low frame rate too', () => {
    const bike = at(50);
    let most = 0;
    for (let k = 0; k < 100; k++) {
      bike.step(0.05, { accel: 0.2, steer: 1 }, () => true);
      most = Math.max(most, bike.lean);
    }
    expect(most).toBeLessThan(Math.atan(MOTORCYCLE.maxLateral / 9.8) + 0.02);
  });
});
