import * as THREE from 'three';
import { BRIDGES, SEAWALL, STREETSCAPE } from '../config';
import type { CityData } from '../types';
import type { ChannelMask } from './channels';
import { flatPolygons, meshFromTriangles, ribbon, toPoints, wallQuads } from './geometry';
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

/** Parks (by kind), beaches and open water: flat polygons just above the ground. */
export function createParksAndWater(city: CityData, mask: ChannelMask, water: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const { parks, beach } = STREETSCAPE;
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
export function createSidewalks(city: CityData, mask: ChannelMask): THREE.Group {
  const { sidewalk, footpath } = STREETSCAPE;
  const top: number[] = [];
  const curb: number[] = [];
  const add = (w: number, pts: THREE.Vector2[]) => {
    ribbon(pts, w, sidewalk.height, top);
    wallQuads(pts, w / 2, 0, sidewalk.height, curb);
    wallQuads(pts, -w / 2, 0, sidewalk.height, curb);
  };
  for (const [w, flat] of city.walks) add(w, toPoints(flat));
  const paths: number[] = [];
  const bridgePaths: number[] = [];
  for (const [w, flat, bridge, isSidewalk] of city.foot) {
    if (isSidewalk && !bridge) add(Math.max(w, sidewalk.minWidth), toPoints(flat));
    else ribbon(toPoints(flat), w, footpath.height, bridge ? bridgePaths : paths);
  }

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
export function createSeawalls(walls: number[][]): THREE.Group {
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

/** Bridges (OSM bridge=yes): a railing with a neon line on top and the deck seen from the bank. */
export function createBridges(city: CityData): THREE.Group {
  const rail: number[] = [];
  const deck: number[] = [];
  const neonRoad: number[] = [];
  const neonFoot: number[] = [];
  const { railHeight: h, deckDepth: d } = BRIDGES;
  const add = (w: number, pts: THREE.Vector2[], neon: number[]) => {
    for (const side of [1, -1]) {
      const o = (side * w) / 2;
      wallQuads(pts, o, 0.07, h, rail);
      wallQuads(pts, o, -d, 0.07, deck);
      wallQuads(pts, o, h, h + 0.08, neon);
    }
    ribbon(pts, w, -d, deck);
  };
  for (const [w, flat, , , , , , bridge] of city.roads) if (bridge) add(w, toPoints(flat), neonRoad);
  for (const [w, flat, bridge] of city.foot) if (bridge) add(w, toPoints(flat), neonFoot);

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
