import { describe, expect, it } from 'vitest';
import type { P } from './geom';
import { startOn } from './start';

// a road running east along z = 0, 8 m wide, and one far away
const roads: { width: number; pts: P[] }[] = [
  { width: 4, pts: [[0, 500], [100, 500]] },
  { width: 8, pts: [[0, 0], [100, 0], [300, 0]] },
];

describe('startOn', () => {
  it('snaps to the nearest road and faces the way the line points', () => {
    const r = startOn(roads, [[50, 3], [0, 3]], 30)!;
    const [sx, sz, heading, road] = r.start;
    expect([sx, sz, road]).toEqual([50, 0, 1]);
    expect(Math.cos(heading)).toBeCloseTo(-1, 3);
    // heading west, the right-hand side is north (−z); the sign looks back east, at the car
    const [x, z, angle] = r.welcome;
    expect(x).toBeCloseTo(20, 1);
    expect(z).toBeCloseTo(-7, 1);
    expect(Math.cos(angle)).toBeCloseTo(1, 3);
  });

  it('walks along the road past its bends', () => {
    const r = startOn(roads, [[60, -2], [200, 0]], 100)!;
    expect(r.start[2]).toBeCloseTo(0, 3);
    // heading east, the right-hand side is south (+z)
    expect(r.welcome[0]).toBeCloseTo(160, 1);
    expect(r.welcome[1]).toBeCloseTo(7, 1);
  });

  it('puts the sign on the left when asked', () => {
    const r = startOn(roads, [[60, -2], [200, 0]], 100, true)!;
    expect(r.welcome[1]).toBeCloseTo(-7, 1);
  });

  it('stops at the end of the road', () => {
    const r = startOn(roads, [[250, 0], [300, 0]], 500)!;
    expect(r.welcome[0]).toBeCloseTo(300, 1);
  });

  it('has nothing without roads', () => {
    expect(startOn([], [[0, 0], [1, 0]], 10)).toBeNull();
  });
});
