import * as THREE from 'three';
import { BRIDGES, ROADS, SEAWALL, STREETSCAPE } from '../config';
import { type CityData, ELEVATED } from '../types';
import type { ChannelMask } from './channels';
import { append, drape, footHeight, groundOf, type Height, roadHeight } from './drape';
import { flatPolygons, meshFromTriangles, ribbon, skirtQuads, toPoints, wallQuads } from './geometry';
import { Terrain } from './terrain';
import { tiledTriangles } from './tiles';

/** Shared material for open water (ponds, the estuary) and the water in the channels. */
export function waterMaterial(): THREE.MeshStandardMaterial {
  const { color, emissive } = STREETSCAPE.water;
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.12,
    metalness: 0.3,
    emissive,
    emissiveIntensity: 0.5,
    side: THREE.DoubleSide,
  });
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
    city.water.forEach((flat, i) => {
      const level = city.waterLevel?.[i] ?? 0;
      levels.set(level, flatPolygons([flat], STREETSCAPE.water.height + level, levels.get(level) ?? []));
    });
    for (const list of levels.values()) group.add(meshFromTriangles(list, water));
    return group;
  }
  parks.colors.forEach((color, kind) => {
    const list = city.parks.filter(([k]) => k === kind).map(([, flat]) => flat);
    if (!list.length) return;
    const material = new THREE.MeshStandardMaterial({ color, roughness: 1, emissive: color, emissiveIntensity: parks.glow });
    group.add(meshFromTriangles(flatPolygons(list, parks.height), mask.cut(material)));
  });
  if (city.beach.length) {
    const material = new THREE.MeshStandardMaterial({
      color: beach.color,
      roughness: 1,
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
  group.add(tiledTriangles(top, mask.cut(new THREE.MeshStandardMaterial({ color: sidewalk.color, roughness: 0.85, side }))));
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
  const pathMaterial = new THREE.MeshStandardMaterial({ color: footpath.color, roughness: 0.9, side });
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
  const concrete = new THREE.MeshStandardMaterial({ color: SEAWALL.color, roughness: 0.9, emissive: SEAWALL.glow, emissiveIntensity: 0.8, side });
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
      new THREE.MeshStandardMaterial({ color: BRIDGES.rail, roughness: 0.8, emissive: BRIDGES.railGlow, emissiveIntensity: 0.8, side }),
    ),
  );
  group.add(meshFromTriangles(deck, new THREE.MeshStandardMaterial({ color: BRIDGES.deck, roughness: 0.95, side })));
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
