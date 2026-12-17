import type * as THREE from 'three';
import { createBuildings } from '../city/buildings';
import { ChannelMask, createChannels } from '../city/channels';
import { createBridges, createParksAndWater, createSeawalls, createSidewalks, seawallFootprints, waterMaterial } from '../city/ground';
import { maskArea, roadMask } from '../city/mask';
import { createRoads } from '../city/roads';
import { OUTSIDE, Terrain } from '../city/terrain';
import { SIDEWALK_REACH, Surface } from '../city/surface';
import { createTerrain } from '../city/terrainMesh';
import { CAR, DRIVE } from '../config';
import type { DriveKit } from '../game/session';
import { carBody, cityExtent, Obstacles } from '../drive/obstacles';
import { RoadFinder } from '../drive/roads';
import { createCrossings } from '../props/crossings';
import { StreetLamps } from '../props/lamps';
import { Boats } from '../props/boats';
import { NeonLights } from '../props/neon';
import { createShopSigns } from '../props/shops';
import { TrafficSignals } from '../props/signals';
import { createTrees } from '../props/trees';
import { Planner } from '../route/planner';
import { Route } from '../route/route';
import type { CityData, Road } from '../types';

/** The parts of a built city the game talks to every frame. */
export interface World {
  lamps: StreetLamps;
  signals: TrafficSignals;
  /** The neon district's signs and garlands (empty for a city without them). */
  neon: NeonLights;
  /** Boats in the coves and lanterns on the piers. */
  boats: Boats;
  planner: Planner;
  /** Where the autopilot starts. */
  firstRoute: Route;
  /** What Drive mode needs. */
  drive: DriveKit;
}

/**
 * Builds a city into the scene (docs/design.md §5): ground, water, streets, props and buildings,
 * plus the route planner and what Drive mode needs to know where the car may be. `ground` is the
 * stage's ground plane: its material gets holes where the channels run, and on a city with relief
 * it sinks under the sea floor, below the terrain mesh.
 */
export function buildWorld(city: CityData, scene: THREE.Scene, ground: THREE.Mesh<THREE.BufferGeometry, THREE.Material>): World {
  const area = maskArea(city.roads);
  const mask = new ChannelMask(city.rivers, area);
  // the ground: the terrain mesh on a city with relief (the flat plane then sinks under the sea floor)
  const terrain = Terrain.from(city.terrain);
  mask.cut(ground.material);
  if (!terrain.isFlat) {
    ground.position.y = OUTSIDE;
    scene.add(createTerrain(terrain, city, mask));
  }
  const water = waterMaterial();
  scene.add(createParksAndWater(city, mask, water, terrain));
  scene.add(createChannels(city.rivers, water, terrain));
  // what is on the roads stands on their surface (level across, on its own profile); a sidewalk lies
  // level with its road
  const surface = new Surface(terrain, city.roads, city.foot, city.roadY);
  scene.add(createSidewalks(city, mask, terrain, terrain.isFlat ? null : (x, z) => surface.street(x, z, SIDEWALK_REACH)));
  scene.add(createBridges(city, terrain));
  scene.add(createSeawalls(city.seawalls ?? [], terrain));
  scene.add(createRoads(city.roads, terrain, city.roadY));
  // props keep off carriageways, channels and the water (a lamp beside a road on the shore would
  // otherwise stand in the sea)
  const roads = roadMask(city.roads, area);
  // the end of the map, a little past the outermost streets (else the car could not use their outer lane)
  const extent = cityExtent(city.roads, 40);
  const waterOnly = new Obstacles([], extent, undefined, city.water);
  const blocked = (x: number, z: number) => roads.at(x, z) || mask.holeAt(x, z) || !waterOnly.free(x, z, 0.01);
  const trees = createTrees(city, blocked, terrain);
  scene.add(trees.mesh);
  const lamps = new StreetLamps(city.roads, blocked, surface);
  scene.add(lamps.group);
  const crossings = createCrossings(city.cross, surface);
  scene.add(crossings.group);
  const signals = new TrafficSignals(city.signals, surface);
  scene.add(signals.group);
  scene.add(createShopSigns(city.pois, surface));
  const neon = new NeonLights(city.signs ?? [], city.garlands ?? [], surface);
  scene.add(neon.group);
  const boats = new Boats(city.boats ?? [], city.foot, terrain);
  scene.add(boats.group);
  scene.add(createBuildings(city.blds, terrain));

  const planner = new Planner(city);
  const firstRoute = planner.first() ?? new Route(city.route, city.names, city.routeRoad);

  // Drive mode: the car goes anywhere but through buildings, water, trunks, poles, steep ground, channels (bridges
  // span the channels; any road or bridge spans the water, as a shore road may run a little over
  // the sea's edge) and the end of the map
  const bridges = new RoadFinder([
    ...city.roads.filter((r) => r[7]),
    ...city.foot.filter((f) => f[2]).map(([w, flat]): Road => [w, flat, 0, 1, 0, 0, 0, 1]),
  ]);
  const onBridge = (x: number, z: number) => bridges.onRoad(x, z, 0.5);
  const anyRoad = new RoadFinder(city.roads);
  const onRoad = (x: number, z: number) => anyRoad.onRoad(x, z, 0.5) || onBridge(x, z);
  // off the road, ground too steep (a cutting's side, the volcano's flank) stops the car too
  const steep = (x: number, z: number) => !terrain.isFlat && terrain.slope(x, z) > DRIVE.steep && !onRoad(x, z);
  const obstacles = new Obstacles(
    [...city.blds.map((b) => b[1]), ...seawallFootprints(city.seawalls ?? [])],
    extent,
    (x, z) => (mask.holeAt(x, z) && !onBridge(x, z)) || steep(x, z),
    city.water,
    onRoad,
  );
  obstacles.addPoints(trees.trunks, CAR.trunkRadius);
  obstacles.addPoints(signals.poles, CAR.poleRadius);
  obstacles.addPoints(crossings.posts, CAR.poleRadius);
  lamps.onPlace = (poles) => obstacles.setMoving(poles, CAR.poleRadius);
  const drive: DriveKit = {
    bounds: carBody(obstacles, CAR.length, CAR.width),
    finder: new RoadFinder(city.roads),
    roads: city.roads,
    names: city.streetNames,
    surface,
  };
  return { lamps, signals, neon, boats, planner, firstRoute, drive };
}
