import { expect, test } from 'vitest';
import type { Box } from './avenueNames';
import { placeNames } from './placeNames';

const name = (x: number, y: number): Box => ({ x, y, w: 40, h: 8 });
const apart = (a: Box, b: Box) => Math.abs(a.x - b.x) >= a.w + b.w || Math.abs(a.y - b.y) >= a.h + b.h;

test('names with room stay where they are', () => {
  const names = [name(0, 0), name(200, 0), name(0, 60)];
  expect(placeNames(names, [])).toEqual(names);
});

test('one that would cover another moves just clear of it', () => {
  const [a, b] = placeNames([name(0, 0), name(20, 10)], []);
  expect(a).toEqual(name(0, 0));
  expect(apart(a, b)).toBe(true);
  expect(b.x).toBe(20);
  expect(Math.abs(b.y - 10)).toBeLessThanOrEqual(8);
});

test('names keep off the car', () => {
  const car: Box = { x: 0, y: 0, w: 9, h: 11 };
  const [a] = placeNames([name(0, 0)], [car]);
  expect(apart(a, car)).toBe(true);
});

test('with no room near, a name stays in its place', () => {
  expect(placeNames([name(0, 0)], [{ x: 0, y: 0, w: 500, h: 500 }])).toEqual([name(0, 0)]);
});
