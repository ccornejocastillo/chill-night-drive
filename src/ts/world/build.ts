import type * as THREE from 'three';
import { createBuildings } from '../city/buildings';
import { ChannelMask, createChannels } from '../city/channels';
import { createBridges, createParksAndWater, createSeawalls, createSidewalks, seawallFootprints, waterMaterial } from '../city/ground';
import { maskArea, roadMask } from '../city/mask';
import { createRoads } from '../city/roads';
import { createStructures } from '../city/structures';
import { OUTSIDE, Terrain } from '../city/terrain';
import { SIDEWALK_REACH, Surface } from '../city/surface';
import { createTerrain } from '../city/terrainMesh';
import { CAMERA, CAR, DRIVE, STRUCTURES } from '../config';
import type { DriveKit } from '../game/session';
import { carBody, cityExtent, DECKS, Obstacles } from '../drive/obstacles';
import { RoadFinder } from '../drive/roads';
import { createCrossings } from '../props/crossings';
import { StreetLamps } from '../props/lamps';
import { Boats } from '../props/boats';
import { NeonLights } from '../props/neon';
import { createShopSigns } from '../props/shops';
import { TrafficSignals } from '../props/signals';
import { createTrees } from '../props/trees';
import { createWelcome } from '../props/welcome';
import { Planner } from '../route/planner';
import { laneOffset } from '../route/driver';
import { Route } from '../route/route';
import { type CityData, ELEVATED, type Road } from '../types';

/**
 * Reports a step of the build (`label`, with `done` of the way, 0…1) and resolves once the browser
 * has had a chance to draw it: building the city holds the page, so it gives way between steps.
 */
export type Progress = (label: string, done: number) => Promise<void>;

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
  /** Where Drive mode starts: the city's start, in the right-hand lane (null: where `firstRoute` starts). */
  start: { x: number; z: number; heading: number } | null;
  /** What Drive mode needs. */
  drive: DriveKit;
}

/**
 * Builds a city into the scene (docs/design.md §5): ground, water, streets, props and buildings,
 * plus the route planner and what Drive mode needs to know where the car may be. `ground` is the
 * stage's ground plane: its material gets holes where the channels run, and on a city with relief
 * it sinks under the sea floor, below the terrain mesh. `progress` hears of each step, for the
 * loading screen.
 */
export async function buildWorld(
  city: CityData,
  scene: THREE.Scene,
  ground: THREE.Mesh<THREE.BufferGeometry, THREE.Material>,
  progress: Progress = () => Promise.resolve(),
): Promise<World> {
  await progress('Shaping the land', 0.15);
  const area = maskArea(city.roads);
  const mask = new ChannelMask(city.rivers, area);
  // the ground: the terrain mesh on a city with relief (the flat plane then sinks under the sea floor)
  const terrain = Terrain.from(city.terrain);
  mask.cut(ground.material);
  if (!terrain.isFlat) {
    ground.position.y = OUTSIDE;
    scene.add(createTerrain(terrain, city, mask));
  }
  await progress('Filling the water', 0.3);
  const water = waterMaterial();
  scene.add(createParksAndWater(city, mask, water, terrain));
  scene.add(createChannels(city.rivers, water, terrain));
  await progress('Laying the streets', 0.4);
  // what is on the roads stands on their surface (level across, on its own profile); a sidewalk lies
  // level with its road
  const surface = new Surface(terrain, city.roads, city.foot, city.roadY);
  scene.add(createSidewalks(city, mask, terrain, terrain.isFlat ? null : (x, z) => surface.street(x, z, SIDEWALK_REACH)));
  scene.add(createBridges(city, terrain));
  // the pillars under the decks, and the towers and cables of the cable-stayed bridges
  const structures = createStructures(city, terrain);
  scene.add(structures.group);
  scene.add(createSeawalls(city.seawalls ?? [], terrain));
  scene.add(createRoads(city.roads, terrain, city.roadY, surface));
  await progress('Planting the trees', 0.55);
  // props keep off carriageways, channels and the water (a lamp beside a road on the shore would
  // otherwise stand in the sea)
  const roads = roadMask(city.roads, area);
  // the end of the map, a little past the outermost streets (else the car could not use their outer lane)
  const extent = cityExtent(city.roads, 40);
  const waterOnly = new Obstacles([], extent, undefined, city.water);
  const blocked = (x: number, z: number) => roads.at(x, z) || mask.holeAt(x, z) || !waterOnly.free(x, z, 0.01);
  const trees = createTrees(city, blocked, terrain);
  scene.add(trees.mesh);
  await progress('Lighting the streets', 0.65);
  // lamps on an elevated deck stand on it; the street under a deck has none where the deck is overhead
  // where a ramp leaves an elevated road the two share a surface: neither puts a lamp in the other's lanes
  const elevated = city.roads.flatMap(([w, f, , , , , , deck], i) => (deck === ELEVATED ? [{ i, f, half: w / 2 }] : []));
  const onOtherDeck = (x: number, z: number, road: number) =>
    elevated.some(({ i, f, half }) => {
      if (i === road) return false;
      for (let k = 0; k + 3 < f.length; k += 2) {
        const dx = f[k + 2] - f[k];
        const dz = f[k + 3] - f[k + 1];
        const t = Math.max(0, Math.min(1, ((x - f[k]) * dx + (z - f[k + 1]) * dz) / (dx * dx + dz * dz || 1)));
        if (Math.hypot(f[k] + dx * t - x, f[k + 1] + dz * t - z) < half + 0.3) return true;
      }
      return false;
    });
  const lamps = new StreetLamps(city.roads, blocked, surface, surface.decks, (x, z) => surface.overhead(x, z, 3) !== null, onOtherDeck);
  // a lamp's reflection lies on the viewer's own road only when both are on the same layer
  lamps.streaks.viewLayer = (x, y, z) => {
    const deck = surface.deckNear(x, z, y - CAMERA.eyeHeight);
    return deck !== null && y - CAMERA.eyeHeight >= deck - DECKS.on ? 1 : 0;
  };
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
  const welcome = city.welcome ? createWelcome(city.welcome, surface) : null;
  if (welcome) scene.add(welcome.group);
  await progress('Raising the buildings', 0.75);
  scene.add(createBuildings(city.blds, terrain));

  await progress('Planning the routes', 0.85);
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
    // the whole car must be over a road or bridge to be over the water (a car on a bridge keeps
    // between its railings): measured to the road's very edge
    (x, z) => anyRoad.onRoad(x, z, 0.1) || bridges.onRoad(x, z, 0.1),
  );
  obstacles.addPoints(trees.trunks, CAR.trunkRadius);
  obstacles.addPoints(signals.poles, CAR.poleRadius);
  obstacles.addPoints(crossings.posts, CAR.poleRadius);
  obstacles.addPoints(structures.posts, STRUCTURES.pillar.size * 0.75);
  obstacles.addPoints(structures.legs, STRUCTURES.tower.leg * 0.75);
  if (welcome) obstacles.addPoints(welcome.posts, CAR.poleRadius);
  lamps.onPlace = (poles) => obstacles.setMoving(poles, CAR.poleRadius);
  // the elevated decks: a car up on one keeps to it, one under it passes only where it is high enough
  obstacles.overhead = (x, z, y) => {
    const deck = surface.deckNear(x, z, y);
    return deck === null ? null : { deck, below: surface.height(x, z) };
  };
  const level = { y: NaN };
  const drive: DriveKit = {
    bounds: carBody(obstacles, CAR.length, CAR.width, level),
    level,
    finder: new RoadFinder(city.roads),
    roads: city.roads,
    names: city.streetNames,
    surface,
  };
  // the start is on the road's centerline: the car stands in the lane of its way
  let start: World['start'] = null;
  if (city.start) {
    const [x, z, heading, road] = city.start;
    const o = laneOffset(city.roads[road]);
    start = { x: x - Math.sin(heading) * o, z: z + Math.cos(heading) * o, heading };
  }
  return { lamps, signals, neon, boats, planner, firstRoute, start, drive };
}
