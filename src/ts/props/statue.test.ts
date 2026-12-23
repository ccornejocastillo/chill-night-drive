import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { dinosaurGeometry } from './statue';

describe('dinosaurGeometry', () => {
  const lights = [new THREE.Vector3(2.5, 0.1, 2.5), new THREE.Vector3(-2.5, 0.1, -2.5)];
  const g = dinosaurGeometry(lights);
  const pos = g.getAttribute('position');
  const color = g.getAttribute('color');

  it('stands on its feet, about 18 m long, its head 8 m up', () => {
    g.computeBoundingBox();
    const box = g.boundingBox!;
    expect(box.min.y).toBeGreaterThan(-0.1);
    expect(box.min.y).toBeLessThan(0.1);
    expect(box.max.x - box.min.x).toBeGreaterThan(17);
    expect(box.max.y).toBeGreaterThan(7.5);
    for (let i = 0; i < pos.count * 3; i++) expect(Number.isFinite(pos.array[i])).toBe(true);
  });

  it('is lit from below: the legs are brighter than the head', () => {
    let low = 0;
    let lowN = 0;
    let high = 0;
    let highN = 0;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const g = color.getY(i);
      if (y < 2) (low += g), lowN++;
      if (y > 7) (high += g), highN++;
    }
    expect(low / lowN).toBeGreaterThan(high / highN);
  });
});
