import { describe, expect, it } from 'vitest';
import { ENGINES, type VehicleName, VEHICLES } from '../config';
import { Engine } from './engine';

const run = (e: Engine, seconds: number, speed: (t: number) => number, throttle: number, each?: () => void) => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    e.update(1 / 60, speed(t), throttle);
    each?.();
  }
};

describe.each(Object.keys(ENGINES) as VehicleName[])('the engine of the %s', (name) => {
  const spec = ENGINES[name];
  const top = VEHICLES[name].handling.topSpeed;

  it('starts with a flare and settles at idle', () => {
    const e = new Engine(name);
    let most = 0;
    run(e, 4, () => 0, 0, () => (most = Math.max(most, e.rpm)));
    expect(most).toBeGreaterThan(spec.idle * 1.4);
    expect(e.rpm).toBeCloseTo(spec.idle, -1);
    expect(e.gear).toBe(1);
  });

  it('goes up through all its gears flat out, inside its limits, and back down to first', () => {
    const e = new Engine(name);
    const seen = new Set<number>();
    run(e, 30, (t) => (top * t) / 30, 1, () => {
      seen.add(e.gear);
      expect(e.rpm).toBeLessThanOrEqual(spec.limit);
    });
    expect(seen.size).toBe(spec.gears.length);
    run(e, 30, (t) => top * (1 - t / 30), 0);
    expect(e.gear).toBe(1);
  });

  it('does not hunt between two gears at a steady speed', () => {
    for (let v = 3; v < top; v += 1.7)
      for (const throttle of [0, 0.35, 1]) {
        const e = new Engine(name);
        run(e, 6, () => v, throttle);
        const gear = e.gear;
        run(e, 4, () => v, throttle, () => expect(e.gear).toBe(gear));
      }
  });

  it('changes up sooner when driven gently', () => {
    const gearAt = (throttle: number) => {
      const e = new Engine(name);
      run(e, 5, () => 11, throttle);
      return e.gear;
    };
    expect(gearAt(0.2)).toBeGreaterThan(gearAt(1));
  });
});
