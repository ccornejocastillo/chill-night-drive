import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DRIVE } from '../config';
import type { Pilot } from '../drive/pilot';
import type { Road } from '../types';
import { Driver } from './driver';
import { Route } from './route';

/** A two-way road with a speed limit. */
const road = (maxspeed: number): Road => [12, [], 0, 2, 0, 1, maxspeed, 0];

/** A straight route `length` m long, east, sampled every 2 m, all on road 0. */
function straight(length: number): Route {
  const flat: number[] = [];
  for (let x = 0; x <= length; x += 2) flat.push(x, 0);
  return new Route(flat, [[0, 'Test']], new Array(flat.length / 2).fill(0));
}

/** 400 m east, then a sharp right corner and 400 m south. */
function corner(): Route {
  const flat: number[] = [];
  for (let x = 0; x <= 400; x += 2) flat.push(x, 0);
  for (let z = 2; z <= 400; z += 2) flat.push(400, z);
  return new Route(flat, [[0, 'Test']], new Array(flat.length / 2).fill(0));
}

const run = (pilot: Pilot, seconds: number, each?: () => void) => {
  for (let t = 0; t < seconds; t += 0.05) {
    pilot.update(0.05);
    each?.();
  }
};

describe('Driver (the autopilot)', () => {
  it('speeds up to the road limit and never goes over it', () => {
    const driver = new Driver(straight(3000), [road(50)]);
    let top = 0;
    run(driver, 60, () => (top = Math.max(top, driver.speed)));
    expect(driver.speed).toBeCloseTo(50 / 3.6, 1);
    expect(top <= 50 / 3.6 + 1e-9).toBe(true);
    expect(driver.limit).toBe(50);
  });

  it('uses the default limit where OSM has none', () => {
    const driver = new Driver(straight(3000), [road(0)]);
    run(driver, 60);
    expect(driver.limit).toBe(DRIVE.defaultLimit);
    expect(driver.speed).toBeCloseTo(DRIVE.defaultLimit / 3.6, 1);
  });

  it('slows down before a sharp corner and steers right through it', () => {
    const driver = new Driver(corner(), [road(60)]);
    run(driver, 25);
    expect(driver.speed).toBeCloseTo(60 / 3.6, 1);
    let slowest = Infinity;
    let steer = 0;
    while (driver.s < 410) {
      driver.update(0.05);
      if (Math.abs(driver.s - 400) < 6) steer = Math.max(steer, driver.steer);
      slowest = Math.min(slowest, driver.speed);
    }
    expect(slowest < 60 / 3.6 - 5).toBe(true);
    expect(slowest >= DRIVE.minSpeed - 1e-9).toBe(true);
    // heading goes from east to south: a right turn
    expect(steer > 0.5).toBe(true);
  });

  it('keeps the camera at eye height, in a lane right of the centerline, looking ahead', () => {
    const driver = new Driver(straight(3000), [road(50)]);
    const camera = new THREE.PerspectiveCamera();
    run(driver, 5);
    for (let i = 0; i < 200; i++) driver.placeCamera(camera, 0.05);
    const p = driver.route.at(driver.s);
    expect(camera.position.x).toBeCloseTo(p.x);
    // driving east, the right-hand side is +z (south)
    expect(camera.position.z > 0.5).toBe(true);
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    expect(forward.x > 0.9).toBe(true);
  });
});
