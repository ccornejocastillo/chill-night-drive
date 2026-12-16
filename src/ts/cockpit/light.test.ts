import { describe, expect, it } from 'vitest';
import { COCKPIT } from '../config';
import { cabinLight } from './light';

const { centerX, topY } = COCKPIT.cabinLight;

describe('cabinLight', () => {
  // the car at the origin, heading east (+x); right is +z
  const at = (bulbs: number[]) => cabinLight(bulbs, 0, 0, 1, 0);

  it('no lamps nearby, no light', () => {
    expect(at([]).intensity).toBe(0);
    expect(at([200, 8, 0]).intensity).toBe(0);
  });

  it('a lamp overhead lights the cabin more than one far ahead', () => {
    expect(at([2, 8, 3]).intensity).toBeGreaterThan(at([25, 8, 3]).intensity);
  });

  it('the light slides down the cabin as the car passes under a lamp', () => {
    const ys = [20, 8, 0, -4].map((ahead) => at([ahead, 8, 0]).y);
    for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeGreaterThan(ys[i - 1]);
    expect(ys[0]).toBeCloseTo(topY);
  });

  it('a lamp on the left lights the left of the cabin', () => {
    expect(at([3, 8, -6]).x < centerX).toBe(true);
    expect(at([3, 8, 6]).x).toBeGreaterThan(centerX);
  });
});
