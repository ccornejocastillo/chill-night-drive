import { describe, expect, it } from 'vitest';
import type { P } from './geom';
import { layRail, partsWhere, railDistance } from './rails';

describe('layRail', () => {
  const drawn: P[] = [[0, 0], [40, 0], [80, 0], [120, 0]];

  it('shares a point with each street it crosses', () => {
    const street: P[] = [[61, -30], [61, 30]];
    const { line, crossings } = layRail(drawn, [null, street]);
    expect(crossings).toHaveLength(1);
    expect(crossings[0]).toMatchObject({ p: [61, 0], road: 1 });
    expect(street).toContainEqual([61, 0]);
    expect(line).toContainEqual([61, 0]);
  });

  it('uses the point a street already has there', () => {
    const street: P[] = [[60.2, -30], [60.2, 0], [60.2, 30]];
    const { crossings } = layRail(drawn, [street]);
    expect(crossings).toHaveLength(1);
    expect(street).toHaveLength(3);
  });

  it('leaves alone the streets it does not cross', () => {
    const street: P[] = [[0, 9], [120, 9]];
    expect(layRail(drawn, [street]).crossings).toHaveLength(0);
    expect(street).toHaveLength(2);
  });
});

it('railDistance measures up to its limit', () => {
  const d = railDistance([[[0, 0], [100, 0]]]);
  expect(d([50, 7], 20)).toBeCloseTo(7);
  expect(d([50, 70], 20)).toBe(20);
});

describe('partsWhere', () => {
  it('cuts a sidewalk where the line goes over it', () => {
    const parts = partsWhere([[0, 0], [20, 0]], ([x]) => Math.abs(x - 10) > 2.6);
    expect(parts).toHaveLength(2);
    expect(parts[0][parts[0].length - 1][0]).toBeLessThanOrEqual(7.5);
    expect(parts[1][0][0]).toBeGreaterThanOrEqual(12.5);
  });

  it('gives a whole one back as it was', () => {
    const line: P[] = [[0, 0], [3, 1], [20, 0]];
    expect(partsWhere(line, () => true)).toEqual([line]);
  });
});
