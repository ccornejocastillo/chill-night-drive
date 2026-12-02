import * as THREE from 'three';
import { ROADS } from '../config';
import type { Road } from '../types';
import { meshFromTriangles, offsetLine, ribbon, toPoints } from './geometry';

/** Dashed line along `line`: `on` meters painted, then `off` meters blank, continuous across segments. */
function dashes(line: THREE.Vector2[], width: number, y: number, on: number, off: number, out: number[]) {
  const period = on + off;
  let acc = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i];
    const b = line[i + 1];
    const len = a.distanceTo(b);
    for (let t = 0; t < len; ) {
      const ph = (acc + t) % period;
      const run = ph < on ? Math.min(on - ph, len - t) : 0;
      const skip = ph < on ? 0 : Math.min(period - ph, len - t);
      if (run > 0.05) {
        const p = new THREE.Vector2().lerpVectors(a, b, t / len);
        const q = new THREE.Vector2().lerpVectors(a, b, (t + run) / len);
        ribbon([p, q], width, y, out);
      }
      t += run + skip;
      if (run <= 0.05 && skip <= 0.05) break;
    }
    acc += len;
  }
}

/**
 * Paint for lane markings. Far away a 10 cm line is thinner than a pixel and flickers as the car
 * moves (aliasing), so the paint fades into the asphalt between `ROADS.paintFade` meters.
 */
export function paint(color: number): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
  const [near, far] = ROADS.paintFade;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.asphalt = { value: new THREE.Color(ROADS.asphalt) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vPaintDist;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvPaintDist = -mvPosition.z;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 asphalt;\nvarying float vPaintDist;')
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>\ngl_FragColor.rgb = mix(gl_FragColor.rgb, asphalt, smoothstep(${near.toFixed(1)}, ${far.toFixed(1)}, vPaintDist));`,
      );
  };
  return material;
}

/**
 * Asphalt for every road, plus lane markings on roads with two or more lanes and on main roads:
 * white dashes between lanes, a double yellow center line on two-way roads and edge lines on main roads.
 */
export function createRoads(roads: Road[]): THREE.Group {
  const group = new THREE.Group();
  const asphalt: number[] = [];
  const white: number[] = [];
  const yellow: number[] = [];

  for (const [w, flat, , lanes, oneway, main] of roads) {
    const pts = toPoints(flat);
    ribbon(pts, w, ROADS.height, asphalt);
    if (lanes < 2 && !main) continue;

    const laneW = Math.min(3.6, (w - 0.6) / lanes);
    const half = (laneW * lanes) / 2;
    const y = ROADS.height + 0.03;
    for (let k = 1; k < lanes; k++) {
      const line = offsetLine(pts, -half + k * laneW);
      if (!oneway && k === lanes / 2) {
        for (const e of [-0.16, 0.16]) ribbon(offsetLine(line, e), 0.11, y, yellow);
      } else {
        dashes(line, 0.13, y, 3, 6, white);
      }
    }
    if (main && lanes >= 2) for (const e of [-half + 0.25, half - 0.25]) ribbon(offsetLine(pts, e), 0.1, y, white);
  }

  group.add(
    meshFromTriangles(
      asphalt,
      new THREE.MeshStandardMaterial({ color: ROADS.asphalt, roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide }),
    ),
  );
  group.add(meshFromTriangles(white, paint(ROADS.white)));
  group.add(meshFromTriangles(yellow, paint(ROADS.yellow)));
  return group;
}
