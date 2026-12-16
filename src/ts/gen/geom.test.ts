import { describe, expect, it } from 'vitest';
import { convexOverlap, inPolygon, lineInPolygon, offsetLine, rect, segmentCross, type P } from './geom';

const square: P[] = [
  [0, 0],
  [100, 0],
  [100, 100],
  [0, 100],
];

describe('geom', () => {
  it('tests points against a polygon', () => {
    expect(inPolygon([50, 50], square)).toBe(true);
    expect(inPolygon([150, 50], square)).toBe(false);
  });

  it('finds where a line runs inside a concave polygon', () => {
    // a U open to the north: a line across its arms is inside twice
    const u: P[] = [
      [0, 0],
      [100, 0],
      [100, 100],
      [70, 100],
      [70, 30],
      [30, 30],
      [30, 100],
      [0, 100],
    ];
    expect(lineInPolygon([-10, 50], [1, 0], u)).toEqual([
      [10, 40],
      [80, 110],
    ]);
  });

  it('crosses segments and offsets lines', () => {
    expect(segmentCross([0, 0], [10, 0], [5, -5], [5, 5])).toEqual([0.5, 0.5]);
    expect(segmentCross([0, 0], [10, 0], [20, -5], [20, 5])).toBeNull();
    // offset to the right of travel: x-east, z-south, so heading east the right is +z
    expect(offsetLine([[0, 0], [10, 0]], 2)).toEqual([[0, 2], [10, 2]]);
  });

  it('detects overlapping rectangles', () => {
    expect(convexOverlap(rect([0, 0], 0, 10, 10), rect([8, 0], 0.3, 10, 10))).toBe(true);
    expect(convexOverlap(rect([0, 0], 0, 10, 10), rect([20, 0], 0.3, 10, 10))).toBe(false);
  });
});
