import { expect, test } from 'vitest';
import { SOUND } from '../config';
import { bellLoop, engineLoop, trainLoop, windLoop } from './loops';

const RATE = 22050;
const loudness = (a: Float32Array) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
/** How strong a note is in a loop. */
const note = (a: Float32Array, hz: number) => {
  let [re, im] = [0, 0];
  a.forEach((v, i) => {
    re += v * Math.cos((2 * Math.PI * hz * i) / RATE);
    im += v * Math.sin((2 * Math.PI * hz * i) / RATE);
  });
  return Math.hypot(re, im) / a.length;
};

test('an engine fires at its own beat: the four evenly, the twin with a gallop', () => {
  const rpm = 3000;
  const cycle = rpm / 120;
  const four = engineLoop(SOUND.vehicles.car.voice, rpm, RATE);
  expect(note(four, cycle * 4)).toBeGreaterThan(5 * note(four, cycle));
  // two firings a cycle, but unevenly spaced: the odd harmonics of the cycle are there too
  const twin = engineLoop(SOUND.vehicles.motorcycle.voice, rpm, RATE);
  expect(note(twin, cycle * 3)).toBeGreaterThan(0.25 * note(twin, cycle * 2));
});

test('the loops are as loud as each other, do not clip and join without a click', () => {
  for (const a of [engineLoop(SOUND.vehicles.car.voice, 1300, RATE), engineLoop(SOUND.vehicles.motorcycle.voice, 1500, RATE), windLoop(2, RATE), bellLoop(SOUND.bell, RATE), trainLoop(SOUND.train, RATE)]) {
    expect(loudness(a)).toBeCloseTo(0.25, 2);
    let [peak, step] = [0, 0];
    for (let i = 0; i < a.length; i++) {
      peak = Math.max(peak, Math.abs(a[i]));
      if (i) step = Math.max(step, Math.abs(a[i] - a[i - 1]));
    }
    expect(peak).toBeLessThan(1);
    expect(Math.abs(a[0] - a[a.length - 1])).toBeLessThanOrEqual(step);
  }
});
