import { describe, expect, it } from 'vitest';
import type { Road } from '../types';
import { Surface } from './surface';
import { Terrain } from './terrain';

// a sloping ground (not flat, so the surface is built), and two roads crossing at (0, 0): one along x,
// level at 10 m, and one along z climbing 10% through the crossing
const ground = new Terrain(-200, -200, 10, 41, 41, new Float32Array(41 * 41).fill(5));
const road = (flat: number[]): Road => [8, flat, 0, 2, 0, 0, 30, 0];
const roads = [road([-100, 0, 100, 0]), road([0, -100, 0, 100])];
const roadY = [
  [10, 10],
  [0, 20],
];

describe('Surface.deck', () => {
  const s = new Surface(ground, roads, [], roadY);

  it('is each road on its own profile away from the junction', () => {
    expect(s.deck(-50, 1)).toBeCloseTo(10, 5);
    expect(s.deck(1, 50)).toBeCloseTo(15, 5);
    expect(s.deck(50, 50)).toBeNull();
  });

  it('blends the roads where they overlap, without a step at either edge', () => {
    // across the edge of the road along z (x = 4), and of the road along x (z = 4)
    for (const [ax, az, bx, bz] of [
      [3.99, 2, 4.01, 2],
      [2, 3.99, 2, 4.01],
      [-3.99, -3, -4.01, -3],
    ])
      expect(Math.abs(s.deck(ax, az)! - s.deck(bx, bz)!)).toBeLessThan(0.02);
    // at the crossing both roads are 10 m high
    expect(s.deck(0, 0)).toBeCloseTo(10, 5);
  });
});

describe('Surface with an elevated deck', () => {
  // a street along x at 10 m, and a deck right over it at 20 m
  const deckRoad: Road = [8, [-100, 0, 100, 0], 0, 2, 0, 0, 30, 2];
  const s = new Surface(ground, [road([-100, 0, 100, 0]), deckRoad], [], [
    [10, 10],
    [20, 20],
  ]);

  it('keeps the streets and the deck apart', () => {
    expect(s.height(0, 1)).toBeCloseTo(10, 5);
    expect(s.deck(0, 1, 1)).toBeCloseTo(20, 5);
  });

  it('puts something on the layer its height is on', () => {
    expect(s.under(0, 1, 20)).toBeCloseTo(20, 5);
    expect(s.under(0, 1, 19.5)).toBeCloseTo(20, 5);
    expect(s.under(0, 1, 10)).toBeCloseTo(10, 5);
    expect(s.under(0, 1, NaN)).toBeCloseTo(10, 5);
  });

  it('measures the room under the deck', () => {
    expect(s.overhead(0, 1)).toBeCloseTo(10, 5);
    expect(s.overhead(0, 1, 12)).toBeNull();
    expect(s.overhead(0, 50)).toBeNull();
  });
});

describe('Surface with stacked decks (a spiral over itself)', () => {
  // two elevated decks over the same line, one at 10 m and one at 22 m
  const low: Road = [8, [-100, 0, 100, 0], 0, 2, 0, 0, 30, 2];
  const high: Road = [8, [-100, 0, 100, 0], 0, 2, 0, 0, 30, 2];
  const s = new Surface(ground, [low, high], [], [
    [10, 10],
    [22, 22],
  ]);

  it('keeps each level apart, the car on the one it is on', () => {
    expect(s.under(0, 1, 10)).toBeCloseTo(10, 5);
    expect(s.under(0, 1, 22)).toBeCloseTo(22, 5);
    expect(s.under(0, 1, 15)).toBeCloseTo(10, 5);
    expect(s.under(0, 1, NaN)).toBeCloseTo(5, 5);
  });

  it('finds the deck something is on or under', () => {
    expect(s.deckNear(0, 1, 22)).toBeCloseTo(22, 5);
    expect(s.deckNear(0, 1, 5)).toBeCloseTo(10, 5);
    expect(s.deckNear(0, 1, NaN)).toBeCloseTo(10, 5);
    expect(s.deckNear(0, 50, 5)).toBeNull();
  });

  it('blends a road only with the decks at its own level', () => {
    expect(s.deck(0, 1, 1, 22)).toBeCloseTo(22, 5);
    expect(s.deck(0, 1, 1)).toBeCloseTo(10, 5);
  });
});
