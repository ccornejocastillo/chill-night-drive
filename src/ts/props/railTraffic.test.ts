import { expect, it } from 'vitest';
import { GATES, TRAINS } from '../config';
import { gateState } from './railTraffic';

const S = 3000;
/** When a train's front gets to `S`. */
const T = S / TRAINS.speed + TRAINS.every;
const gone = T + TRAINS.length / TRAINS.speed;

it('is open most of the time', () => {
  let open = 0;
  for (let t = 0; t < TRAINS.every; t++) if (!gateState(S, t).lit) open++;
  expect(open / TRAINS.every).toBeGreaterThan(0.8);
  expect(gateState(S, T - GATES.warn - 1)).toEqual({ lit: false, down: 0, shut: false });
});

it('blinks first, then lowers its barriers, well before the train', () => {
  expect(gateState(S, T - GATES.warn + 1)).toEqual({ lit: true, down: 0, shut: true });
  expect(gateState(S, T - GATES.warn + GATES.lag + GATES.lower + 0.1).down).toBe(1);
  expect(GATES.warn - GATES.lag - GATES.lower).toBeGreaterThan(5);
});

it('stays closed until the last car is by', () => {
  for (let t = T; t < gone + GATES.clear; t += 0.2) expect(gateState(S, t)).toEqual({ lit: true, down: 1, shut: true });
  expect(gateState(S, gone + GATES.clear + GATES.raise + 0.1).lit).toBe(false);
});

it('moves its barriers without a jump, and closes farther along later', () => {
  for (let t = 0; t < TRAINS.every * 2; t += 0.05) expect(Math.abs(gateState(S, t + 0.05).down - gateState(S, t).down)).toBeLessThan(0.05);
  expect(gateState(S, T).down).toBe(1);
  expect(gateState(S + 600, T).lit).toBe(false);
});
