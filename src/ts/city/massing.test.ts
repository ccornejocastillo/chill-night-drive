import { expect, test } from 'vitest';
import lowlight from '../../../data/lowlight/city.json';
import { MASSING } from '../config';
import type { CityData, Flat } from '../types';
import { inQuad, quadSize, tiers, underSigns } from './massing';

const city = lowlight as unknown as CityData;
const square = (x: number, size: number): Flat => [x, 0, x + size, 0, x + size, size, x, size];

/** Whether (x, z) is inside a convex footprint, or on its edge. */
function inside(f: Flat, x: number, z: number) {
  const s = [0, 1, 2, 3].map((k) => {
    const [ax, az, bx, bz] = [f[2 * k], f[2 * k + 1], f[(2 * k + 2) % 8], f[(2 * k + 3) % 8]];
    return ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / Math.hypot(bx - ax, bz - az);
  });
  return s.every((v) => v > -0.01) || s.every((v) => v < 0.01);
}

test('low buildings, and footprints that are not four-cornered, stay in one piece', () => {
  expect(tiers(MASSING.minHeight - 1, square(0, 20))).toHaveLength(1);
  expect(tiers(80, [0, 0, 20, 0, 30, 10, 20, 20, 0, 20])).toHaveLength(1);
});

test('every tall building of the city goes up without gaps, each part inside the one below', () => {
  let stepped = 0;
  const tall = city.blds.filter(([h]) => h >= MASSING.minHeight);
  for (const [h, flat] of tall) {
    const parts = tiers(h, flat);
    expect(parts[0]).toMatchObject({ flat, from: 0 });
    expect(parts[parts.length - 1].to).toBe(h);
    for (let k = 1; k < parts.length; k++) {
      expect(parts[k].from).toBe(parts[k - 1].to);
      expect(parts[k].to).toBeGreaterThan(parts[k].from);
      // city.json rounds corners to 10 cm, so a footprint is not an exact rectangle
      expect(Math.min(...quadSize(parts[k].flat))).toBeGreaterThan(MASSING.minWidth - 0.05);
      for (let c = 0; c < 8; c += 2) expect(inside(parts[k - 1].flat, parts[k].flat[c], parts[k].flat[c + 1])).toBe(true);
    }
    if (parts.length > 1) stepped++;
  }
  expect(stepped).toBeGreaterThan(tall.length * 0.5);
  expect(stepped).toBeLessThan(tall.length);
});

test('a building always has the same shape, and its neighbours others', () => {
  expect(tiers(60, square(0, 30))).toEqual(tiers(60, square(0, 30)));
  const shapes = new Set(Array.from({ length: 10 }, (_, i) => tiers(60, square(i * 50, 30)).map((t) => t.to.toFixed(1)).join()));
  expect(shapes.size).toBeGreaterThan(4);
});

test("every roof sign of the city keeps the building it stands on", () => {
  const roofs = (city.signs ?? []).filter((s) => s[8] === 1);
  expect(underSigns(city.blds, roofs).size).toBe(roofs.length);
});

test('points of a footprint', () => {
  expect(inQuad(square(10, 20), 0.5, 0.25)).toEqual([20, 5]);
});
