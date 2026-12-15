import { describe, expect, it } from 'vitest';
import { SIGNALS } from '../config';
import { Route } from '../route/route';
import { CYCLE, type Placed, SignalTiming } from './timing';

/** A route through `corners`, sampled every 2 m. */
function path(...corners: [number, number][]): Route {
  const flat: number[] = [];
  for (let i = 0; i + 1 < corners.length; i++) {
    const [ax, az] = corners[i];
    const [bx, bz] = corners[i + 1];
    const n = Math.round(Math.hypot(bx - ax, bz - az) / 2);
    for (let k = i ? 1 : 0; k <= n; k++) flat.push(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n);
  }
  return new Route(flat, [[0, 'Test']], new Array(flat.length / 2).fill(0));
}

/**
 * Drives the route at 12 m/s, updating the lights every 0.25 s like the game does; calls `at` with
 * the time whenever the car passes within 2 m of a signal.
 */
function drive(timing: SignalTiming, route: Route, signals: Placed[], at: (i: number, t: number) => void) {
  const passed = new Set<number>();
  for (let t = 0, s = 0; s < route.length - 1; t += 0.25, s += 3) {
    timing.clearAhead(t, route, s);
    const car = route.at(s);
    signals.forEach(([x, z], i) => {
      if (!passed.has(i) && Math.hypot(x - car.x, z - car.y) < 6) {
        passed.add(i);
        at(i, t);
      }
    });
  }
}

const green = (c: number) => c < SIGNALS.green;

describe('SignalTiming', () => {
  // an intersection at x = 300: one signal for the eastbound road, one for the cross street
  const east: Placed = [300, 0, 0];
  const cross: Placed = [304, 6, Math.PI / 2];

  it('the cross street runs half a cycle out of phase', () => {
    const timing = new SignalTiming([east, cross], () => 0.3);
    for (const t of [0, 7, 19, 41]) expect((timing.phase(1, t) - timing.phase(0, t) + CYCLE) % CYCLE).toBeCloseTo(CYCLE / 2);
  });

  it('the car never runs a red, whatever the starting phase', () => {
    for (let k = 0; k < 30; k++) {
      const timing = new SignalTiming([east, cross], () => k / 30);
      let ok = false;
      drive(timing, path([0, 0], [800, 0]), [east, cross], (i, t) => {
        if (i === 0) ok = green(timing.phase(0, t));
      });
      expect(ok).toBe(true);
    }
  });

  it('a turn inside the intersection: the second signal follows the first, then goes back to its own axis', () => {
    // in on the eastbound road, then right (south, +z) at x = 300, past a signal on the south arm
    const south: Placed = [298, 14, Math.PI / 2];
    for (let k = 0; k < 30; k++) {
      const timing = new SignalTiming([east, south], () => k / 30);
      const seen: boolean[] = [];
      drive(timing, path([0, 0], [300, 0], [300, 400]), [east, south], (i, t) => {
        seen[i] = green(timing.phase(i, t));
      });
      expect(seen).toEqual([true, true]);
      // far past the intersection, the two axes alternate again
      timing.clearAhead(500, path([300, 300], [300, 700]), 0);
      expect((timing.phase(1, 500) - timing.phase(0, 500) + CYCLE) % CYCLE).toBeCloseTo(CYCLE / 2);
    }
  });

  it('signals of other roads are left alone', () => {
    const elsewhere: Placed = [300, 200, 0];
    const timing = new SignalTiming([east, elsewhere], () => 0.5);
    const before = timing.phase(1, 10);
    timing.clearAhead(10, path([0, 0], [800, 0]), 250);
    expect(timing.phase(1, 10)).toBe(before);
  });
});
