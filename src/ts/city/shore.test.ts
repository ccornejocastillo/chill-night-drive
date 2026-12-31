import { expect, test } from 'vitest';
import { SHORE } from '../config';
import { shoreAt, shoreStones, shoreTop } from './shore';
import type { Ground } from './surface';

const spots = Array.from({ length: 400 }, (_, i) => [(i % 20) * 137 - 1300, Math.floor(i / 20) * 171 - 1700]);

test('the ground by the water is shore, and the land above is not', () => {
  for (const [x, z] of spots) {
    expect(shoreAt(x, z, 0)).toBe(1);
    expect(shoreAt(x, z, SHORE.top + SHORE.wander + SHORE.fade)).toBe(0);
  }
});

test('how high the sand goes up wanders along the coast, within its limits', () => {
  const tops = spots.map(([x, z]) => shoreTop(x, z));
  expect(Math.max(...tops)).toBeLessThanOrEqual(SHORE.top + SHORE.wander);
  expect(Math.min(...tops)).toBeGreaterThanOrEqual(SHORE.top - SHORE.wander);
  expect(Math.max(...tops) - Math.min(...tops)).toBeGreaterThan(SHORE.wander);
});

test('stones lie along the coast, always the same, more where it is steep, and none where it is taken', () => {
  const coast = [[0, 0, 600, 0, 600, 600, 0, 600, 0, 0]];
  const land = (up: number) => ({ height: () => 0.3, normal: () => [0, up, 0] }) as unknown as Ground;
  const flat = shoreStones(coast, land(1), () => false);
  expect(flat.length).toBeGreaterThan(20);
  expect(shoreStones(coast, land(1), () => false)).toEqual(flat);
  expect(shoreStones(coast, land(0.9), () => false).length).toBeGreaterThan(2 * flat.length);
  expect(shoreStones(coast, land(1), () => true)).toEqual([]);
});
