import * as THREE from 'three';
import { expect, test } from 'vitest';
import { wallUvs } from './buildings';

/** A 10 × 10 m block, `depth` m high, as buildings.ts extrudes it. */
function block(depth: number) {
  const shape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(10, 0), new THREE.Vector2(10, 10), new THREE.Vector2(0, 10)]);
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
}

test("a facade's texture runs up from the ground, on through a setback", () => {
  for (const [from, sunk] of [[0, 0], [0, 0.5], [30, 0.5]]) {
    const geo = block(12);
    wallUvs(geo, from, sunk);
    const [pos, uv] = [geo.getAttribute('position'), geo.getAttribute('uv')];
    const walls = geo.groups[1];
    for (let i = walls.start; i < walls.start + walls.count; i++) expect(uv.getY(i)).toBeCloseTo(from + pos.getZ(i) - sunk, 4);
  }
});

test('a roof takes one point of the texture, so no lit windows lie on it', () => {
  const geo = block(12);
  wallUvs(geo, 0, 0);
  const uv = geo.getAttribute('uv');
  const caps = geo.groups[0];
  const points = new Set(Array.from({ length: caps.count }, (_, i) => `${uv.getX(caps.start + i)},${uv.getY(caps.start + i)}`));
  expect(points.size).toBe(1);
});
