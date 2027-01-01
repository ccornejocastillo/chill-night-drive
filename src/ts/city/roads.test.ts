import * as THREE from 'three';
import { expect, test } from 'vitest';
import { dashes } from './roads';

/** The length painted, m: a dash is two triangles, as long as its first vertex is from its third. */
function painted(line: number[][], on: number, off: number): number {
  const out: number[] = [];
  dashes(line.map(([x, z]) => new THREE.Vector2(x, z)), 0.2, on, off, out);
  let sum = 0;
  for (let i = 0; i < out.length; i += 18) sum += Math.max(...[0, 3, 6, 9, 12, 15].map((k) => out[i + k])) - Math.min(...[0, 3, 6, 9, 12, 15].map((k) => out[i + k]));
  return sum;
}

test('a dashed line goes on to its end, wherever its points fall', () => {
  // (a point 2 cm before the end of a dash, one 2 cm before the end of a gap, and then a long stretch)
  expect(painted([[0, 0], [1000, 0]], 4, 6)).toBeCloseTo(400, 1);
  expect(painted([[0, 0], [3.98, 0], [1000, 0]], 4, 6)).toBeCloseTo(400, 0);
  expect(painted([[0, 0], [9.98, 0], [1000, 0]], 4, 6)).toBeCloseTo(400, 0);
});
