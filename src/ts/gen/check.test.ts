import { describe, expect, it } from 'vitest';
import lowlight from '../../../data/lowlight/city.json';
import type { CityData, Road } from '../types';
import { checkNetwork } from './check';

const road = (flat: number[], oneway: 0 | 1 = 0): Road => [8, flat, 0, 2, oneway, 0, 30, 0];

describe('checkNetwork', () => {
  it('passes a closed loop of two-way streets', () => {
    const r = checkNetwork({ roads: [road([0, 0, 100, 0, 100, 100]), road([100, 100, 0, 100, 0, 0])] });
    expect(r.deadEnds).toEqual([]);
    expect(r.unreachable).toEqual([]);
  });

  it('finds a street that ends in nothing', () => {
    const r = checkNetwork({ roads: [road([0, 0, 100, 0, 100, 100, 0, 0]), road([100, 0, 200, 0])] });
    expect(r.deadEnds).toEqual([[200, 0]]);
  });

  it('finds what a one-way street makes unreachable', () => {
    // a one-way spur out of the loop and back is fine; a one-way street out to a two-way dead loop is not
    const loop = road([0, 0, 100, 0, 100, 100, 0, 0]);
    const out = road([100, 0, 200, 0], 1);
    const far = road([200, 0, 300, 0, 300, 100, 200, 0]);
    const r = checkNetwork({ roads: [loop, out, far] });
    expect(r.unreachable.length).toBeGreaterThan(0);
  });
});

describe('Lowlight', () => {
  // the generated city as committed (npm run generate): regenerate after changing the generator
  const r = checkNetwork(lowlight as unknown as CityData);

  it('has a closed street network', () => {
    expect(r.nodes).toBeGreaterThan(1000);
    expect(r.deadEnds).toEqual([]);
    expect(r.unreachable).toEqual([]);
  });
});
