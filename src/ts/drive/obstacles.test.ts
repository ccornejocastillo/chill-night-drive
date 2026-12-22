import { describe, expect, it } from 'vitest';
import { carBody, cityExtent, Obstacles } from './obstacles';

const extent = { minX: -100, maxX: 100, minZ: -100, maxZ: 100 };
// a 10 × 10 m building from (10, 10) to (20, 20)
const building = [10, 10, 20, 10, 20, 20, 10, 20];

describe('Obstacles', () => {
  it('blocks a circle that touches or is inside a building, and nothing else', () => {
    const o = new Obstacles([building], extent);
    expect(o.free(0, 0, 1)).toBe(true);
    expect(o.free(9.5, 15, 1)).toBe(false);
    expect(o.free(8.5, 15, 1)).toBe(true);
    expect(o.free(15, 15, 1)).toBe(false);
  });

  it('blocks trunks and poles by their radius, and the moving ones are replaced as a whole', () => {
    const o = new Obstacles([], extent);
    o.addPoints([0, 0], 0.35);
    expect(o.free(1.2, 0, 0.9)).toBe(false);
    expect(o.free(1.3, 0, 0.9)).toBe(true);
    o.setMoving([50, 50], 0.15);
    expect(o.free(50.5, 50, 0.9)).toBe(false);
    o.setMoving([60, 60], 0.15);
    expect(o.free(50.5, 50, 0.9)).toBe(true);
    expect(o.free(60.5, 60, 0.9)).toBe(false);
  });

  it('blocks holes in the ground and the end of the map', () => {
    const o = new Obstacles([], extent, (x) => x > 40 && x < 45);
    expect(o.free(38.5, 0, 1)).toBe(true);
    expect(o.free(39.5, 0, 1)).toBe(false);
    expect(o.free(99.5, 0, 1)).toBe(false);
  });

  it('blocks water, except where a bridge spans it', () => {
    // a 40 m wide strait at 30 < x < 70, a bridge across it along z = 0 (4 m either side)
    const sea = [30, -100, 70, -100, 70, 100, 30, 100];
    const o = new Obstacles([], extent, undefined, [sea], (_, z) => Math.abs(z) < 4);
    expect(o.free(50, 0, 1)).toBe(true);
    expect(o.free(50, 20, 1)).toBe(false);
    expect(o.free(28, 20, 1)).toBe(true);
    // a car on the bridge keeps between its edges: half over the water is not allowed
    expect(o.free(50, 2.9, 1)).toBe(true);
    expect(o.free(50, 3.5, 1)).toBe(false);
  });

  it('takes the end of the map from the streets', () => {
    expect(cityExtent([[8, [0, 0, 50, -20], 0, 2, 0, 0, 50, 0], [8, [-30, 10, 0, 0], 0, 2, 0, 0, 50, 0]])).toEqual({
      minX: -30,
      maxX: 50,
      minZ: -20,
      maxZ: 10,
    });
  });
});

describe('carBody', () => {
  const o = new Obstacles([], extent);
  o.addPoints([2, 0], 0.15);
  const body = carBody(o, 4.4, 1.8);

  it('covers the whole length of the car: a pole by the front bumper blocks it', () => {
    // the pole is 2 m ahead of the center, just inside the front bumper (2.2 m)
    expect(body(0, 0, 0)).toBe(false);
    // turned sideways, the car is only 0.9 m wide there
    expect(body(0, 0, Math.PI / 2)).toBe(true);
    expect(body(-0.5, 0, 0)).toBe(true);
  });
});

describe('Obstacles with an elevated deck', () => {
  // a deck 10 m wide along x (|z| < 5), 8 m over the street, with a pillar under it at (0, 0)
  const o = new Obstacles([], extent);
  o.addPoints([0, 0], 1);
  o.overhead = (_x, z) => (Math.abs(z) < 5 ? { deck: 8, below: 0 } : null);

  it('keeps a car on the deck between its edges, over the pillar', () => {
    expect(o.free(0, 0, 1, 8)).toBe(true);
    expect(o.free(0, 3, 1, 8)).toBe(true);
    expect(o.free(0, 4.5, 1, 8)).toBe(false);
  });

  it('lets a car under the deck pass, but not through the pillar', () => {
    expect(o.free(0, 3, 1, 0)).toBe(true);
    expect(o.free(0, 0, 1, 0)).toBe(false);
    expect(o.free(0, 0, 1)).toBe(false);
  });

  it('stops a car under a deck too low to pass', () => {
    o.overhead = (_x, z) => (Math.abs(z) < 5 ? { deck: 3, below: 0 } : null);
    expect(o.free(0, 3, 1, 0)).toBe(false);
    expect(o.free(0, 20, 1, 0)).toBe(true);
  });
});
