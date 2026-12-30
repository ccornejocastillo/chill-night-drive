import * as THREE from 'three';
import { BRIDGES, MIRROR, RELIEF, ROADS, SEAWALL, STREETSCAPE } from '../config';
import { AROUND, mirrorUniforms, NIGHT_SKY, waves } from '../scene/nightMirror';
import { type CityData, ELEVATED } from '../types';
import type { ChannelMask } from './channels';
import { append, drape, footHeight, groundOf, type Height, roadHeight } from './drape';
import { flatPolygons, meshFromTriangles, ribbon, skirtQuads, toPoints, wallQuads } from './geometry';
import { RELIEF_GLSL, reliefUniform, toned } from './relief';
import { Terrain } from './terrain';
import { tiledTriangles } from './tiles';

/**
 * Water that mirrors the night sky, more the flatter you look at it, on slow waves. `open` water (the
 * sea and the lake) also carries the city lights of the horizon, smeared towards the viewer; the
 * channels, down between their walls, do not. Matte underneath: the mirror is all its shine.
 */
export function waterMaterial(open: boolean): THREE.MeshLambertMaterial {
  const { color, emissive } = STREETSCAPE.water;
  const { glance, down, lights, reach, waves: broken } = MIRROR.water;
  const f = (v: number) => v.toFixed(3);
  const material = new THREE.MeshLambertMaterial({ color, emissive, emissiveIntensity: 0.5, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { horizon: mirrorUniforms().horizon, relief: reliefUniform(), waves, horizonLights: { value: open ? lights : 0 } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWater;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWater = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWater;
uniform sampler2D horizon;
uniform float waves;
uniform float horizonLights;
${RELIEF_GLSL}
${NIGHT_SKY}
${AROUND}`)
      .replace('#include <opaque_fragment>', `
vec3 look = normalize(vWater - cameraPosition);
float steep = abs(look.y);
// two sets of swells drifting across each other (the streets' relief tile, much enlarged)
float swell = reliefAt(vWater.xz * 0.31 + vec2(waves * 0.11, waves * 0.05)).z + reliefAt(vWater.zx * 0.19 - vec2(waves * 0.07, waves * 0.09)).z;
float mirror = mix(${f(down)}, ${f(glance)}, pow(1.0 - steep, 5.0)) * (1.0 + 0.35 * swell);
outgoingLight = mix(outgoingLight, nightSky(clamp(steep + 0.12 * abs(swell), 0.0, 1.0)), clamp(mirror, 0.0, 1.0));
#include <opaque_fragment>`)
      // over the fog, as the lights themselves: they shine from beyond it
      .replace('#include <fog_fragment>', `#include <fog_fragment>
if (horizonLights > 0.0) {
  vec3 lamps = texture2D(horizon, vec2(around(look) + 0.0012 * swell, 0.5)).rgb;
  gl_FragColor.rgb += lamps * horizonLights * exp(-steep * ${f(reach)}) * max(0.0, 1.0 + ${f(broken)} * 1.6 * swell);
}`);
  };
  return material;
}

/** The rectangle around some polygons. */
function sheet(polygons: number[][]): number[] {
  let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const f of polygons)
    for (let i = 0; i + 1 < f.length; i += 2) [x0, z0, x1, z1] = [Math.min(x0, f[i]), Math.min(z0, f[i + 1]), Math.max(x1, f[i]), Math.max(z1, f[i + 1])];
  return [x0, z0, x1, z0, x1, z1, x0, z1];
}

/**
 * Parks (by kind), beaches and open water: flat polygons just above the ground. On a city with
 * relief, parks and beaches are colors of the terrain mesh instead (terrainMesh.ts), and each water
 * body lies at its own level (a crater lake sits high on the volcano).
 */
export function createParksAndWater(city: CityData, mask: ChannelMask, water: THREE.Material, terrain = Terrain.flat): THREE.Group {
  const group = new THREE.Group();
  const { parks, beach } = STREETSCAPE;
  if (!terrain.isFlat) {
    const levels = new Map<number, number[]>();
    // the sea of an island is one sheet under the land: its pieces in `water` fan out from the coast, and leave
    // gaps in the coves
    if (city.land?.length) levels.set(0, flatPolygons([sheet(city.water)], STREETSCAPE.water.height));
    city.water.forEach((flat, i) => {
      const level = city.waterLevel?.[i] ?? 0;
      if (level === 0 && city.land?.length) return;
      levels.set(level, flatPolygons([flat], STREETSCAPE.water.height + level, levels.get(level) ?? []));
    });
    for (const list of levels.values()) group.add(meshFromTriangles(list, water));
    return group;
  }
  parks.colors.forEach((color, kind) => {
    const list = city.parks.filter(([k]) => k === kind).map(([, flat]) => flat);
    if (!list.length) return;
    const material = new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: parks.glow });
    group.add(meshFromTriangles(flatPolygons(list, parks.height), mask.cut(material)));
  });
  if (city.beach.length) {
    const material = new THREE.MeshLambertMaterial({
      color: beach.color,
      emissive: beach.emissive,
      emissiveIntensity: 0.6,
    });
    group.add(meshFromTriangles(flatPolygons(city.beach, parks.height), material));
  }
  if (city.water.length) group.add(meshFromTriangles(flatPolygons(city.water, STREETSCAPE.water.height), water));
  return group;
}

/**
 * Sidewalks: a slab with a light curb, both the ones generated along each street (`walks`) and the
 * ones OSM maps separately (footway=sidewalk). Other footpaths lie flush with the ground.
 */
export function createSidewalks(city: CityData, mask: ChannelMask, terrain = Terrain.flat, street: Height | null = null): THREE.Group {
  const { sidewalk, footpath } = STREETSCAPE;
  const ground = groundOf(terrain);
  // on a city with relief a sidewalk lies level with its road (`street`), and its curbs reach down
  // past the bed the road sits on, so no gap shows under them
  const level = street ?? ground;
  const top: number[] = [];
  const curb: number[] = [];
  const add = (w: number, pts: THREE.Vector2[]) => {
    ribbon(pts, w, sidewalk.height, top);
    for (const o of [w / 2, -w / 2]) {
      if (level && ground) skirtQuads(pts, o, sidewalk.height, level, ground, ROADS.skirt, curb);
      else wallQuads(pts, o, 0, sidewalk.height, curb);
    }
  };
  for (const [w, flat] of city.walks) add(w, toPoints(flat));
  const paths: number[] = [];
  const bridgePaths: number[] = [];
  for (const [w, flat, bridge, isSidewalk] of city.foot) {
    if (isSidewalk && !bridge) add(Math.max(w, sidewalk.minWidth), toPoints(flat));
    else if (bridge) append(bridgePaths, drape(ribbon(toPoints(flat), w, footpath.height), footHeight(flat, bridge, terrain)));
    else ribbon(toPoints(flat), w, footpath.height, paths);
  }
  drapeAll(level, top);
  drapeAll(ground, paths);

  const group = new THREE.Group();
  const side = THREE.DoubleSide;
  // the two biggest meshes of the city, in tiles: only the ones near the camera are drawn
  group.add(tiledTriangles(top, mask.cut(toned(new THREE.MeshLambertMaterial({ color: sidewalk.color, side }), RELIEF.sidewalk))));
  group.add(
    tiledTriangles(
      curb,
      mask.cut(
        new THREE.MeshStandardMaterial({
          color: sidewalk.curb,
          roughness: 0.7,
          emissive: sidewalk.curbGlow,
          emissiveIntensity: 0.6,
          side,
        }),
      ),
    ),
  );
  const pathMaterial = new THREE.MeshLambertMaterial({ color: footpath.color, side });
  group.add(meshFromTriangles(paths, mask.cut(pathMaterial.clone())));
  // footbridges cross the channels, so they are not cut
  group.add(meshFromTriangles(bridgePaths, pathMaterial));
  return group;
}

/**
 * The seafront's low walls (generated cities): concrete, `SEAWALL.height` high, with a faint light
 * line along the top, between the seafront's sidewalk and the sea.
 */
export function createSeawalls(walls: number[][], terrain = Terrain.flat): THREE.Group {
  const sides: number[] = [];
  const top: number[] = [];
  const line: number[] = [];
  const { height: h, thickness: t } = SEAWALL;
  for (const flat of walls) {
    const pts = toPoints(flat);
    wallQuads(pts, t / 2, 0, h, sides);
    wallQuads(pts, -t / 2, 0, h, sides);
    ribbon(pts, t, h, top);
    ribbon(pts, 0.08, h + 0.01, line);
  }
  drapeAll(groundOf(terrain), sides, top, line);
  const group = new THREE.Group();
  const side = THREE.DoubleSide;
  const concrete = new THREE.MeshLambertMaterial({ color: SEAWALL.color, emissive: SEAWALL.glow, emissiveIntensity: 0.8, side });
  group.add(meshFromTriangles(sides, concrete), meshFromTriangles(top, concrete));
  group.add(meshFromTriangles(line, new THREE.MeshBasicMaterial({ color: SEAWALL.line, side })));
  return group;
}

/** The seafront's walls as thin footprints, one per segment, for collisions. */
export function seawallFootprints(walls: number[][]): number[][] {
  const out: number[][] = [];
  const t = SEAWALL.thickness / 2;
  for (const f of walls)
    for (let i = 0; i + 3 < f.length; i += 2) {
      const [ax, az, bx, bz] = [f[i], f[i + 1], f[i + 2], f[i + 3]];
      const l = Math.hypot(bx - ax, bz - az) || 1;
      const nx = (-(bz - az) / l) * t;
      const nz = ((bx - ax) / l) * t;
      out.push([ax + nx, az + nz, bx + nx, bz + nz, bx - nx, bz - nz, ax - nx, az - nz]);
    }
  return out;
}

/** The stretches of a deck's line where it stands at least half a meter over the ground. */
function offTheGround(pts: THREE.Vector2[], height: (x: number, z: number) => number, terrain: Terrain): THREE.Vector2[][] {
  const runs: THREE.Vector2[][] = [];
  let run: THREE.Vector2[] = [];
  const up = (p: THREE.Vector2) => height(p.x, p.y) - terrain.height(p.x, p.y) > 0.5;
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) {
      // every ~5 m, so a run starts near where the deck leaves the ground
      const n = Math.max(1, Math.ceil(pts[i - 1].distanceTo(pts[i]) / 5));
      for (let k = 1; k < n; k++) {
        const p = pts[i - 1].clone().lerp(pts[i], k / n);
        if (up(p)) run.push(p);
        else if (run.length) {
          if (run.length > 1) runs.push(run);
          run = [];
        }
      }
    }
    if (up(pts[i])) run.push(pts[i]);
    else if (run.length) {
      if (run.length > 1) runs.push(run);
      run = [];
    }
  }
  if (run.length > 1) runs.push(run);
  return runs;
}

/** Bridges (OSM bridge=yes) and elevated decks: a railing with a neon line on top and the deck seen from below. */
export function createBridges(city: CityData, terrain = Terrain.flat): THREE.Group {
  const rail: number[] = [];
  const deck: number[] = [];
  const neonRoad: number[] = [];
  const neonFoot: number[] = [];
  const { railHeight: h, deckDepth: d } = BRIDGES;
  // each bridge is built flat, then laid along its deck (a straight grade between its ends)
  const add = (w: number, pts: THREE.Vector2[], neon: number[], height: ReturnType<typeof roadHeight>) => {
    const r: number[] = [];
    const k: number[] = [];
    const n: number[] = [];
    for (const side of [1, -1]) {
      const o = (side * w) / 2;
      wallQuads(pts, o, 0.07, h, r);
      wallQuads(pts, o, -d, 0.07, k);
      wallQuads(pts, o, h, h + 0.08, n);
    }
    ribbon(pts, w, -d, k);
    append(rail, drape(r, height));
    append(deck, drape(k, height));
    append(neon, drape(n, height));
  };
  for (const [i, road] of city.roads.entries()) {
    if (!road[7]) continue;
    const height = roadHeight(road, terrain, city.roadY?.[i]);
    if (road[7] !== ELEVATED || !height) {
      add(road[0], toPoints(road[1]), neonRoad, height);
      continue;
    }
    // an elevated deck has its railings and slab only where it has left the ground: at its ends it
    // runs at grade beside the street that turns aside from under it
    for (const run of offTheGround(toPoints(road[1]), height, terrain)) add(road[0], run, neonRoad, height);
  }
  for (const [w, flat, bridge] of city.foot) if (bridge) add(w, toPoints(flat), neonFoot, footHeight(flat, bridge, terrain));

  const side = THREE.DoubleSide;
  const group = new THREE.Group();
  group.add(
    meshFromTriangles(
      rail,
      new THREE.MeshLambertMaterial({ color: BRIDGES.rail, emissive: BRIDGES.railGlow, emissiveIntensity: 0.8, side }),
    ),
  );
  group.add(meshFromTriangles(deck, new THREE.MeshLambertMaterial({ color: BRIDGES.deck, side })));
  group.add(meshFromTriangles(neonRoad, new THREE.MeshBasicMaterial({ color: BRIDGES.neonRoad, side })));
  group.add(meshFromTriangles(neonFoot, new THREE.MeshBasicMaterial({ color: BRIDGES.neonFoot, side })));
  return group;
}

/** Lays several flat triangle lists on the ground, in place (nothing to do in a flat city). */
function drapeAll(ground: ReturnType<typeof groundOf>, ...lists: number[][]) {
  if (!ground) return;
  for (const list of lists) {
    const laid = drape(list, ground);
    list.length = 0;
    append(list, laid);
  }
}
