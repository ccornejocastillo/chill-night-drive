import { GARAGE, type VehicleName } from '../config';
import type { Building, CityData, Flat } from '../types';

// Where the player's garage is (docs/design.md §5.7): beside a country road, its door to the road. Pure
// geometry, tested on its own; garage.ts draws it.

/** A place on the garage's own axes: its middle, and the way its door looks (a unit vector). */
export interface GarageSite {
  x: number;
  z: number;
  fx: number;
  fz: number;
  /** From the garage's front to the edge of the road. */
  apron: number;
}

/** The garage beside `GARAGE.street`, on the side `GARAGE.near` is; null in a city without that street. */
export function garageSite(city: Pick<CityData, 'roads' | 'streetNames'>): GarageSite | null {
  const [px, pz] = GARAGE.near;
  let best: { x: number; z: number; d: number; half: number } | null = null;
  for (const [width, f, name, , , , , deck] of city.roads) {
    if (deck || city.streetNames[name] !== GARAGE.street) continue;
    for (let i = 0; i + 3 < f.length; i += 2) {
      const [dx, dz] = [f[i + 2] - f[i], f[i + 3] - f[i + 1]];
      const t = Math.max(0, Math.min(1, ((px - f[i]) * dx + (pz - f[i + 1]) * dz) / (dx * dx + dz * dz || 1)));
      const [x, z] = [f[i] + dx * t, f[i + 1] + dz * t];
      const d = Math.hypot(px - x, pz - z);
      if (!best || d < best.d) best = { x, z, d, half: width / 2 };
    }
  }
  if (!best || best.d < 1) return null;
  const [fx, fz] = [(best.x - px) / best.d, (best.z - pz) / best.d];
  const back = best.half + GARAGE.apron + GARAGE.depth / 2;
  return { x: best.x - fx * back, z: best.z - fz * back, fx, fz, apron: GARAGE.apron };
}

/** From the garage's axes (x to the right seen from the road, z out of the door) to the map. */
export const fromGarage = (s: GarageSite, x: number, z: number): [number, number] => [s.x + s.fz * x + s.fx * z, s.z - s.fx * x + s.fz * z];
/** And back. */
export const toGarage = (s: GarageSite, x: number, z: number): [number, number] => {
  const [dx, dz] = [x - s.x, z - s.z];
  return [dx * s.fz - dz * s.fx, dx * s.fx + dz * s.fz];
};

/** Half the width and half the length of each vehicle under its cover, and how far ahead of the garage's middle it stands. */
export const COVERED: Record<VehicleName, { half: [number, number]; ahead: number }> = {
  car: { half: [0.95, 2.35], ahead: 1.2 },
  motorcycle: { half: [0.52, 1.15], ahead: 3.2 },
};

/** Whether a circle touches the `vehicle` that waits under its cover in the garage. */
export function hitsCovered(s: GarageSite, vehicle: VehicleName, x: number, z: number, r: number): boolean {
  const [u, v] = toGarage(s, x, z);
  const { half, ahead } = COVERED[vehicle];
  return Math.hypot(Math.max(0, Math.abs(u + GARAGE.bay) - half[0]), Math.max(0, Math.abs(v - ahead) - half[1])) < r;
}

/** Whether (x, z) is on the garage's floor or the slab in front of it, or within `margin` m. */
export function onLot(s: GarageSite, x: number, z: number, margin: number): boolean {
  const [u, v] = toGarage(s, x, z);
  return Math.abs(u) < GARAGE.width / 2 + margin && v > -GARAGE.depth / 2 - margin && v < GARAGE.depth / 2 + s.apron + margin;
}

/** Whether (x, z) is in the view out of the door, across the road: kept clear, so the city shows. */
export function inView(s: GarageSite, x: number, z: number): boolean {
  const [u, v] = toGarage(s, x, z);
  const past = v - (GARAGE.depth / 2 + s.apron + 9);
  return past > 0 && past < GARAGE.view && Math.abs(u) < 10 + past * 0.8;
}

/** Where the vehicle stands at the start: inside, on its side, facing out. */
export function garageStart(s: GarageSite): { x: number; z: number; heading: number } {
  const [x, z] = fromGarage(s, GARAGE.bay, GARAGE.depth / 2 - GARAGE.inside);
  return { x, z, heading: Math.atan2(s.fz, s.fx) };
}

/** The house the garage belongs to, beside it: one more building of the city, drawn like the others (city/house.ts). */
export function garageHouse(s: GarageSite): Building {
  const { side, behind, width, depth, height } = GARAGE.house;
  const front = GARAGE.depth / 2 - behind;
  const [x0, x1, z0, z1] = [side - width / 2, side + width / 2, front - depth, front];
  return [height, [...fromGarage(s, x0, z0), ...fromGarage(s, x1, z0), ...fromGarage(s, x1, z1), ...fromGarage(s, x0, z1)], 0];
}

/** What the vehicle bumps into: the walls, the posts of the door and the bench. */
export function garageWalls(s: GarageSite): Flat[] {
  const { width, depth, wall, door } = GARAGE;
  const [a, b] = [width / 2, depth / 2];
  const box = (x0: number, x1: number, z0: number, z1: number): Flat => [...fromGarage(s, x0, z0), ...fromGarage(s, x1, z0), ...fromGarage(s, x1, z1), ...fromGarage(s, x0, z1)];
  return [
    box(-a, -a + wall, -b, b),
    box(a - wall, a, -b, b),
    box(-a, a, -b, -b + wall),
    // the bench along one side
    box(a - wall - 0.66, a, -0.6, 4.3),
    box(-a, -door / 2, b - wall, b),
    box(door / 2, a, b - wall, b),
  ];
}
