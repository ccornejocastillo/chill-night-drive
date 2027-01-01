import * as THREE from 'three';
import { expect, test } from 'vitest';
import { Surface } from '../city/surface';
import { Terrain } from '../city/terrain';
import type { Road } from '../types';
import type { CarInput } from './car';
import { ManualPilot } from './manual';
import { RoadFinder } from './roads';

const road: Road = [12, [-500, 0, 2000, 0], 0, 2, 0, 1, 50, 0];
const DT = 1 / 60;

/** A motorcycle or a car at `kmh`, with a wall at x = 30. */
function pilot(vehicle: 'car' | 'motorcycle', kmh: number, input: CarInput) {
  const p = new ManualPilot({ x: 0, z: 0, heading: 0 }, () => input, (x) => x < 30, [road], new RoadFinder([road]), new Surface(Terrain.flat), { y: NaN }, vehicle);
  p.car.speed = kmh / 3.6;
  return p;
}

/** The furthest down the camera looks in `seconds`, degrees. */
function dive(p: ManualPilot, seconds: number): number {
  const camera = new THREE.PerspectiveCamera();
  let low = 0;
  for (let t = 0; t < seconds; t += DT) {
    p.update(DT);
    p.placeCamera(camera, DT);
    low = Math.min(low, camera.getWorldDirection(new THREE.Vector3()).y);
  }
  return (-Math.asin(low) * 180) / Math.PI;
}

test('hitting a wall on the motorcycle shakes the view, and does not point it at the ground', () => {
  const still = dive(pilot('motorcycle', 0, { accel: 0, steer: 0 }), 1);
  const hit = pilot('motorcycle', 110, { accel: 0, steer: 0 });
  expect(dive(hit, 3) - still).toBeLessThan(5);
  expect(hit.car.x).toBeLessThan(30);
});

test('the engine pulls in reverse as it does forward', () => {
  const back = pilot('car', -10, { accel: -1, steer: 0 });
  const coasting = pilot('car', -10, { accel: 0, steer: 0 });
  for (let i = 0; i < 60; i++) for (const p of [back, coasting]) p.update(DT);
  expect(back.engine.load).toBeGreaterThan(0.9);
  expect(coasting.engine.load).toBeLessThan(0.05);
});
