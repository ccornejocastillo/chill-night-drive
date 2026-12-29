import { expect, test } from 'vitest';
import { TILES } from '../config';
import { splitTriangles } from './tiles';

/** A small triangle at (x, 0). */
const triangle = (x: number) => [x, 0, 0, x + 1, 0, 0, x, 0, 1];

test('triangles go to the tile they are in, and other values of theirs go with them', () => {
  const far = TILES.size * 3;
  const positions = [...triangle(1), ...triangle(far + 1), ...triangle(5)];
  expect(splitTriangles(positions)).toEqual([[...triangle(1), ...triangle(5)], triangle(far + 1)]);
  expect(splitTriangles(positions, [1, 2, 3, 4, 5, 6, 7, 8, 9], 3)).toEqual([[1, 2, 3, 7, 8, 9], [4, 5, 6]]);
});
