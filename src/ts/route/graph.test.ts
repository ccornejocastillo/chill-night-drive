import { describe, expect, it } from 'vitest';
import type { CityData, Flat, Road } from '../types';
import { RoadGraph } from './graph';

/** A main road, 2 lanes, 50 km/h. */
const road = (flat: Flat, oneway: 0 | 1 = 0): Road => [10, flat, 0, 2, oneway, 1, 50, 0];

const city = (roads: Road[]): CityData => ({
  route: [],
  names: [],
  routeRoad: [],
  roads,
  streetNames: ['Test'],
  foot: [],
  walks: [],
  blds: [],
  parks: [],
  water: [],
  beach: [],
  rivers: [],
  trees: [],
  treeKind: [],
  signals: [],
  cross: [],
  pois: [],
  lamps: [],
});

/** Consecutive nodes of a path must be joined by an edge, in the direction of travel. */
function expectConnected(graph: RoadGraph, path: string[]) {
  for (let i = 0; i + 1 < path.length; i++) {
    expect(graph.adj.get(path[i])?.some(([to]) => to === path[i + 1])).toBe(true);
  }
}

describe('RoadGraph.search', () => {
  // A divided avenue: eastbound on z = 0 and westbound on z = 15, both one-way, joined by short
  // two-way crossovers at x = 0, 100 and 200. Going west from the eastbound side means turning
  // twice through a 15 m crossover: a U-turn through the median.
  const avenue = new RoadGraph(
    city([
      road([0, 0, 50, 0, 100, 0, 150, 0, 200, 0], 1),
      road([200, 15, 150, 15, 100, 15, 50, 15, 0, 15], 1),
      road([0, 0, 0, 15]),
      road([100, 0, 100, 15]),
      road([200, 0, 200, 15]),
    ]),
  );

  it('keeps one-way roads and the whole avenue in the drivable network', () => {
    expect(avenue.isDrivable('0,0', '50,0')).toBe(true);
    expect(avenue.isDrivable('150,15', '100,15')).toBe(true);
    expect(avenue.adj.get('50,0')?.some(([to]) => to === '0,0')).toBe(false);
  });

  it('never makes a U-turn through a short median', () => {
    const { dist } = avenue.search('0,0', [1, 0]);
    expect(dist.has('200,0')).toBe(true);
    // the westbound carriageway can only be reached by turning back through a crossover
    expect(dist.has('150,15')).toBe(false);
    expect(dist.has('50,15')).toBe(false);
  });

  // A two-way grid of 3 × 3 blocks, 100 m each.
  const lines: Road[] = [];
  for (let k = 0; k <= 300; k += 100) {
    lines.push(road([0, k, 100, k, 200, k, 300, k]));
    lines.push(road([k, 0, k, 100, k, 200, k, 300]));
  }
  const grid = new RoadGraph(city(lines));

  it('finds the shortest path through a grid, turning at the corners', () => {
    const { dist, pathTo } = grid.search('0,0', [1, 0]);
    expect(dist.get('300,300')).toBeCloseTo(600);
    const path = pathTo('300,300');
    expect(path[0]).toBe('0,0');
    expect(path[path.length - 1]).toBe('300,300');
    expectConnected(grid, path);
  });

  it('does not leave backwards from the start', () => {
    const { dist, pathTo } = grid.search('100,100', [1, 0]);
    // heading east: the first step is never west, even towards a node to the west
    expect(dist.has('0,100')).toBe(true);
    for (const node of dist.keys()) expect(pathTo(node)[1]).not.toBe('0,100');
  });

  it('never turns back on itself along a path', () => {
    const { dist, pathTo } = grid.search('100,100', [0, 1]);
    for (const node of dist.keys()) {
      const path = pathTo(node);
      for (let i = 0; i + 2 < path.length; i++) expect(path[i + 2]).not.toBe(path[i]);
    }
  });
});
