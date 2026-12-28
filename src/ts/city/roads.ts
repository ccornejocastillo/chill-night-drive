import * as THREE from 'three';
import { RELIEF, ROADS, WET } from '../config';
import { ELEVATED, type Road, roadMedian } from '../types';
import { append, drape, roadHeight } from './drape';
import { offsetLine, ribbon, skirtQuads, toPoints } from './geometry';
import { Terrain } from './terrain';
import type { Surface } from './surface';
import { tiledTriangles } from './tiles';
import { clearAround, junctionClearances } from './junctions';
import { RELIEF_GLSL, reliefUniform } from './relief';
import { WETNESS, wetness } from './wetness';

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
 * The wet sheen: wet asphalt mirrors the glow of the sky near the horizon, more the flatter you look
 * at it (Fresnel), so the road brightens towards the distance, and more the wetter it is (wetness.ts).
 * GLSL, with the world position and the camera at hand; used by the asphalt and by the paint where it fades into the asphalt.
 */
const SHEEN = (pos: string) =>
  `vec3 wetSheen = vec3(${WET.sheen.map((c) => c.toFixed(3)).join(', ')}) * pow(1.0 - clamp((cameraPosition.y - ${pos}.y) / max(distance(cameraPosition, ${pos}), 0.001), 0.0, 1.0), ${WET.sheenPower.toFixed(1)}) * shine(${pos}.xz);`;

/** Adds the wet sheen to a material, before `<opaque_fragment>`, onto the variable `target`, and the street's relief: `tone` is how much it shows in the material's own color. */
function addSheen(shader: THREE.WebGLProgramParametersWithUniforms, target: string, tone: number) {
  shader.uniforms.wetness = wetness;
  shader.uniforms.relief = reliefUniform();
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nvarying vec3 vWorldPos;\n${WETNESS}\n${RELIEF_GLSL}`)
    .replace('#include <color_fragment>', `#include <color_fragment>\nfloat reliefTone = reliefAt(vWorldPos.xz).z * mix(1.0, ${RELIEF.soaked.toFixed(2)}, wetness);\ndiffuseColor.rgb *= 1.0 + ${tone.toFixed(2)} * reliefTone;`)
    .replace('#include <opaque_fragment>', `${SHEEN('vWorldPos')}\nwetSheen *= 1.0 + ${RELIEF.sheen.toFixed(2)} * reliefTone;\n${target} += wetSheen;\n#include <opaque_fragment>`);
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
        `#include <opaque_fragment>\ngl_FragColor.rgb = mix(gl_FragColor.rgb, asphalt + wetSheen, smoothstep(${near.toFixed(1)}, ${far.toFixed(1)}, vPaintDist));`,
      );
    // the sheen is computed (and added to the paint itself, a little) before the fade
    addSheen(shader, 'outgoingLight', RELIEF.paint);
  };
  return material;
}

/**
 * Asphalt for every road (on `decks`, where given: roads blend into each other at junctions), plus lane markings on roads with two or more lanes and on main roads:
 * white dashes between lanes, a double yellow center line on two-way roads and edge lines on main roads.
 * Markings stop short of every junction, so they never run across the road that meets this one.
 */
export function createRoads(roads: Road[], terrain = Terrain.flat, roadY: (number[] | 0)[] = [], decks?: Surface): THREE.Group {
  const group = new THREE.Group();
  const asphalt: number[] = [];
  const white: number[] = [];
  const yellow: number[] = [];
  // on a city with relief each road's edges reach down to the ground beside it (`ROADS.skirt` past it)
  const edges: number[] = [];

  const clearances = junctionClearances(roads, ROADS.junctionMargin);
  roads.forEach((road, r) => {
    // each road is built flat, then laid on the ground (or its bridge deck)
    const [w, flat, , lanes, oneway, main] = road;
    // where roads overlap (junctions) they share one blended surface, so none steps up onto another
    const own = roadHeight(road, terrain, roadY[r]);
    // (an elevated deck blends only with the decks it meets, up on its own layer)
    const layer = road[7] === ELEVATED ? 1 : 0;
    const height = own && decks ? (x: number, z: number) => decks.deck(x, z, layer, layer ? own(x, z) : undefined) ?? own(x, z) : own;
    const surface: number[] = [];
    const whiteHere: number[] = [];
    const yellowHere: number[] = [];
    build(w, flat, lanes, oneway, main, roadMedian(road), clearances[r], surface, whiteHere, yellowHere);
    append(asphalt, drape(surface, height));
    append(white, drape(whiteHere, height));
    append(yellow, drape(yellowHere, height));
    // a road on the ground: its edges reach down to the ground beside it (bridges have their own deck)
    if (height && !road[7]) {
      const pts = toPoints(flat);
      const ground = (x: number, z: number) => terrain.height(x, z);
      for (const o of [w / 2, -w / 2]) skirtQuads(pts, o, ROADS.height, height, ground, ROADS.skirt, edges);
    }
  });

  const wet = new THREE.MeshStandardMaterial({ color: ROADS.asphalt, roughness: 0.5, metalness: 0.1, side: THREE.DoubleSide });
  wet.onBeforeCompile = (shader) => addSheen(shader, 'outgoingLight', RELIEF.asphalt);
  // in tiles, so only the ones near the camera are drawn
  group.add(tiledTriangles(asphalt, wet));
  if (edges.length) group.add(tiledTriangles(edges, new THREE.MeshLambertMaterial({ color: ROADS.asphalt, side: THREE.DoubleSide })));
  group.add(tiledTriangles(white, paint(ROADS.white)));
  group.add(tiledTriangles(yellow, paint(ROADS.yellow)));
  return group;
}

/** One road's surface and markings, flat (at the heights above the ground they will have). */
function build(
  w: number,
  flat: Road[1],
  lanes: number,
  oneway: Road[4],
  main: Road[5],
  median: number,
  clearance: Parameters<typeof clearAround>[1],
  asphalt: number[],
  white: number[],
  yellow: number[],
) {
    const pts = toPoints(flat);
    ribbon(pts, w, ROADS.height, asphalt);
    if (lanes < 2 && !main) return;

    // a median parts the two directions: their lanes start at its edges
    const laneW = Math.min(3.6, (w - 0.6 - median) / lanes);
    const half = (laneW * lanes) / 2 + median / 2;
    const at = (k: number) => (k < lanes / 2 ? -half + k * laneW : half - (lanes - k) * laneW);
    // above the asphalt by more than draping's tolerance, so a marking never sinks into it on a slope
    const y = ROADS.height + 0.05;
    for (const piece of clearAround(pts, clearance)) {
      for (let k = 1; k < lanes; k++) {
        const line = offsetLine(piece, at(k));
        if (!oneway && k === lanes / 2) {
          // the center: a double yellow line, or a yellow line at each edge of the median
          for (const e of median ? [-median / 2 + 0.2, median / 2 - 0.2] : [-0.16, 0.16]) ribbon(offsetLine(line, e), 0.11, y, yellow);
        } else {
          dashes(line, 0.13, y, 3, 6, white);
        }
      }
      if (main && lanes >= 2) for (const e of [-half + 0.25, half - 0.25]) ribbon(offsetLine(piece, e), 0.1, y, white);
    }
}
