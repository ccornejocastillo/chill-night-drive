import { expect, test } from 'vitest';
import { ROOFTOPS } from '../config';
import type { BuildingKind, Flat } from '../types';
import { brandSigns, fit, type Roof } from './rooftops';

const { mast, sign } = ROOFTOPS;
const roof = (x: number, h: number, kind: BuildingKind = 2, size = 20): Roof => {
  const flat: Flat = [x, 0, x + size, 0, x + size, size, x, size];
  return { flat, y: h + 3, h, kind, signed: false, tile: '0,0' };
};

test('everything stands on its roof, over the roof and inside its edges', () => {
  for (let i = 0; i < 200; i++) {
    const r = roof(i * 30, 9 + (i % 70), i % 2 ? 1 : 2, 6 + (i % 20));
    const { boxes, cylinders } = fit(r);
    for (const p of [...boxes, ...cylinders]) {
      expect(p.y).toBeGreaterThanOrEqual(r.y);
      expect(p.x - p.size[0] / 2).toBeGreaterThanOrEqual(r.flat[0]);
      expect(p.x + p.size[0] / 2).toBeLessThanOrEqual(r.flat[2]);
      expect(p.z - p.size[2] / 2).toBeGreaterThanOrEqual(0);
      expect(p.z + p.size[2] / 2).toBeLessThanOrEqual(r.flat[5]);
    }
  }
});

test('the same roof always carries the same, houses nothing', () => {
  expect(fit(roof(0, 30))).toEqual(fit(roof(0, 30)));
  expect(fit(roof(0, 30, 0)).boxes).toHaveLength(0);
});

test('the tallest buildings all have a beacon, the low ones none', () => {
  for (let i = 0; i < 40; i++) {
    expect(fit(roof(i * 30, mast.always)).beacon).not.toBeNull();
    expect(fit(roof(i * 30, mast.minHeight - 1)).beacon).toBeNull();
  }
});

test('brand signs keep apart, off signed roofs, and face away from their building', () => {
  const roofs = Array.from({ length: 60 }, (_, i) => roof(i * 30, 40));
  roofs[5].signed = true;
  const signs = brandSigns(roofs, [[900, 10]]);
  for (const s of signs) expect(s.tile).toBe('0,0');
  expect(signs.length).toBeGreaterThan(4);
  // two sides of each roof
  const at = signs.filter((_, i) => i % 2 === 0).map((s) => Math.floor(s.x / 30) * 30 + 10);
  for (const a of at) for (const b of at) if (a !== b) expect(Math.abs(a - b)).toBeGreaterThanOrEqual(sign.apart);
  for (const s of signs) {
    const x0 = Math.floor(s.x / 30) * 30;
    expect(x0).not.toBe(150);
    expect(Math.abs(x0 + 10 - 900)).toBeGreaterThanOrEqual(sign.clear);
    // the front of the sign looks towards (-sin, cos)
    const out = -Math.sin(s.angle) * (s.x - (x0 + 10)) + Math.cos(s.angle) * (s.z - 10);
    expect(out).toBeGreaterThan(0);
  }
});

test('the choice of signs does not depend on the order of the buildings', () => {
  const roofs = Array.from({ length: 60 }, (_, i) => roof(i * 30, 40));
  expect(brandSigns([...roofs].reverse(), [])).toEqual(brandSigns(roofs, []));
});
