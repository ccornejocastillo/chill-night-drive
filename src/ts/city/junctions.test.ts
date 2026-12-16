import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Road } from '../types';
import { clearAround, junctionClearances } from './junctions';

const road = (w: number, flat: number[]): Road => [w, flat, 0, 2, 0, 1, 50, 0];
const line = (...xs: number[]) => xs.map((x) => new THREE.Vector2(x, 0));

describe('junctionClearances', () => {
  it('finds the vertices a road shares with others, clear of the widest one', () => {
    // a 20 m avenue east-west; a 8 m street ends on it at x = 100 (a T); another crosses at x = 200
    const roads = [road(20, [0, 0, 100, 0, 200, 0, 300, 0]), road(8, [100, 0, 100, 80]), road(10, [200, -50, 200, 0, 200, 50])];
    const c = junctionClearances(roads, 1);
    expect(c[0]).toEqual([
      [1, 5],
      [2, 6],
    ]);
    // the side street stops its markings 11 m from the avenue's center line
    expect(c[1]).toEqual([[0, 11]]);
    expect(c[2]).toEqual([[1, 11]]);
  });
});

describe('junctionClearances at a slant', () => {
  it('stops the markings further back where two roads cross at 30°', () => {
    // a 20 m road east-west; an 8 m road crosses it at 30° through (100, 0)
    const c = Math.cos(Math.PI / 6);
    const s = Math.sin(Math.PI / 6);
    const roads = [road(20, [0, 0, 100, 0, 200, 0]), road(8, [100 - 50 * c, -50 * s, 100, 0, 100 + 50 * c, 50 * s])];
    const [main, side] = junctionClearances(roads, 1);
    // the 8 m road: 10 / sin 30° + 4 · cos 30° / sin 30° + 1
    expect(side[0][1]).toBeCloseTo(10 / s + (4 * c) / s + 1, 1);
    // the 20 m road: 4 / sin 30° + 10 · cos 30° / sin 30° + 1
    expect(main[0][1]).toBeCloseTo(4 / s + (10 * c) / s + 1, 1);
  });

  it('leaves a street that carries on into the next piece alone', () => {
    const roads = [road(14, [0, 0, 100, 0]), road(14, [100, 0, 200, 0])];
    expect(junctionClearances(roads, 1)).toEqual([[], []]);
  });
});

describe('clearAround', () => {
  it('cuts a hole around a middle vertex and keeps both sides', () => {
    const pieces = clearAround(line(0, 50, 100), [[1, 10]]);
    expect(pieces.map((p) => p.map((v) => v.x))).toEqual([
      [0, 40],
      [60, 100],
    ]);
  });

  it('trims the end of a street that ends on another one', () => {
    const pieces = clearAround(line(0, 30, 80), [[2, 11]]);
    expect(pieces.map((p) => p.map((v) => v.x))).toEqual([[0, 30, 69]]);
  });

  it('drops pieces too short to paint, and leaves a line with no junctions whole', () => {
    expect(clearAround(line(0, 10, 20), [[0, 9.6], [2, 9.6]])).toEqual([]);
    expect(clearAround(line(0, 10), []).length).toBe(1);
  });
});
