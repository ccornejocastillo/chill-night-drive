import { describe, expect, it } from 'vitest';
import type { P } from './geom';
import { seafront } from './walks';

describe('seafront', () => {
  // a 14 m road along z = 0, from x = 0 to 300; the sea north of z = -12 for 100 < x < 200
  const sea = (p: P) => p[1] < -12 && p[0] > 100 && p[0] < 200;
  const { walks, walls } = seafront([{ pts: [[0, 0], [300, 0]], width: 14, bridge: false }], sea);

  it('lays a sidewalk and a wall on the sea side, only where the sea is', () => {
    expect(walks.length).toBe(1);
    expect(walls.length).toBe(1);
    const wall = walls[0];
    // north of the road (z < 0), 3 m past its edge, and only along the stretch by the sea
    for (let i = 1; i < wall.length; i += 2) expect(wall[i]).toBe(-10);
    expect(wall[0] > 80 && wall[wall.length - 2] < 210).toBe(true);
  });

  it('leaves bridges alone', () => {
    expect(seafront([{ pts: [[0, 0], [300, 0]], width: 14, bridge: true }], sea).walls).toEqual([]);
  });
});
