import { describe, expect, it, vi } from 'vitest';

// the train's pictures and glare need a page; what is tested here does not
vi.mock('./trainModel', () => ({ carModel: () => ({}), trainPictures: () => ({}) }));

import lowlight from '../../../data/lowlight/city.json';
import { Terrain } from '../city/terrain';
import { GATES, RAILWAY, TRAINS } from '../config';
import { HILL } from '../gen/rails';
import type { CityData } from '../types';
import { mouths, mouthWalls } from './portal';
import { fronts, gateState } from './railTraffic';
import { alongLine, levels, stations } from './railwaySite';
import { Track, Trains } from './trains';

const city = lowlight as unknown as CityData;
const rail = city.rails![0];
const terrain = Terrain.from(city.terrain);
const track = new Track(rail);

describe('the timetable', () => {
  it('has a few trains out at a time, evenly spaced', () => {
    for (let t = 0; t < 1000; t += 37) {
      const f = fronts(t, track.length);
      expect(f.length).toBeGreaterThanOrEqual(3);
      expect(f.length).toBeLessThanOrEqual(4);
      for (let i = 1; i < f.length; i++) expect(f[i] - f[i - 1]).toBeCloseTo(TRAINS.every * TRAINS.speed);
    }
  });

  it('has the barriers down, for some seconds already, wherever a train is', () => {
    const line = stations(rail, RAILWAY.bed.step);
    for (const at of levels({ ...city, tracks: [] })) {
      const s = alongLine(line, at.x, at.z);
      let over = 0;
      for (let t = 0; t < TRAINS.every; t += 0.1)
        if (fronts(t, track.length).some((f) => f > s - 5 && f - TRAINS.length < s + 5)) {
          over++;
          expect(gateState(s, t).down).toBe(1);
          expect(gateState(s, t - 5).down).toBe(1);
        }
      expect(over).toBeGreaterThan(30);
    }
    expect(GATES.clear * TRAINS.speed).toBeGreaterThan(10);
  });
});

describe('a train', () => {
  it('has its cars on the line, one after another', () => {
    for (const front of [100, 1800, 5000, 9000]) {
      const cars = track.cars(front);
      expect(cars).toHaveLength(TRAINS.body.count);
      for (let i = 1; i < cars.length; i++) {
        const gap = Math.hypot(cars[i].x - cars[i - 1].x, cars[i].z - cars[i - 1].z) - TRAINS.body.car;
        expect(gap).toBeGreaterThan(0.4);
        expect(gap).toBeLessThan(TRAINS.body.gap + 0.05);
      }
      // in a bend the middle of a car is a little inside it, and still clear of the masts
      const line = stations(rail, 1);
      for (const c of cars) expect(Math.min(...line.map((p) => Math.hypot(p.x - c.x, p.z - c.z)))).toBeLessThan(RAILWAY.mast.off - TRAINS.body.width / 2 - 0.4);
    }
  });

  it('is wholly in the hill when it comes and when it goes', () => {
    const { dark } = RAILWAY.portal;
    // coming out: at the start of its trip nothing of it is past the dark
    expect(fronts(0, track.length)[0]).toBeGreaterThanOrEqual(0);
    const [start, end] = mouths(stations(rail, RAILWAY.bed.step));
    const out = (m: typeof start, c: { x: number; z: number }) => (c.x - m.x) * m.ox + (c.z - m.z) * m.oz;
    expect(out(start, track.cars(0)[0]) + TRAINS.body.car / 2).toBeLessThan(0.01);
    const last = track.cars(track.length + TRAINS.length)[TRAINS.body.count - 1];
    expect(out(end, last) + TRAINS.body.car / 2).toBeLessThan(0.01);
    expect(dark).toBeLessThan(HILL.from);
  });
});

describe("the tunnel's mouths", () => {
  const line = stations(rail, RAILWAY.bed.step);

  it('have the hill over the block that holds it, and the way clear before them', () => {
    const { half, high, deep, dark } = RAILWAY.portal;
    for (const m of mouths(line)) {
      const land = (a: number, d: number) => terrain.height(m.x - m.oz * a - m.ox * d, m.z + m.ox * a - m.oz * d) - m.y;
      expect(land(0, deep + 4)).toBeGreaterThan(high - 1);
      for (const a of [-half, 0, half]) expect(land(a, deep + 6)).toBeGreaterThan(TRAINS.body.roof + 1);
      for (const a of [-1.5, 0, 1.5]) for (const d of [dark - 0.1, 0, -10]) expect(land(a, d)).toBeLessThan(0);
    }
  });

  it('let a car in only a little way', () => {
    for (const m of mouths(line)) {
      const walls = mouthWalls(m);
      expect(walls).toHaveLength(3);
      const inside = (f: number[]) => Math.min(...[0, 2, 4, 6].map((i) => -((f[i] - m.x) * m.ox + (f[i + 1] - m.z) * m.oz)));
      expect(inside(walls[2])).toBeCloseTo(RAILWAY.portal.dark * 0.7);
    }
  });
});

describe('the player in its way', () => {
  /** A train that is only where its cars are. */
  const trains = (front: number) => Object.assign(Object.create(Trains.prototype) as Trains, { track, front, cars: track.cars(front) });

  it('is moved aside before the front reaches it, whichever side it is nearer to', () => {
    for (const side of [0.9, -0.9]) {
      const [x, , z] = track.at(5000);
      const [bx, , bz] = track.at(5001);
      const [ux, uz] = [bx - x, bz - z];
      const car = { x: x - uz * side, z: z + ux * side, bump: 0 };
      let most = 0;
      for (let front = 4960; front < 5100; front += TRAINS.speed / 60) {
        const before = [car.x, car.z];
        const t = trains(front);
        t.clear(car, 0.9);
        most = Math.max(most, Math.hypot(car.x - before[0], car.z - before[1]));
        expect(t.touches(car.x, car.z, 0.9)).toBe(false);
      }
      const aside = (car.z - z) * ux - (car.x - x) * uz;
      expect(Math.sign(aside)).toBe(Math.sign(side));
      expect(Math.abs(aside)).toBeLessThan(3.2);
      // a shove, not a jump
      expect(most).toBeLessThan(0.6);
      expect(car.bump).toBeGreaterThan(0);
    }
  });

  it('is left alone beside the line', () => {
    const [x, , z] = track.at(5000);
    const [bx, , bz] = track.at(5001);
    const car = { x: x - (bz - z) * 4, z: z + (bx - x) * 4, bump: 0 };
    for (let front = 4960; front < 5100; front += 0.5) expect(trains(front).clear(car, 0.9)).toBe(false);
  });
});
