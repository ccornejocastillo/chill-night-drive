import { describe, expect, it } from 'vitest';
import { BUILDINGS } from '../config';
import type { Flat } from '../types';
import { streetBays } from './bays';

const size = BUILDINGS.facade.width / BUILDINGS.facade.bays;

describe('streetBays', () => {
  // two bays by three, from the start of a repeat; both ways round
  const [w, d] = [size * 2, size * 3];
  const rings: Flat[] = [[0, 0, w, 0, w, d, 0, d], [0, 0, 0, d, w, d, w, 0]];

  it('gives each bay of each wall once, facing out', () => {
    for (const ring of rings) {
      const bays = streetBays(ring, () => true);
      expect(bays).toHaveLength(10);
      for (const { x, z, out } of bays) expect(out[0] * (x - w / 2) + out[1] * (z - d / 2)).toBeGreaterThan(0);
    }
  });

  it('knows which bay of the texture falls where: by x, or by -z', () => {
    const bays = streetBays(rings[0], () => true);
    const at = (x: number, z: number) => bays.find((b) => Math.hypot(b.x - x, b.z - z) < 0.01)?.bay;
    expect(at(size * 0.5, 0)).toBe(0);
    expect(at(size * 1.5, 0)).toBe(1);
    // at z = half a bay, the texture is half a bay before its start
    expect(at(0, size * 0.5)).toBe(BUILDINGS.facade.bays - 1);
    expect(at(w, size * 2.5)).toBe(BUILDINGS.facade.bays - 3);
  });

  it('leaves out the walls away from the street', () => {
    const bays = streetBays(rings[0], (_x, z) => z < 0);
    expect(bays).toHaveLength(2);
    for (const b of bays) expect(b.out[1]).toBeCloseTo(-1);
  });
});
