import { expect, test } from 'vitest';
import { Surface } from '../city/surface';
import { Terrain } from '../city/terrain';
import { HEADLIGHTS, VEHICLES } from '../config';
import type { Road, TerrainData } from '../types';
import { Headlights, rayReach, rowDistances } from './headlights';

/** Flat land at 0 m, 400 × 400 m around the origin. */
const FLAT_LAND: TerrainData = [-200, -200, 10, 41, 41, new Array<number>(41 * 41).fill(0)];
const terrain = Terrain.from(FLAT_LAND);
const { rows, columns, height } = HEADLIGHTS;
const { nose } = VEHICLES.car.lamps;
const MIDDLE = (columns - 1) / 2;

/** The sheet's points of row `i`, column `j`: where it is and whether the light gets there. */
function point(h: Headlights, i: number, j: number) {
  const k = i * columns + j;
  const p = h.mesh.geometry.getAttribute('position');
  return { x: p.getX(k), y: p.getY(k), z: p.getZ(k), lit: h.mesh.geometry.getAttribute('aLit').getX(k) };
}

test('the rows go from the nose to the end of the range, closer together near the car', () => {
  const d = rowDistances();
  expect(d).toHaveLength(rows);
  expect(d[0]).toBeCloseTo(HEADLIGHTS.near);
  expect(d[rows - 1]).toBeCloseTo(HEADLIGHTS.range);
  for (let i = 2; i < rows; i++) expect(d[i] - d[i - 1]).toBeGreaterThan(d[i - 1] - d[i - 2]);
});

test('the light lies ahead of the car, whichever way it faces', () => {
  const h = new Headlights(new Surface(Terrain.flat));
  h.update(10, 20, Math.PI / 2, 0); // facing +z (south)
  const far = point(h, rows - 1, MIDDLE);
  expect(far.x).toBeCloseTo(10, 3);
  expect(far.z).toBeCloseTo(20 + nose + HEADLIGHTS.range, 3);
  expect(far.y).toBeCloseTo(height);
  // the last column is on the right of travel: west, for a car facing south
  expect(point(h, rows - 1, columns - 1).x).toBeLessThan(10);
});

test('it climbs with the road', () => {
  // 30 m wide, from 0 to 10 m up over 100 m
  const road: Road = [30, [0, 0, 100, 0], 0, 2, 0, 0, 50, 0];
  const h = new Headlights(new Surface(terrain, [road], [], [[0, 10]]));
  h.update(20, 0, 0, 2);
  for (let i = 0; i < rows; i++) {
    const p = point(h, i, MIDDLE);
    expect(p.y).toBeCloseTo(p.x / 10 + height, 3);
    expect(p.lit).toBe(1);
  }
});

test("it does not spill over a bridge's edge", () => {
  // a deck 8 m wide, 12 m up, and the car on it facing across
  const road: Road = [8, [-100, 0, 100, 0], 0, 2, 0, 0, 50, 1];
  const h = new Headlights(new Surface(terrain, [road], [], [[12, 12]]));
  h.update(0, 0, Math.PI / 2, 12);
  expect(point(h, 0, MIDDLE).lit).toBe(1);
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < columns; j++) {
      const p = point(h, i, j);
      // the deck counts 0.5 m past its edge (the railing); one row on, the light is gone
      if (i > 0 && point(h, i - 1, j).z > 4.5) expect(p.lit).toBe(0);
      // and the sheet does not dive off the deck, which would pull its lit part under the road
      expect(p.y).toBeCloseTo(12 + height, 3);
    }
});

test('a ray that ended stays dark where the ground comes back level; a curb does not end it', () => {
  const out = new Float32Array(5);
  const heights = [0, 0.1, 0.2, -5, 0.4];
  rayReach(heights, [0, 1, 2, 3, 4], out);
  // the first point past the edge is lit still, and the rest goes straight on at the street's grade
  expect([...out]).toEqual([1, 1, 1, 1, 0]);
  expect(heights[3]).toBeCloseTo(0.3);
  expect(heights[4]).toBeCloseTo(0.4);
});
