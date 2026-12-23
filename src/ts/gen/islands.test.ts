import { describe, expect, it } from 'vitest';
import type { Road } from '../types';
import type { P } from './geom';
import { roundaboutIslands } from './islands';

/** A ring of radius `r` round (0, 0), `n` points, closed; `clockwise` on the map (x east, z south). */
function ring(r: number, n: number, clockwise: boolean): P[] {
  const pts: P[] = [];
  for (let i = 0; i <= n; i++) {
    const a = ((clockwise ? 1 : -1) * i * 2 * Math.PI) / n;
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return pts;
}

/** A bridge due north of the ring (z negative), heading north. */
const bridge: Road = [8, [0, -60, 0, -120], 0, 2, 0, 1, 50, 1];
const street: Road = [8, [60, 0, 120, 0], 0, 2, 0, 0, 50, 0];

describe('roundaboutIslands', () => {
  it('lays a lawn inside the ring, half the road and a curb in', () => {
    const out = roundaboutIslands([{ pts: ring(25, 24, false), width: 7.4 }], [street]);
    expect(out.parks.length).toBe(1);
    const [, flat] = out.parks[0];
    for (let i = 0; i < flat.length; i += 2) expect(Math.hypot(flat[i], flat[i + 1])).toBeCloseTo(25 - 3.7 - 0.6, 0);
  });

  it('puts palms round the middle, and no statue unless asked for', () => {
    const out = roundaboutIslands([{ pts: ring(25, 24, false), width: 7.4 }], [street]);
    expect(out.statues).toEqual([]);
    expect(out.trees.length).toBe(out.treeKind.length);
    expect(out.trees.length).toBeGreaterThan(3);
    for (const [x, z] of out.trees) expect(Math.hypot(x, z)).toBeGreaterThan(8);
  });

  it('sets the statue in the middle, walking with the traffic past the nearest bridge', () => {
    // counterclockwise on the map: at the north point (the bridge's side) traffic heads west
    const ccw = roundaboutIslands([{ pts: ring(25, 24, false), width: 7.4, statue: 'dinosaur' }], [street, bridge]);
    const [x, z, angle, kind] = ccw.statues[0];
    expect(x).toBeCloseTo(0, 3);
    expect(z).toBeCloseTo(0, 3);
    expect(kind).toBe('dinosaur');
    expect(Math.cos(angle)).toBeCloseTo(-1, 3);
    // clockwise: heading east there
    const cw = roundaboutIslands([{ pts: ring(25, 24, true), width: 7.4, statue: 'dinosaur' }], [street, bridge]);
    expect(Math.cos(cw.statues[0][2])).toBeCloseTo(1, 3);
  });

  it('skips a ring too small for an island', () => {
    expect(roundaboutIslands([{ pts: ring(6, 12, false), width: 7.4, statue: 'dinosaur' }], []).parks).toEqual([]);
  });
});
