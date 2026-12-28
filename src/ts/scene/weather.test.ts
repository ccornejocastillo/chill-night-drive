import { describe, expect, it } from 'vitest';
import { WEATHER } from '../config';
import { Weather } from './weather';

/** Runs the weather for `seconds` in 1 s steps; returns the share of time it was raining. */
function run(w: Weather, seconds: number): number {
  let wet = 0;
  for (let t = 0; t < seconds; t++) {
    w.update(1);
    if (w.raining) wet++;
  }
  return wet / seconds;
}

describe('Weather', () => {
  it('starts dry, and the first shower comes within the first-rain window', () => {
    const w = new Weather(() => 0.5);
    expect(w.intensity).toBe(0);
    expect(w.raining).toBe(false);
    const first = (WEATHER.firstRain[0] + WEATHER.firstRain[1]) / 2;
    run(w, Math.floor(first) - 1);
    expect(w.raining).toBe(false);
    run(w, 2);
    expect(w.raining).toBe(true);
  });

  it('eases in and out instead of switching at once', () => {
    const w = new Weather(() => 0.5);
    w.toggle();
    w.update(1);
    expect(w.intensity).toBeGreaterThan(0);
    expect(w.intensity < 0.1).toBe(true);
    run(w, WEATHER.ramp);
    expect(w.intensity).toBeGreaterThan(0.5);
    w.toggle();
    w.update(1);
    expect(w.intensity).toBeGreaterThan(0.4);
    run(w, WEATHER.ramp);
    expect(w.intensity).toBe(0);
  });

  it('soaks the streets while it rains and dries them slowly after', () => {
    const w = new Weather(() => 0.5);
    expect(w.wetness).toBe(0);
    w.toggle();
    run(w, 20);
    const early = w.wetness;
    expect(early).toBeGreaterThan(0);
    run(w, 100);
    expect(w.wetness).toBe(1);
    w.toggle();
    run(w, WEATHER.ramp + 60);
    expect(w.intensity).toBe(0);
    expect(w.wetness).toBeGreaterThan(0.5);
    run(w, WEATHER.drying);
    expect(w.wetness).toBe(0);
  });

  it('rains about a third of the time in the long run', () => {
    let seed = 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const share = run(new Weather(random), 4 * 3600 * 10);
    expect(share).toBeGreaterThan(0.25);
    expect(share < 0.42).toBe(true);
  });
});
