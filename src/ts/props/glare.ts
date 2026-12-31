import * as THREE from 'three';
import { radialTexture } from './textures';

/** Soft points of light, additive, each with its own color. */
export function glare(size: number, max: number): THREE.Points {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage));
  const material = new THREE.PointsMaterial({
    size,
    map: radialTexture([[0, 'rgba(255,255,255,0.9)'], [0.12, 'rgba(255,255,255,0.45)'], [0.4, 'rgba(255,255,255,0.1)'], [1, 'rgba(255,255,255,0)']], 64),
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    // additive light fades to nothing in the fog, not to the fog's color: worked out per light below
    fog: false,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 2;
  return points;
}
