import * as THREE from 'three';
import { expect, test } from 'vitest';
import { boatGeometry } from './boats';

test('a boat is the right way out: its deck and roof face the sky, and its sides the water around', () => {
  const p = boatGeometry().getAttribute('position');
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let [volume, up] = [0, 0];
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1);
    c.fromBufferAttribute(p, i + 2);
    volume += a.dot(b.clone().cross(c)) / 6;
    const normal = b.sub(a).cross(c.sub(a));
    if (Math.abs(normal.y) > 0.95 * normal.length()) expect(normal.y).toBeGreaterThan(0), up++;
  }
  expect(volume).toBeGreaterThan(0);
  // the deck's three triangles, and two each for the cabin and the mast
  expect(up).toBe(7);
});
