import * as THREE from 'three';
import { SKY } from '../config';

const v3 = (c: readonly number[]) => `vec3(${c.map((x) => x.toFixed(3)).join(', ')})`;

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
      void main() {
        float h = clamp(normalize(vP).y, 0.0, 1.0);
        vec3 c = mix(${v3(SKY.horizon)}, ${v3(SKY.zenith)}, pow(h, 0.45));
        c += ${v3(SKY.glow)} * exp(-h * 14.0);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(SKY.radius, 32, 16), material);
  sky.renderOrder = -10;
  return sky;
}
