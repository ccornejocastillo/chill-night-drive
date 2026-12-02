import { describe, expect, it } from 'vitest';
import { Route } from './route';

// An L: 100 m east, then 50 m south (z grows to the south), sampled at the corners only.
const route = new Route(
  [0, 0, 100, 0, 100, 50],
  [
    [0, 'Avenida Uno'],
    [1, 'Calle Dos'],
  ],
  [7, 8, 8],
);

describe('Route', () => {
  it('measures its length along the polyline', () => {
    expect(route.length).toBeCloseTo(150);
  });

  it('interpolates positions and clamps them to the ends', () => {
    expect(route.at(50).toArray()).toEqual([50, 0]);
    expect(route.at(125).toArray()).toEqual([100, 25]);
    expect(route.at(-20).toArray()).toEqual([0, 0]);
    const end = route.at(999);
    expect(end.x).toBeCloseTo(100);
    expect(end.y).toBeCloseTo(50, 1);
  });

  it('finds the sample at or just before a distance', () => {
    expect(route.indexAt(0)).toBe(0);
    expect(route.indexAt(99.9)).toBe(0);
    expect(route.indexAt(100)).toBe(1);
    expect(route.indexAt(149)).toBe(1);
  });

  it('points east, then south, away from the corner', () => {
    expect(route.heading(50)).toBeCloseTo(0);
    expect(route.heading(125)).toBeCloseTo(Math.PI / 2);
  });

  it('knows the street name and the road under each stretch', () => {
    expect(route.nameAt(10)).toBe('Avenida Uno');
    expect(route.nameAt(120)).toBe('Calle Dos');
    expect(route.roadAt(10)).toBe(7);
    expect(route.roadAt(120)).toBe(8);
    expect(route.roadAt(999)).toBe(8);
  });
});
