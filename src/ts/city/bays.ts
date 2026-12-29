import * as THREE from 'three';
import { BUILDINGS } from '../config';
import type { Flat } from '../types';

// The lit ground floors and lower floors of the towers and offices, as lights for the street to
// reflect (docs/design.md §5.2). All the buildings of a kind share one facade texture that repeats
// over their walls, so where a bay of it falls on a wall, and with it its light, is worked out here.

/** One bay of a wall by a street: the middle of it, the way it faces (its normal), and which bay of the texture it shows. */
export interface Bay {
  x: number;
  z: number;
  out: [number, number];
  bay: number;
}

/**
 * The bays of the walls of a footprint that face a street. The texture runs along a wall by x, or by
 * -z where the wall runs more that way (as three.js lays it on an extruded shape), in meters, and it
 * repeats every `BUILDINGS.facade.width` m, `BUILDINGS.facade.bays` to a repeat. A bay less than half on its wall is left out.
 */
export function streetBays(flat: Flat, onStreet: (x: number, z: number) => boolean): Bay[] {
  const { width, bays } = BUILDINGS.facade;
  const size = width / bays;
  const n = flat.length / 2;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area += flat[i * 2] * flat[j * 2 + 1] - flat[j * 2] * flat[i * 2 + 1];
  }
  const turn = Math.sign(area);
  const out: Bay[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [ax, az, bx, bz] = [flat[i * 2], flat[i * 2 + 1], flat[j * 2], flat[j * 2 + 1]];
    const [dx, dz] = [bx - ax, bz - az];
    const length = Math.hypot(dx, dz);
    if (length < 1) continue;
    const normal: [number, number] = [(dz / length) * turn, (-dx / length) * turn];
    const [from, to] = Math.abs(dz) < Math.abs(dx) ? [ax, bx] : [-az, -bz];
    const [low, high] = [Math.min(from, to), Math.max(from, to)];
    for (let k = Math.floor(low / size); k * size < high; k++) {
      const [a, b] = [Math.max(low, k * size), Math.min(high, (k + 1) * size)];
      if (b - a < size / 2) continue;
      const t = ((a + b) / 2 - from) / (to - from);
      const [x, z] = [ax + dx * t, az + dz * t];
      if (onStreet(x + normal[0], z + normal[1])) out.push({ x, z, out: normal, bay: ((k % bays) + bays) % bays });
    }
  }
  return out;
}

/** The mean light of each bay of a facade between two heights of its canvas (0 its foot, 1 its top), linear. */
export function bayLights(canvas: HTMLCanvasElement, from: number, to: number): THREE.Color[] {
  const { bays } = BUILDINGS.facade;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('2D canvas not available');
  const w = canvas.width / bays;
  const h = Math.round((to - from) * canvas.height);
  const pixel = new THREE.Color();
  return Array.from({ length: bays }, (_, i) => {
    const { data } = g.getImageData(i * w, Math.round((1 - to) * canvas.height), w, h);
    const sum = new THREE.Color(0, 0, 0);
    for (let k = 0; k < data.length; k += 4) sum.add(pixel.setRGB(data[k] / 255, data[k + 1] / 255, data[k + 2] / 255).convertSRGBToLinear());
    return sum.multiplyScalar(4 / data.length);
  });
}
