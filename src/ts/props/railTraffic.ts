import { GATES, TRAINS } from '../config';

// When trains go along the railway, and what the level crossings do meanwhile (docs/design.md §5.7). Plain
// arithmetic on the game clock, tested on its own. trains.ts draws them.

/** Where the first train's front is at time 0, and each one after it `TRAINS.every` seconds later: how long since the last front went by a point `s` m along the line. */
function since(s: number, t: number): number {
  const { every, speed } = TRAINS;
  const dt = (t - s / speed) % every;
  return dt < 0 ? dt + every : dt;
}

/** Where the front of every train out of the tunnel is, on a line `length` m long: from the first meters of one that comes out to the last car of one that goes in. */
export function fronts(t: number, length: number): number[] {
  const { every, speed } = TRAINS;
  const out: number[] = [];
  for (let front = since(0, t) * speed; front < length + TRAINS.length; front += every * speed) out.push(front);
  return out;
}

/** What a level crossing is doing. */
export interface GateState {
  /** Its red lights blink and its bell rings. */
  lit: boolean;
  /** How far down its barriers are: 0 up, 1 down. */
  down: number;
  /** Whoever has not reached the line must stop. */
  shut: boolean;
}

const smooth = (v: number) => {
  const c = Math.max(0, Math.min(1, v));
  return c * c * (3 - 2 * c);
};

/** A level crossing `s` m along the line, at time `t`: first the lights, then the barriers, then the train, and all back again. */
export function gateState(s: number, t: number): GateState {
  const { every, speed, length } = TRAINS;
  const { warn, lag, lower, clear, raise } = GATES;
  const after = since(s, t);
  // seconds since the lights began for the train that comes next, and since the last one's end went by
  const began = after - (every - warn);
  const gone = after - length / speed - clear;
  if (began >= 0) return { lit: true, down: smooth((began - lag) / lower), shut: true };
  if (gone < 0) return { lit: true, down: 1, shut: true };
  if (gone < raise) return { lit: true, down: 1 - smooth(gone / raise), shut: gone < raise * 0.7 };
  return { lit: false, down: 0, shut: false };
}
