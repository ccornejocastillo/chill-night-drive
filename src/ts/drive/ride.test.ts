import { describe, expect, it } from 'vitest';
import { Surface } from '../city/surface';
import { Terrain } from '../city/terrain';
import { CAMERA, DRIVE } from '../config';
import type { Road } from '../types';
import { Ride } from './ride';

// flat ground at 5 m, and an elevated deck 8 m wide along x at 20 m
const ground = new Terrain(-200, -200, 10, 41, 41, new Float32Array(41 * 41).fill(5));
const deck: Road = [8, [-100, 0, 100, 0], 0, 2, 0, 0, 30, 2];
const surface = new Surface(ground, [deck], [], [[20, 20]]);

describe('Ride', () => {
  it('looks along the road it is on, not down past a deck’s edge', () => {
    const ride = new Ride(surface);
    // on the deck (the first call finds the ground; the seat then steps up as a car on it would)
    ride.place(0, 0, 10, 0, 1);
    (ride as unknown as { seat: number }).seat = 20;
    // looking 10 m off the deck's side, where the ground is 15 m below
    const { eye, look } = ride.place(0, 0, 0, 10, 1);
    expect(eye).toBeCloseTo(20 + CAMERA.eyeHeight, 5);
    expect(look).toBeGreaterThan(20 - 10 * DRIVE.rideLookGrade + CAMERA.lookHeight - 1e-6);
  });
});
