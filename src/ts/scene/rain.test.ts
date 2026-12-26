import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CAMERA, RAIN } from '../config';
import { Rain } from './rain';

test('the rain falls round the car at any height, from the sea to the volcano', () => {
  const rain = new Rain();
  const { center } = (rain.mesh.material as THREE.ShaderMaterial).uniforms;
  for (const road of [0, 24, 108]) {
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(10, road + CAMERA.eyeHeight, -20);
    rain.update(5, 1, camera);
    // the floor of the box is under the road and its top well over the car
    expect(center.value.y).toBeCloseTo(road - RAIN.below);
    expect(center.value.y + RAIN.box[1]).toBeGreaterThan(road + 10);
  }
});
