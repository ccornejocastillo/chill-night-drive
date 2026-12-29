import * as THREE from 'three';
import { SKY } from '../config';
import { NIGHT_SKY } from './nightMirror';

/**
 * Gradient sky dome: navy at the top, lighter towards the horizon, with a faint amber glow
 * from the city on the horizon. It follows the camera, so it never gets closer.
 */
export function createSky(): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vP;
      void main() {
        vP = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vP;
      ${NIGHT_SKY}
      void main() {
        float h = clamp(normalize(vP).y, 0.0, 1.0);
        gl_FragColor = vec4(nightSky(h), 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(SKY.radius, 32, 16), material);
  sky.renderOrder = -10;
  return sky;
}
