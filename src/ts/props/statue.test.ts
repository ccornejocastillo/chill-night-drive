import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BODY, LEGS, dinosaurGeometry, legKnots } from './statue';

describe('dinosaurGeometry', () => {
  const lights = [new THREE.Vector3(2.5, 0.1, 2.5), new THREE.Vector3(-2.5, 0.1, -2.5)];
  const g = dinosaurGeometry(lights);
  const pos = g.getAttribute('position');
  const color = g.getAttribute('color');

  it('stands on its feet, about 21 m long, its head about 8 m up', () => {
    g.computeBoundingBox();
    const box = g.boundingBox!;
    expect(box.min.y).toBeGreaterThan(-0.1);
    expect(box.min.y).toBeLessThan(0.1);
    expect(box.max.x - box.min.x).toBeGreaterThan(20);
    expect(box.max.y).toBeGreaterThan(7.5);
    expect(box.max.y).toBeLessThan(8.5);
    for (let i = 0; i < pos.count * 3; i++) expect(Number.isFinite(pos.array[i])).toBe(true);
  });

  it('faces outward: the top of the back looks up, the belly down, the right side right', () => {
    const normal = g.getAttribute('normal');
    // between the legs (x near 0): the top of the back, the bottom of the belly on the midline, the right flank
    let top = -1;
    let bottom = -1;
    let right = -1;
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(pos.getX(i) + 0.1) > 0.3) continue;
      if (top < 0 || pos.getY(i) > pos.getY(top)) top = i;
      if (Math.abs(pos.getZ(i)) < 0.3 && pos.getY(i) > 1 && (bottom < 0 || pos.getY(i) < pos.getY(bottom))) bottom = i;
      if (right < 0 || pos.getZ(i) > pos.getZ(right)) right = i;
    }
    expect(normal.getY(top)).toBeGreaterThan(0.5);
    expect(normal.getY(bottom)).toBeLessThan(-0.5);
    expect(normal.getZ(right)).toBeGreaterThan(0.5);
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

  it('keeps the top of each leg inside the body, so no leg shows through the flank', () => {
    // the body's oval where a leg starts, from the body knot nearest it
    for (const leg of LEGS) {
      const [, cy, , high, wide] = BODY.reduce((a, b) => (Math.abs(b[0] - leg.x) < Math.abs(a[0] - leg.x) ? b : a));
      for (const [, y, z, r] of legKnots(leg)) {
        // above the lowest third of the oval, the leg's ring must fit inside it (a little bulge allowed)
        if (y < cy - high * 0.65) continue;
        const half = wide * Math.sqrt(Math.max(0, 1 - ((y - cy) / high) ** 2));
        expect(Math.abs(z) + r).toBeLessThan(half + 0.15);
      }
    }
  });
});
