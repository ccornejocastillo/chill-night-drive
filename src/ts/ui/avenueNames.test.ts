import { expect, test } from 'vitest';
import type { Road } from '../types';
import { avenues, letters } from './avenueNames';

const road = (flat: number[], name: number, lanes: number, main: 0 | 1): Road => [14, flat, name, lanes, 0, main, 50, 0];
const WIDTHS = [10, 10, 10, 10];

test('only the main roads with four lanes or more have their name on the map, and their pieces are one line', () => {
  const city = {
    streetNames: ['', 'Wide Avenue', 'Country Road', 'Side Street'],
    roads: [road([0, 0, 100, 0], 1, 4, 1), road([200, 0, 100, 0], 1, 4, 1), road([0, 500, 50, 500], 1, 4, 1), road([0, 50, 100, 50], 2, 2, 1), road([0, 90, 100, 90], 3, 4, 0)],
  };
  const list = avenues(city);
  expect(list.map((a) => a.name)).toEqual(['Wide Avenue']);
  const xs = list[0].line.filter((_, i) => i % 2 === 0);
  expect([Math.min(...xs), Math.max(...xs)]).toEqual([0, 200]);
});

test('a name reads from left to right, whichever way its street runs', () => {
  for (const line of [[0, 0, 200, 0], [200, 0, 0, 0]]) {
    const l = letters(line, WIDTHS, 10, [])!;
    expect(l.map((p) => p.x)).toEqual([...l.map((p) => p.x)].sort((a, b) => a - b));
    for (const p of l) expect(p.angle).toBeCloseTo(0);
    // about the middle
    expect((l[0].x + l[3].x) / 2).toBeCloseTo(100, -1);
  }
});

test('it takes a straight stretch rather than a corner, and keeps off other names', () => {
  const corner = letters([0, 0, 100, 0, 100, 100], WIDTHS, 10, [])!;
  expect(Math.abs(corner[0].angle - corner[3].angle)).toBeLessThan(0.05);
  const taken = { x: 100, y: 0, w: 30, h: 8 };
  for (const p of letters([0, 0, 200, 0], WIDTHS, 10, [taken])!) expect(Math.abs(p.x - 100)).toBeGreaterThan(30);
});

test('a street too short for its name, or covered whole, gets none', () => {
  expect(letters([0, 0, 40, 0], WIDTHS, 10, [])).toBeNull();
  expect(letters([0, 0, 200, 0], WIDTHS, 10, [{ x: 100, y: 0, w: 120, h: 8 }])).toBeNull();
});
