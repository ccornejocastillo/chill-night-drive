import { DRIVE } from '../config';
import { describe, expect, it } from 'vitest';
import { Terrain } from '../city/terrain';
import lowlight from '../../../data/lowlight/city.json';
import type { CityData } from '../types';
import { carve, clearSea, profiles, settleBeaches, RELIEF, riverProfile, settleTowns, steepest } from './relief';
import type { P } from './geom';

/** A square grid `size` m across (400 by default), 10 m cells, rising 0.3 m per meter eastwards (30%: too steep for any road). */
function hill(size = 400): Terrain {
  const n = size / 10 + 1;
  const h = new Float32Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) h[r * n + c] = c * 10 * 0.3;
  return new Terrain(0, 0, 10, n, n, h);
}

describe('profiles', () => {
  it('holds a road to its grade limit between its ends', () => {
    const t = hill();
    const [p] = profiles(t, [{ pts: [[20, 200], [380, 200]], grade: 0.1 }]);
    expect(steepest(p)).toBeLessThan(0.101);
    // the ends are eased toward each other, but the road still climbs
    expect(p.y[p.y.length - 1] - p.y[0]).toBeGreaterThan(30);
  });

  it('shares the height of a junction between the roads that meet there', () => {
    const t = hill();
    const j: P = [200, 200];
    const [a, b] = profiles(t, [
      { pts: [[100, 200], j], grade: 0.12 },
      { pts: [j, [200, 380]], grade: 0.12 },
    ]);
    expect(a.y[a.y.length - 1]).toBeCloseTo(b.y[0]);
  });
});

describe('settleBeaches', () => {
  // the coast is at x = 200, the sand 30 m wide west of it, on a cliff 20 m high
  const sand: P[] = [[200, 100], [200, 300], [170, 300], [170, 100]];
  const settled = (h: number) => {
    const t = new Terrain(0, 0, 10, 41, 41, new Float32Array(41 * 41).fill(h));
    settleBeaches(t, [sand], ([x]) => Math.abs(x - 200));
    return t;
  };

  it('brings the sand down to the water, with a bank behind it up to the land', () => {
    const t = settled(20);
    expect(t.height(200, 200)).toBeLessThan(1);
    expect(t.height(170, 200)).toBeLessThan(3);
    expect(t.height(150, 200)).toBeGreaterThan(t.height(170, 200) + 5);
    expect(t.height(100, 200)).toBe(20);
  });

  it('never raises the ground', () => {
    expect(settled(0.3).height(180, 200)).toBeCloseTo(0.3);
  });
});

describe('clearSea', () => {
  // the sea is east of x = 200, and the ground (20 m high) runs on over it
  const water = { onLand: ([x]: P) => x <= 200, coastDistance: ([x]: P) => Math.abs(x - 200) };
  const high = () => new Terrain(0, 0, 10, 41, 41, new Float32Array(41 * 41).fill(20));

  it('leaves the land as it is and takes the ground off the sea', () => {
    const t = high();
    clearSea(t, water, []);
    expect(t.height(195, 200)).toBe(20);
    for (const x of [220, 250, 390]) expect(t.height(x, 200)).toBeLessThan(0);
  });

  it('keeps the ground under a road at the water', () => {
    const t = high();
    clearSea(t, water, [{ pts: [[210, 0], [210, 400]], half: 4 }]);
    expect(t.height(214, 200)).toBe(20);
    expect(t.height(250, 200)).toBeLessThan(0);
  });
});

describe('level junctions', () => {
  it('keeps a crossing level as far as the widest road there reaches', () => {
    const t = hill();
    const j: P = [200, 200];
    // a road climbing east through a crossing, and the road it crosses (north-south)
    const [east] = profiles(t, [
      { pts: [[100, 200], j, [300, 200]], grade: 0.12, half: 3 },
      { pts: [[200, 100], j, [200, 300]], grade: 0.12, half: 4 },
    ]);
    const at = (x: number) => east.y[east.pts.findIndex((p) => Math.abs(p[0] - x) < 0.01)];
    expect(at(205)).toBeCloseTo(at(200));
    expect(at(195)).toBeCloseTo(at(200));
    // and it climbs again past the junction
    expect(at(260) - at(200)).toBeGreaterThan(1);
  });
});

describe('carve', () => {
  it('makes the ground flat across a road, just under it, and leaves it alone far away', () => {
    const t = hill();
    const before = t.height(200, 50);
    const y = 40;
    carve(t, [{ pts: [[200, 150], [200, 250]], y: [y, y], half: 4 }]);
    for (const x of [196, 200, 204]) expect(t.height(x, 200)).toBeCloseTo(y - RELIEF.sink);
    expect(t.height(200, 50)).toBeCloseTo(before);
  });
});

describe('settleTowns', () => {
  it('makes a town on a steep hill gentle, and leaves the hill outside it', () => {
    const t = hill(800);
    settleTowns(t, [[[100, 100], [300, 100], [300, 300], [100, 300]]], []);
    expect(t.slope(200, 200)).toBeLessThan(0.1);
    // past the fade around the town, the hill is as it was
    expect(t.slope(700, 700)).toBeCloseTo(0.3);
  });
});

describe('riverProfile', () => {
  it('falls steadily from the higher end to the lower', () => {
    const t = hill();
    const { y } = riverProfile(t, [[30, 100], [200, 300], [380, 120]]);
    const down = y[0] > y[y.length - 1] ? y : [...y].reverse();
    for (let i = 1; i < down.length; i++) expect(down[i]).toBeLessThan(down[i - 1] + 1e-6);
  });
});

describe('Lowlight', () => {
  it('has relief: a volcano over a nearly flat downtown', () => {
    const t = Terrain.from((lowlight as unknown as CityData).terrain);
    expect(t.isFlat).toBe(false);
    let top = 0;
    for (let i = 0; i < t.h.length; i++) top = Math.max(top, t.h[i]);
    expect(top).toBeGreaterThan(100);
  });
});

it('leaves banks beside the roads that a car can climb', () => {
  expect(1 / RELIEF.embankment).toBeLessThan(DRIVE.steep);
  expect(RELIEF.beach.bank).toBeLessThan(DRIVE.steep);
});
