import { expect, it } from 'vitest';
import type { P } from './geom';
import { trackFrom } from './tracks';

const road = { pts: [[0, 0], [100, 0]] as P[], width: 8 };

it('starts at the edge of the road, wherever near it is drawn from', () => {
  for (const from of [[50, 0], [50, 2]] as P[]) {
    const line = trackFrom([from, [55, 30], [50, 60]], [road]);
    expect(Math.abs(line[0][1] - 4)).toBeLessThan(0.15);
    expect(line[line.length - 1]).toEqual([50, 60]);
  }
});

it('goes smoothly through its points', () => {
  const line = trackFrom([[50, 0], [60, 30], [50, 60]], [road]);
  expect(Math.min(...line.map((p) => Math.hypot(p[0] - 60, p[1] - 30)))).toBeLessThan(0.01);
  for (let i = 2; i < line.length; i++) {
    const turn = Math.atan2(line[i][1] - line[i - 1][1], line[i][0] - line[i - 1][0]) - Math.atan2(line[i - 1][1] - line[i - 2][1], line[i - 1][0] - line[i - 2][0]);
    expect(Math.abs(turn)).toBeLessThan(0.3);
  }
});
