import { describe, expect, it } from 'vitest';
import { CYCLE, type Placed, SignalTiming } from './timing';

describe('SignalTiming', () => {
  // an intersection at x = 300: one signal for the eastbound road, one for the cross street
  const east: Placed = [300, 0, 0];
  const cross: Placed = [304, 6, Math.PI / 2];
  // another intersection, far away
  const far: Placed = [900, 0, 0];

  it('the cross street runs half a cycle out of phase', () => {
    const timing = new SignalTiming([east, cross], () => 0.3);
    for (const t of [0, 7, 19, 41]) expect((timing.phase(1, t) - timing.phase(0, t) + CYCLE) % CYCLE).toBeCloseTo(CYCLE / 2);
  });

  it('each intersection starts at its own point in the cycle', () => {
    const starts = [0.1, 0.6];
    const timing = new SignalTiming([east, far], () => starts.shift()!);
    expect((timing.phase(1, 0) - timing.phase(0, 0) + CYCLE) % CYCLE).toBeCloseTo(CYCLE / 2);
  });
});
