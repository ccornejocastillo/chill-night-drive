import type * as THREE from 'three';
import { createBuildings } from '../city/buildings';
import { centerOf, house, houseSeed, isHouse } from '../city/house';
import { createHouses } from '../city/houses';
import { ChannelMask, createChannels } from '../city/channels';
import { createBridges, createParksAndWater, createSidewalks, waterMaterial } from '../city/ground';
import { maskArea, roadMask } from '../city/mask';
import { createRivers, reeds } from '../city/river';
import { createRoads } from '../city/roads';
import { createStructures } from '../city/structures';
import { OUTSIDE, Terrain } from '../city/terrain';
import { type Ground, SIDEWALK_REACH, Surface } from '../city/surface';
import { createShoreStones, gridNear, shoreAt } from '../city/shore';
import { createTerrain } from '../city/terrainMesh';
import { CAR, COUNTRY, DRIVE, GARAGE, PIERS, RAILWAY, RIVER_BRIDGES, SEAFRONT, SHORE, STRUCTURES, TRACKS, type VehicleName, WET } from '../config';
import type { DriveKit } from '../game/session';
import { carBody, cityExtent, DECKS, Obstacles } from '../drive/obstacles';
import { RoadFinder } from '../drive/roads';
import { createCountry, type Fields } from '../props/country';
import { countrySites, openCountry } from '../props/countrySites';
import { createGarage } from '../props/garage';
import { type GarageSite, garageHouse, garageSite, garageStart, garageWalls, hitsCovered, inView, onLot } from '../props/garageSite';
import { createCrossings } from '../props/crossings';
import { Headlights } from '../props/headlights';
import { lampSpots, StreetLamps } from '../props/lamps';
import { Boats } from '../props/boats';
import { NeonLights } from '../props/neon';
import { Rooftops } from '../props/rooftops';
import { createPier } from '../props/pier';
import { seeded } from '../props/random';
import { LevelCrossings } from '../props/levelCrossings';
import { createRailway } from '../props/railway';
import { createRiverBridges, overRiver } from '../props/riverBridges';
import { createSeafront } from '../props/seafront';
import { along, near, railFootprints } from '../props/seafrontSite';
import { Trains } from '../props/trains';
import { createTracks } from '../props/tracks';
import { driveway, inClearingView, type Lane } from '../props/trackSites';
import { gatePosts, moored, onPier, pierDecks, pierSite, pierSpec, pierWalls, platform } from '../props/pierSite';
import { createShopSigns, createWindowStreaks } from '../props/shops';
import { TrafficSignals } from '../props/signals';
import { createTrees } from '../props/trees';
import { createStatue } from '../props/statue';
import { createWelcome } from '../props/welcome';
import { eye } from '../scene/eye';
import { laneOffset } from '../drive/lanes';
import { Traffic } from '../traffic/traffic';
import { type Boat, type CityData, ELEVATED, type Road } from '../types';

/**
 * Reports a step of the build (`label`, with `done` of the way, 0…1) and resolves once the browser
 * has had a chance to draw it: building the city holds the page, so it gives way between steps.
 */
export type Progress = (label: string, done: number) => Promise<void>;

/** The parts of a built city the game talks to every frame. */
export interface World {
  lamps: StreetLamps;
  signals: TrafficSignals;
  /** The level crossings' barriers and lights. */
  gates: LevelCrossings;
  /** The Coast Line's trains. */
  trains: Trains;
  /** The other cars. */
  traffic: Traffic;
  /** The neon district's signs and garlands (empty for a city without them). */
  neon: NeonLights;
  /** The equipment, beacons and brand signs on the roofs. */
  rooftops: Rooftops;
  /** Boats in the coves and lanterns on the piers. */
  boats: Boats;
  /** The grass of the open country around the player. */
  fields: Fields;
  /** The light of the car's headlights on the street. */
  headlights: Headlights;
  /** Where the car starts: in the garage or, in a city without one, at the city's start, in the right-hand lane. */
  start: { x: number; z: number; heading: number };
  /** The garage's roof: where it is, the way it faces, its sizes and the height of its eaves. */
  garage: (GarageSite & { width: number; depth: number; top: number }) | null;
  /** Tells it which vehicle the player is in: the other one waits in the garage, under a cover. */
  ride: (vehicle: VehicleName) => void;
  /** What driving needs. */
  drive: DriveKit;
}

/**
 * Where the car starts: the city's start, or (a city without one) the first road's first point,
 * facing along it. The start is on the road's centerline, so the car moves to the lane of its way.
 */
export function startOf(city: Pick<CityData, 'start' | 'roads'>): World['start'] {
  let [x, z, heading, road] = city.start ?? [0, 0, 0, 0];
  if (!city.start) {
    const f = city.roads[0]?.[1] ?? [];
    if (f.length >= 4) {
      [x, z] = [f[0], f[1]];
      heading = Math.atan2(f[3] - f[1], f[2] - f[0]);
    }
  }
  const o = laneOffset(city.roads[road]);
  return { x: x - Math.sin(heading) * o, z: z + Math.cos(heading) * o, heading };
}

/**
 * Builds a city into the scene (docs/design.md §5): ground, water, streets, props and buildings,
 * plus what driving needs to know where the car may be. `ground` is the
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
  // the player's garage, and the house it belongs to
  const garage = garageSite(city);
  if (garage) city = { ...city, blds: [...city.blds, garageHouse(garage)] };
  const area = maskArea(city.roads);
  const mask = new ChannelMask(city.rivers, area);
  const open = openCountry(city);
  // the ground: the terrain mesh on a city with relief (the flat plane then sinks under the sea floor)
  const terrain = Terrain.from(city.terrain);
  mask.cut(ground.material);
  if (!terrain.isFlat) {
    ground.position.y = OUTSIDE;
    scene.add(createTerrain(terrain, city, mask, open));
  }
  await progress('Filling the water', 0.3);
  scene.add(createParksAndWater(city, mask, waterMaterial(true), terrain));
  // an island's river has banks of its own (below); a flat city's channels have walls
  if (terrain.isFlat) scene.add(createChannels(city.rivers, waterMaterial(false), terrain));
  await progress('Laying the streets', 0.4);
  // what is on the roads stands on their surface (level across, on its own profile); a sidewalk lies
  // level with its road
  // the wooden piers are drawn on their own (props/pier.ts), not as footbridges
  const specs = city.foot.map((f) => (terrain.isFlat ? null : pierSpec(f, city.places)));
  const wooden = city.foot.flatMap((f, i) => (specs[i] ? [{ f, spec: specs[i] }] : []));
  city = { ...city, foot: city.foot.filter((_, i) => !specs[i]) };
  const surface = new Surface(terrain, city.roads, city.foot, city.roadY);
  const piers = wooden.map(({ f, spec }) => pierSite(f, spec, (x, z) => surface.height(x, z), (x, z) => terrain.height(x, z)));
  for (const p of piers) for (const { flat, width, ys } of pierDecks(p)) surface.lay(flat, width, ys);
  // the railway is one more surface to drive on
  const rails = city.rails ?? [];
  for (const [, flat, ys] of rails) surface.lay(flat, RAILWAY.width, ys);
  const railway = new RoadFinder(rails.map(([, flat]): Road => [RAILWAY.width, flat, 0, 1, 0, 0, 0, 0]));
  const street = (x: number, z: number) => surface.street(x, z, SIDEWALK_REACH);
  scene.add(createSidewalks(city, mask, terrain, terrain.isFlat ? null : street));
  const small = overRiver(terrain.isFlat ? [] : city.rivers);
  scene.add(createBridges(city, terrain, small));
  const inTown = (x: number, z: number) => open(x, z) === 0;
  // nothing grows on the sand
  const strand = gridNear(terrain, city.seawalls ?? [], SHORE.seafront);
  const bySeawall = (x: number, z: number) => strand.has(Math.round((z - terrain.z0) / terrain.cell) * terrain.cols + Math.round((x - terrain.x0) / terrain.cell));
  const sandy = (x: number, z: number) => (terrain.isFlat ? 0 : bySeawall(x, z) ? 1 : shoreAt(x, z, terrain.height(x, z)));
  const grows = (x: number, z: number) => open(x, z) * (1 - sandy(x, z)) ** 2;
  const riverBridges = createRiverBridges(terrain.isFlat ? { ...city, rivers: [] } : city, terrain, inTown);
  scene.add(riverBridges.group);
  // the pillars under the decks, and the towers and cables of the cable-stayed bridges
  const structures = createStructures(city, terrain);
  scene.add(structures.group);
  scene.add(createRoads(city.roads, terrain, city.roadY, surface));
  await progress('Planting the trees', 0.55);
  // props keep off carriageways, channels and the water (a lamp beside a road on the shore would
  // otherwise stand in the sea)
  const roads = roadMask(city.roads, area);
  // the end of the map, a little past the outermost streets (else the car could not use their outer lane)
  const extent = cityExtent(city.roads, 40);
  const waterOnly = new Obstacles([], extent, undefined, city.water);
  // the garage's lot and the piers are kept free of everything, and the land in front of its door of trees
  const lot = (x: number, z: number) => garage !== null && onLot(garage, x, z, 0.8);
  const anyRoad = new RoadFinder(city.roads);
  const rivers = terrain.isFlat ? [] : city.rivers;
  const bridged = (x: number, z: number) => anyRoad.onRoad(x, z, 0.8) || railway.onRoad(x, z, 0.8);
  scene.add(createRivers(rivers, waterMaterial(false), terrain, bridged));
  const shore = city.seawalls ?? [];
  const toRoad = (x: number, z: number) => anyRoad.distance(x, z, 30);
  const front = createSeafront(shore, street, (x, z) => terrain.height(x, z), toRoad);
  scene.add(front.group);
  // the dirt tracks: the city's, and one to the door of each house in the country
  const built = new Obstacles(city.blds.map((b) => b[1]), extent);
  const atGrade = (road: number) => !city.roads[road][7];
  const lanes: Lane[] = (city.tracks ?? []).map(([, width, flat]) => ({ width, flat }));
  for (const b of city.blds) {
    const [x, z] = centerOf(b[1]);
    // (the garage's own house has its path)
    if (terrain.isFlat || !isHouse(b) || open(x, z) <= 0 || (garage && Math.hypot(garage.x - x, garage.z - z) < 30)) continue;
    const { door } = house(b, true, (px, pz) => terrain.height(px, pz), (px, pz) => anyRoad.distance(px, pz, 60), seeded(houseSeed(b)));
    const lane = driveway(door, (px, pz) => anyRoad.edge(px, pz, TRACKS.drive.far + 10, atGrade), (px, pz) => terrain.height(px, pz), (px, pz) => built.free(px, pz, 1) && waterOnly.free(px, pz, 1) && !railway.onRoad(px, pz, 2));
    if (lane) lanes.push(lane);
  }
  const worn = new RoadFinder(lanes.map(({ width, flat }): Road => [width, flat, 0, 1, 0, 0, 0, 0]));
  const rests = (city.tracks ?? []).filter((t) => t[3]).map(([, , f, r]) => ({ x: f[f.length - 2], z: f[f.length - 1], r }));
  const onTrack = (x: number, z: number) => worn.onRoad(x, z, 0.7) || rests.some((c) => Math.hypot(c.x - x, c.z - z) < c.r);
  const blocked = (x: number, z: number) => lot(x, z) || onTrack(x, z) || railway.onRoad(x, z, 0.9) || piers.some((p) => onPier(p, x, z, 0.6)) || roads.at(x, z) || mask.holeAt(x, z) || !waterOnly.free(x, z, 0.01);
  // the countryside: its groves are planted with the city's own trees
  const taken = (x: number, z: number) => blocked(x, z) || !built.free(x, z, 1.5);
  // the views from the garage's door and from the clearings are kept clear of trees
  const inSight = (x: number, z: number) => (garage !== null && inView(garage, x, z)) || (city.tracks ?? []).some((t) => inClearingView(t, x, z));
  const sites = countrySites(city, (x, z) => taken(x, z) || sandy(x, z) > 0.3 || railway.onRoad(x, z, 3.4) || terrain.slope(x, z) > COUNTRY.field.steep || inSight(x, z));
  const seen = city.treeKind.map((_, i) => !inSight(city.trees[i * 2], city.trees[i * 2 + 1]));
  const planted = { trees: city.trees.filter((_, i) => seen[i >> 1]), treeKind: city.treeKind.filter((_, i) => seen[i]) };
  // the seafront's palms, clear of its lamps, the traffic lights and the welcome sign
  const { every, inward, kind, ...keep } = SEAFRONT.palms;
  const inTheWay = [
    ...lampSpots(city.roads).map((p) => [...p, keep.lamp]),
    ...city.signals.map((s) => [s[0], s[1], keep.signal]),
    ...(city.welcome ? [[city.welcome[0], city.welcome[1], keep.welcome]] : []),
  ].filter(([x, z]) => shore.some((f) => near(f, x, z, 60)));
  const palms = shore.flatMap((f) => along(f, every, 4, inward, toRoad, (x, z) => inTheWay.every(([px, pz, r]) => Math.hypot(px - x, pz - z) > r)));
  const trees = createTrees({ ...city, trees: [...planted.trees, ...sites.trees, ...palms], treeKind: [...planted.treeKind, ...(sites.treeKind as CityData['treeKind']), ...Array.from({ length: palms.length / 2 }, () => kind)] }, blocked, terrain);
  scene.add(trees.mesh);
  const country = createCountry(sites, city.roads, surface, terrain, grows, taken, reeds(rivers, terrain, bridged));
  scene.add(country.group);
  const beaches = new Obstacles(city.beach, extent);
  const tracks = createTracks(lanes, city.tracks ?? [], surface, open, (x, z) => !beaches.free(x, z, 0.01) || sandy(x, z) > 0.5);
  scene.add(tracks.group);
  // (none on the beaches, nor where something stands or drives)
  const kept = (x: number, z: number) => !beaches.free(x, z, 3) || !built.free(x, z, 1.5) || anyRoad.onRoad(x, z, 2) || worn.onRoad(x, z, 1.5) || railway.onRoad(x, z, 1.5) || mask.holeAt(x, z);
  if (!terrain.isFlat) scene.add(createShoreStones(city.land ?? [], terrain, kept));
  const line = createRailway(city, surface, (x, z) => terrain.height(x, z), (x, z) => anyRoad.onRoad(x, z, 1.6) || worn.onRoad(x, z, 1.2) || mask.holeAt(x, z), (x, z) => mask.holeAt(x, z));
  scene.add(line.group);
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
    const deck = surface.deckNear(x, z, y - eye.value);
    return deck !== null && y - eye.value >= deck - DECKS.on ? 1 : 0;
  };
  scene.add(lamps.group);
  const crossings = createCrossings(city.cross, surface);
  scene.add(crossings.group);
  const signals = new TrafficSignals(city.signals, surface);
  scene.add(signals.group);
  // the signs and windows of the shops shine on the sidewalks, which lie level with their road, over the ground
  const sidewalk: Ground = { height: (x, z) => surface.street(x, z, SIDEWALK_REACH), normal: (x, z) => surface.normal(x, z) };
  scene.add(createShopSigns(city.pois, sidewalk));
  const neon = new NeonLights(city.signs ?? [], city.garlands ?? [], surface, sidewalk);
  scene.add(neon.group);
  const afloat = (city.boats ?? []).flatMap((boat) => {
    const at = piers.reduce<Boat | null>((b, p) => b && moored(p, b), boat);
    return at ? [at] : [];
  });
  const boats = new Boats(afloat, city.foot, terrain);
  scene.add(boats.group);
  const headlights = new Headlights(surface);
  scene.add(headlights.mesh);
  const welcome = city.welcome ? createWelcome(city.welcome, surface) : null;
  if (welcome) scene.add(welcome.group);
  piers.forEach((site, i) => {
    const pier = createPier(site, (x, z) => terrain.height(x, z), 71 + i);
    scene.add(pier.mesh);
    boats.light(pier.lanterns, PIERS.lanterns.glow, PIERS.lanterns.size);
    boats.light(pier.beacon, 0xff2a3c, 0.9);
    headlights.smooth(site.x, site.z, site.fx, site.fz, platform(site).half, 0.3, platform(site).to);
  });
  if (riverBridges.lanterns.length) boats.light(riverBridges.lanterns, RIVER_BRIDGES.lantern.glow, RIVER_BRIDGES.lantern.size, false);
  if (front.lanterns.length) boats.light(front.lanterns, SEAFRONT.lantern.glow, SEAFRONT.lantern.size, false);
  if (tracks.lanterns.length) boats.light(tracks.lanterns, PIERS.lanterns.glow, PIERS.lanterns.size, false);
  const statues = (city.statues ?? []).map((s) => createStatue(s, surface));
  for (const s of statues) scene.add(s.group);
  await progress('Raising the buildings', 0.75);
  const workshop = garage ? createGarage(garage, terrain) : null;
  if (workshop) scene.add(workshop.group);
  if (garage) headlights.smooth(garage.x, garage.z, garage.fx, garage.fz, GARAGE.width / 2, -GARAGE.depth / 2, GARAGE.depth / 2 + garage.apron);
  const signs = city.signs ?? [];
  scene.add(createHouses(city.blds.filter(isHouse), (b) => open(...centerOf(b[1])) > 0, terrain, (x, z) => anyRoad.distance(x, z, 60)));
  const buildings = createBuildings(city.blds.filter((b) => !isHouse(b)), terrain, signs, (x, z, reach) => anyRoad.onRoad(x, z, reach));
  scene.add(buildings.group);
  scene.add(createWindowStreaks(buildings.windows, WET.windows, sidewalk));
  const { lobby, floors } = WET.lobbies;
  scene.add(createWindowStreaks(buildings.bays.map((b) => ({ ...b, light: b.lobby })), lobby, sidewalk));
  scene.add(createWindowStreaks(buildings.bays.map((b) => ({ ...b, light: b.floors })), floors, sidewalk));
  const rooftops = new Rooftops(
    buildings.roofs,
    signs.filter((s) => s[8] === 1).map((s) => [s[0], s[1]]),
  );
  scene.add(rooftops.group);

  // the car goes anywhere but through buildings, water, trunks, poles, steep ground, channels (bridges
  // span the channels; any road or bridge spans the water, as a shore road may run a little over
  // the sea's edge) and the end of the map
  const bridges = new RoadFinder([
    ...city.roads.filter((r) => r[7]),
    ...city.foot.filter((f) => f[2]).map(([w, flat]): Road => [w, flat, 0, 1, 0, 0, 0, 1]),
  ]);
  const onDeck = (x: number, z: number, margin: number) => bridges.onRoad(x, z, margin) || piers.some((p) => onPier(p, x, z, margin));
  const onBridge = (x: number, z: number) => onDeck(x, z, 0.5);
  const onRoad = (x: number, z: number) => anyRoad.onRoad(x, z, 0.5) || railway.onRoad(x, z, 0.2) || onBridge(x, z);
  // off the road, ground too steep (a cutting's side, the volcano's flank) stops the car too; a dirt track across a
  // slope does not
  const steep = (x: number, z: number) => !terrain.isFlat && terrain.slope(x, z) > DRIVE.steep && !onRoad(x, z) && !worn.onRoad(x, z, 1);
  const obstacles = new Obstacles(
    [...city.blds.map((b) => b[1]), ...railFootprints(shore), ...line.walls, ...(garage ? garageWalls(garage) : []), ...piers.flatMap(pierWalls)],
    extent,
    (x, z) => (mask.holeAt(x, z) && !onBridge(x, z) && !railway.onRoad(x, z, 0.2)) || steep(x, z),
    city.water,
    // the whole car must be over a road or bridge to be over the water (a car on a bridge keeps
    // between its railings): measured to the road's very edge
    (x, z) => anyRoad.onRoad(x, z, 0.1) || onDeck(x, z, 0.1),
  );
  obstacles.addPoints(trees.trunks, CAR.trunkRadius);
  obstacles.addPoints(signals.poles, CAR.poleRadius);
  obstacles.addPoints(country.posts, CAR.poleRadius);
  obstacles.addPoints(crossings.posts, CAR.poleRadius);
  obstacles.addPoints(structures.posts, STRUCTURES.pillar.size * 0.75);
  obstacles.addPoints(structures.legs, STRUCTURES.tower.leg * 0.75);
  obstacles.addPoints(tracks.posts, 0.2);
  obstacles.addPoints(line.posts, CAR.poleRadius);
  obstacles.addPoints(riverBridges.posts, RIVER_BRIDGES.pillar.size / 2);
  for (const p of piers) obstacles.addPoints(gatePosts(p), PIERS.gate.post);
  if (welcome) obstacles.addPoints(welcome.posts, CAR.poleRadius);
  for (const { plinth } of statues) obstacles.addPoints([plinth.x, plinth.z], plinth.radius);
  // the other cars, which the car does not go through either
  const gates = new LevelCrossings(city, surface, (x, z) => terrain.height(x, z));
  scene.add(gates.group);
  const trains = new Trains(rails[0], (x, z) => anyRoad.onRoad(x, z, 0));
  scene.add(trains.group);
  const traffic = new Traffic(city.roads, signals, surface, gates.gates);
  scene.add(traffic.group);
  // nor through the vehicle that waits in the garage, the one the player is not in
  let waiting: VehicleName = 'car';
  const ride = (vehicle: VehicleName) => {
    waiting = vehicle === 'car' ? 'motorcycle' : 'car';
    workshop?.cover(waiting);
  };
  ride('motorcycle');
  obstacles.cars = (x, z, r) => traffic.sim.touches(x, z, r) || gates.touches(x, z, r) || trains.touches(x, z, r) || (garage !== null && hitsCovered(garage, waiting, x, z, r));
  lamps.onPlace = (poles) => obstacles.setMoving(poles, CAR.poleRadius);
  // the elevated decks: a car up on one keeps to it, one under it passes only where it is high enough
  obstacles.overhead = (x, z, y) => {
    const deck = surface.deckNear(x, z, y);
    return deck === null ? null : { deck, below: surface.height(x, z) };
  };
  const level = { y: NaN };
  const drive: DriveKit = {
    bounds: (body) => carBody(obstacles, body.length, body.width, level),
    level,
    finder: new RoadFinder(city.roads),
    roads: city.roads,
    names: city.streetNames,
    surface,
  };
  return { lamps, signals, gates, trains, traffic, neon, rooftops, boats, fields: country.fields, headlights, start: garage ? garageStart(garage) : startOf(city), drive, ride, garage: garage && { ...garage, width: GARAGE.width + 0.8, depth: GARAGE.depth + 1, top: terrain.height(garage.x, garage.z) + GARAGE.height } };
}
