import { describe, expect, it } from 'vitest';
import { Surface } from '../city/surface';
import { Terrain } from '../city/terrain';
import { RoadFinder } from '../drive/roads';
import type { Road } from '../types';
import { type DriveKit, Session, type SessionDeps } from './session';

const road: Road = [12, [-100, 0, 2000, 0], 0, 2, 0, 1, 50, 0];

const kit: DriveKit = { bounds: () => () => true, finder: new RoadFinder([road]), roads: [road], names: ['Test'], surface: new Surface(Terrain.flat), level: { y: NaN } };

/** A session on a straight road; fades wait until the test runs them. */
function setup(over: Partial<SessionDeps> = {}) {
  const calls = { fades: 0 };
  const pending: (() => void)[] = [];
  const session = new Session({
    drive: kit,
    input: () => () => ({ accel: 0, steer: 0 }),
    fade: (swap) => {
      calls.fades++;
      pending.push(swap);
    },
    ...over,
  });
  const runFades = () => pending.splice(0).forEach((f) => f());
  return { session, calls, runFades };
}

const run = (s: Session, seconds: number) => {
  for (let t = 0; t < seconds; t += 0.05) s.step(0.05);
};

describe('Session', () => {
  it('waits for the start: nothing moves before it', () => {
    const { session } = setup();
    run(session, 2);
    expect(session.clock).toBe(0);
    expect(session.manual).toBeNull();
  });

  it('starts the car stopped where it is told', () => {
    const { session } = setup();
    session.start({ x: 40, z: 0, heading: 0 });
    expect(session.manual?.car.x).toBeCloseTo(40);
    expect(session.manual?.car.speed).toBe(0);
  });

  it('runs the clock, but not while paused', () => {
    const { session } = setup();
    session.start({ x: 0, z: 0, heading: 0 });
    run(session, 3);
    const clock = session.clock;
    expect(clock).toBeGreaterThan(2.9);
    session.paused = true;
    run(session, 3);
    expect(session.clock).toBe(clock);
  });

  it('travels behind one fade, and ignores a second trip while black', () => {
    const { session, calls, runFades } = setup();
    session.start({ x: 0, z: 0, heading: 0 });
    expect(session.travelTo(500, 0, Math.PI)).toBe(true);
    expect(session.travelTo(900, 0, 0)).toBe(false);
    expect(calls.fades).toBe(1);
    expect(session.manual?.car.x).toBeCloseTo(0);
    runFades();
    expect(session.manual?.car.x).toBeCloseTo(500);
    expect(session.manual?.car.speed).toBe(0);
  });

  it('changes vehicle behind a fade, stopped where the player is, and keeps it on a trip', () => {
    const { session, calls, runFades } = setup();
    session.start({ x: 40, z: 0, heading: 0 });
    expect(session.manual?.vehicle).toBe('car');
    expect(session.change('car')).toBe(false);
    expect(session.change('motorcycle')).toBe(true);
    expect(session.change('motorcycle')).toBe(false);
    expect(calls.fades).toBe(1);
    runFades();
    expect(session.manual?.vehicle).toBe('motorcycle');
    expect(session.manual?.car.x).toBeCloseTo(40);
    session.travelTo(500, 0, 0);
    runFades();
    expect(session.manual?.vehicle).toBe('motorcycle');
  });

  it('sits in another vehicle at once, on the spot, while choosing', () => {
    const { session, calls } = setup();
    session.start({ x: 40, z: 0, heading: 0 });
    session.paused = true;
    session.sit('motorcycle');
    expect(calls.fades).toBe(0);
    expect(session.manual?.vehicle).toBe('motorcycle');
    expect(session.manual?.car.x).toBeCloseTo(40);
  });

  it('starts in the vehicle it is told', () => {
    const { session } = setup({ vehicle: 'motorcycle' });
    session.start({ x: 0, z: 0, heading: 0 });
    expect(session.manual?.vehicle).toBe('motorcycle');
  });

  it('cannot travel before the start', () => {
    const { session } = setup();
    expect(session.travelTo(500, 0, 0)).toBe(false);
  });
});
