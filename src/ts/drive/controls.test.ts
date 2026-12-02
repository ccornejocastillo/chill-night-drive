import { describe, expect, it } from 'vitest';
import { CAR } from '../config';
import { combine, type GamepadLike, Pad, readGamepad } from './controls';

const pad = (axes: number[], pressed: number[] = [], values: Record<number, number> = {}): GamepadLike => ({
  axes,
  buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: values[i] ?? Number(pressed.includes(i)) })),
});

describe('Pad', () => {
  it('turns held directions into throttle and steering', () => {
    const p = new Pad();
    p.press('up', 0);
    p.press('left', 0);
    expect(p.read(0)).toEqual({ accel: 1, steer: -1 });
    p.release('left');
    p.press('right', 0);
    expect(p.read(0).steer).toBe(1);
    p.clear();
    expect(p.read(0)).toEqual({ accel: 0, steer: 0 });
  });

  it('brakes harder the longer down is held', () => {
    const p = new Pad();
    p.press('down', 1000);
    expect(p.read(1000).accel).toBeCloseTo(-CAR.brakeStart);
    expect(p.read(1000 + CAR.brakeRamp * 1000).accel).toBeCloseTo(-1);
    // a second finger or key on down does not restart the ramp
    p.press('down', 1500);
    expect(p.read(1000 + CAR.brakeRamp * 1000).accel).toBeCloseTo(-1);
  });
});

describe('readGamepad', () => {
  it('steers with the left stick, past a small dead zone', () => {
    expect(readGamepad(pad([0.5, 0])).steer).toBe(0.5);
    expect(readGamepad(pad([0.1, 0])).steer).toBe(0);
  });

  it('accelerates with the right trigger and brakes with the left one', () => {
    expect(readGamepad(pad([0, 0], [], { 7: 0.6 })).accel).toBeCloseTo(0.6);
    expect(readGamepad(pad([0, 0], [], { 6: 0.8 })).accel).toBeCloseTo(-0.8);
  });

  it('also drives with the d-pad', () => {
    expect(readGamepad(pad([0, 0], [12, 15]))).toEqual({ accel: 1, steer: 1 });
    expect(readGamepad(pad([0, 0], [13, 14]))).toEqual({ accel: -1, steer: -1 });
  });
});

describe('combine', () => {
  it('adds controls up and keeps each axis within -1…1', () => {
    expect(combine({ accel: 1, steer: 0.5 }, { accel: 1, steer: -1 })).toEqual({ accel: 1, steer: -0.5 });
    expect(combine({ accel: -0.5, steer: 0 }, { accel: -1, steer: 0 })).toEqual({ accel: -1, steer: 0 });
  });
});
