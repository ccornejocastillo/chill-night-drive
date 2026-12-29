import { describe, expect, it } from 'vitest';
import { seeded } from '../props/random';
import type { Building } from '../types';
import { countryHouse, isCountryHouse } from './countryHouse';

// 10 m along x, 8 along z, its middle at (0, 0)
const box = (h: number): Building => [h, [-5, -4, 5, -4, 5, 4, -5, 4], 0];
/** A street to the south (+z). */
const south = (_x: number, z: number) => 20 - z;

describe('country houses', () => {
  it('are the houses of the open country, not the rest', () => {
    expect(isCountryHouse(box(5), () => 1)).toBe(true);
    expect(isCountryHouse(box(5), () => 0)).toBe(false);
    expect(isCountryHouse([5, box(5)[1], 1], () => 1)).toBe(false);
    expect(isCountryHouse([5, [0, 0, 40, 0, 40, 30, 0, 30], 0], () => 1)).toBe(false);
  });

  it('have their porch towards the street', () => {
    for (let seed = 0; seed < 20; seed++) {
      const { faces, light } = countryHouse(box(5), () => 0, south, seeded(seed));
      const door = faces.find((f) => f.cell === 'door')!;
      expect(door.at.every((p) => p[2] > 4)).toBe(true);
      if (light) expect(light.z).toBeGreaterThan(4);
    }
  });

  it('stand on the slope: the foot reaches under the lowest ground, the floor clears the highest', () => {
    const { faces } = countryHouse(box(5), (x) => x * 0.2, south, seeded(1));
    const foot = faces.filter((f) => f.cell === 'stone').flatMap((f) => f.at.map((p) => p[1]));
    expect(Math.min(...foot)).toBeLessThan(-1);
    const walls = faces.filter((f) => f.cell === 'boards' || f.cell === 'plaster').flatMap((f) => f.at.map((p) => p[1]));
    expect(Math.min(...walls)).toBeGreaterThan(1);
  });

  it('face outwards all around, and are always the same', () => {
    const { faces } = countryHouse(box(6.4), () => 0, south, seeded(7));
    for (const { at, cell } of faces.filter((f) => f.cell === 'boards' || f.cell === 'plaster')) {
      const [a, b, , d] = at;
      const [u, v] = [b.map((x, i) => x - a[i]), d.map((x, i) => x - a[i])];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      expect(n[0] * a[0] + n[2] * a[2], cell).toBeGreaterThan(0);
    }
    expect(countryHouse(box(6.4), () => 0, south, seeded(7)).faces).toEqual(faces);
  });
});
