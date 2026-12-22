import { describe, expect, it } from 'vitest';
import { Surface } from '../city/surface';
import { Terrain } from '../city/terrain';
import { DRIVE } from '../config';
import { RoadFinder } from '../drive/roads';
import { Driver } from '../route/driver';
import { Route } from '../route/route';
import type { Road } from '../types';
import { type DriveKit, Session, type SessionDeps } from './session';

const road: Road = [12, [-100, 0, 2000, 0], 0, 2, 0, 1, 50, 0];

/** A straight route east along z = `z`, from x = `x0`, `length` m long, sampled every 2 m. */
function straight(length: number, x0 = 0, z = 0): Route {
  const flat: number[] = [];
  for (let x = 0; x <= length; x += 2) flat.push(x0 + x, z);
  return new Route(flat, [[0, 'Test']], new Array(flat.length / 2).fill(0));
}

const kit: DriveKit = { bounds: () => true, finder: new RoadFinder([road]), roads: [road], names: ['Test'], surface: new Surface(Terrain.flat), level: { y: NaN } };

/** A session on a 1 km route; the planner hands out straight routes and counts the calls. */
function setup(over: Partial<SessionDeps> = {}) {
  const calls = { next: 0, from: 0, fades: 0 };
  const pending: (() => void)[] = [];
  const session = new Session({
    driver: new Driver(straight(1000), [road]),
    planner: {
      next: (current, fromS) => {
        calls.next++;
        const p = current.at(fromS);
        return straight(1000, p.x, p.y);
      },
      from: (x) => {
        calls.from++;
        return straight(1000, x - 20, 0);
      },
    },
    drive: kit,
    input: () => () => ({ accel: 0, steer: 0 }),
    // fades wait until the test runs them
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
  it('waits for a mode: nothing moves until one is chosen', () => {
    const { session } = setup();
    run(session, 2);
    expect(session.clock).toBe(0);
    expect(session.driver.s).toBe(0);
  });

  it('Relaxed: the autopilot drives and the clock runs, but not while paused', () => {
    const { session } = setup();
    session.choose('relaxed');
    expect(session.pilot).toBe(session.driver);
    run(session, 3);
    expect(session.driver.s).toBeGreaterThan(0);
    const [s, clock] = [session.driver.s, session.clock];
    session.paused = true;
    run(session, 3);
    expect(session.driver.s).toBe(s);
    expect(session.clock).toBe(clock);
  });

  it('Drive: the player starts stopped where the first route starts', () => {
    const { session } = setup();
    session.choose('drive');
    expect(session.mode).toBe('drive');
    expect(session.manual?.car.x).toBeCloseTo(0);
    expect(session.manual?.car.speed).toBe(0);
    expect(session.newRoute()).toBe(false);
  });

  it('Relaxed → Drive: the player takes the car where it is, at the same speed', () => {
    const { session } = setup();
    session.choose('relaxed');
    session.driver.s = 300;
    session.driver.v = 12;
    // the camera sits 0.35 m left of the car (north, heading east)
    expect(session.switchMode({ x: 300, z: -0.35 })).toBe(true);
    expect(session.mode).toBe('drive');
    expect(session.manual?.car.x).toBeCloseTo(300);
    expect(session.manual?.car.z).toBeCloseTo(0);
    expect(session.manual?.car.speed).toBe(12);
  });

  it('Drive → Relaxed: a route from the car, joined at its nearest point, behind one fade', () => {
    const { session, calls, runFades } = setup();
    session.choose('drive');
    const car = session.manual?.car;
    if (!car) throw new Error('no car');
    car.x = 500;
    car.speed = 8;
    expect(session.switchMode({ x: 0, z: 0 })).toBe(true);
    // while the screen is black, the car is still the player's and a second switch is ignored
    expect(session.mode).toBe('drive');
    expect(session.switchMode({ x: 0, z: 0 })).toBe(false);
    expect(calls.fades).toBe(1);
    runFades();
    expect(session.mode).toBe('relaxed');
    expect(session.manual).toBeNull();
    expect(calls.from).toBe(1);
    expect(session.driver.route.at(session.driver.s).x).toBeCloseTo(500);
    expect(session.driver.v).toBe(8);
  });

  it('chains the next route once, before this one ends', () => {
    const { session, calls } = setup();
    session.choose('relaxed');
    session.driver.s = 1000 - DRIVE.chainBeforeEnd + 1;
    session.step(0.05);
    session.step(0.05);
    expect(calls.next).toBe(1);
    expect(session.driver.s < 5).toBe(true);
  });

  it('starts over behind a fade when no next route is found', () => {
    // no route ahead: the planner gives up
    const { session, calls, runFades } = setup({ planner: { next: () => null, from: () => null } });
    session.choose('relaxed');
    session.driver.s = 1000 - DRIVE.fadeBeforeEnd + 1;
    session.step(0.05);
    session.step(0.05);
    expect(calls.fades).toBe(1);
    runFades();
    expect(session.driver.s).toBe(0);
  });

  it('without Drive mode it cannot switch', () => {
    const { session } = setup({ drive: null });
    session.choose('drive');
    expect(session.mode).toBe('relaxed');
    expect(session.canSwitch).toBe(false);
    expect(session.switchMode({ x: 0, z: 0 })).toBe(false);
  });
});
