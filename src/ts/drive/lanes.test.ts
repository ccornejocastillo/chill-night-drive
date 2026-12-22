import { describe, expect, it } from 'vitest';
import type { Road } from '../types';
import { laneOffset } from './lanes';

describe('laneOffset', () => {
  it('keeps right on a two-way road: the inner lane of its half', () => {
    const road: Road = [7.4, [], 0, 2, 0, 1, 50, 0];
    expect(laneOffset(road)).toBeCloseTo(1.7, 1);
  });

  it('takes a lane past the median', () => {
    const road: Road = [10.4, [], 0, 2, 0, 1, 50, 0, 3];
    expect(laneOffset(road)).toBeCloseTo(1.5 + 1.7, 1);
  });
});
