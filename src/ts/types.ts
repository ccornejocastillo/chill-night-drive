// Shapes of data/<city>/city.json (docs/design.md §4.3). Positional entries are named tuples,
// so reading the wrong index is a type error. Keep this file and the table in the doc in sync.

/** Flat coordinate list in local meters: [x0, z0, x1, z1, …]. x points east, z points south. */
export type Flat = number[];
export type Flag = 0 | 1;

export type Road = [
  width: number,
  flat: Flat,
  nameIdx: number,
  lanes: number,
  oneway: Flag,
  main: Flag,
  maxspeed: number,
  deck: Deck,
  /** A raised median between the two directions, meters (optional; 0 or absent: none). */
  median?: number,
];

/**
 * What a road stands on (docs/design.md §4.6): 0 the ground, 1 a bridge (over water: a straight grade
 * between its ends, or its own profile in `roadY`, an arch), 2 an elevated deck on pillars (over
 * the streets, joined to them only at its ends). 0 and 1 keep their old meaning.
 */
export type Deck = 0 | 1 | 2;
export const ELEVATED = 2;

/** A road's median, meters (0 when it has none). */
export function roadMedian(road: Road): number {
  return road[8] ?? 0;
}

/**
 * A tower of a cable-stayed bridge: where it stands, the bridge's direction there (radians), the
 * height of its top, and the bridge (index into `roads`) its cables hold.
 */
export type Tower = [x: number, z: number, angle: number, top: number, road: number];

export type Foot = [width: number, flat: Flat, bridge: Flag, isSidewalk: Flag];
export type Walk = [width: number, flat: Flat];

/** 0 house, 1 apartments, 2 office/commercial, 3 civic, 4 shophouse (generated: shops lit at street level, dim above). */
export type BuildingKind = 0 | 1 | 2 | 3 | 4;
export type Building = [height: number, flat: Flat, kind: BuildingKind];

export type Park = [kind: number, flat: Flat];
export type River = [width: number, flat: Flat, depth: number];

/** 0 jacaranda, 1 fan palm, 2 London plane, 3 conifer, 4 generic, 5 Japanese black pine, 6 coconut palm, 7 cherry, 8 bamboo, 9 zelkova (5–9: generated cities). */
export type TreeKind = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export type Signal = [x: number, z: number, angle: number, width: number, oneway: Flag];
/** Crossing type: 0 signalized, 1 zebra, 2 marked without signals. */
export type Crossing = [x: number, z: number, angle: number, width: number, type: 0 | 1 | 2, oneway: Flag];
/** Color: 0 food, 1 cafe, 2 pub/bar, 3 pharmacy, 4 bank/ATM, 5 shop. */
export type Poi = [x: number, z: number, angle: number, color: number];

/**
 * A lit sign with a word on it (the neon district, Phase C.5). `angle` is the direction of the
 * panel's width, as for `Poi`; the word reads from the side its front faces. Kind 0: a blade sticking
 * out of a facade over the sidewalk, the word written top to bottom, readable from both sides along
 * the street; kind 1: a panel on a roof edge facing the street. `y` is the panel's center height.
 * `color` indexes the shop-sign palette; `flicker` makes it fail now and then.
 */
export type NeonSign = [x: number, z: number, angle: number, y: number, width: number, height: number, word: string, color: number, kind: 0 | 1, flicker: Flag];
/** A string of light bulbs hung across a street, between two facades, sagging in the middle. */
export type Garland = [x0: number, z0: number, x1: number, z1: number, y: number];
/** A named place for the big map and fast travel: districts, coves, beaches, landmarks. */
export type Place = [name: string, x: number, z: number, kind: 'district' | 'cove' | 'beach' | 'landmark'];
/**
 * Where the game starts (generated cities): a point on a road's centerline (`road` indexes `roads`)
 * and the heading the car faces along it (radians, atan2(dz, dx)).
 */
export type Start = [x: number, z: number, heading: number, road: number];
/** What a statue shows. */
export type StatueKind = 'dinosaur';
/** A statue in the middle of a roundabout: its center, the way it faces (radians) and what it shows. */
export type Statue = [x: number, z: number, angle: number, kind: StatueKind];

/** The "Welcome to Lowlight" sign by the road ahead of the start: its foot and the way its face looks (radians). */
export type Welcome = [x: number, z: number, angle: number];
/** A boat on the water: center, heading of the bow (radians, as a road's direction) and length in meters. */
export type Boat = [x: number, z: number, angle: number, length: number];

/**
 * Ground heights (docs/design.md §4.6): a grid of `cell` meters from (`x0`, `z0`), `rows` along z, in
 * decimeters, each row delta-encoded (its first value absolute, then differences). Read with `Terrain`.
 */
export type TerrainData = [x0: number, z0: number, cell: number, cols: number, rows: number, dh: number[]];

/** The railway: its line and its height at each of its points. */
export type Rail = [name: string, flat: Flat, ys: number[]];
/** Where the railway crosses a street at grade: the line's direction there (radians) and the street (index into `roads`). */
export type RailCross = [x: number, z: number, angle: number, road: number];
/** A dirt track from a road's edge to a place off the streets; `clearing` is the radius of the round one at its end (0: none). */
export type Track = [name: string, width: number, flat: Flat, clearing: number];

export interface CityData {
  roads: Road[];
  streetNames: string[];
  foot: Foot[];
  walks: Walk[];
  blds: Building[];
  parks: Park[];
  water: Flat[];
  beach: Flat[];
  rivers: River[];
  trees: Flat;
  treeKind: TreeKind[];
  signals: Signal[];
  cross: Crossing[];
  pois: Poi[];
  lamps: Flat;
  /** Generated cities only (optional, Santiago has none). */
  signs?: NeonSign[];
  garlands?: Garland[];
  boats?: Boat[];
  tracks?: Track[];
  rails?: Rail[];
  railCross?: RailCross[];
  places?: Place[];
  /** Where the game starts (generated cities); without it the car starts at the first road's start. */
  start?: Start;
  /** The welcome sign ahead of the start (with `start`). */
  welcome?: Welcome;
  /** Statues on the roundabouts' islands (generated cities). */
  statues?: Statue[];
  /** The towers of cable-stayed bridges (generated cities). */
  towers?: Tower[];
  /** The districts by name and outline (generated cities), so the minimap can say where the car is. */
  districts?: [name: string, flat: Flat][];
  /** The outline of each piece of land (the island, its islets), for maps. */
  land?: Flat[];
  /** Low walls between the seafront's sidewalk and the sea (polylines). */
  seawalls?: Flat[];
  /** The ground's heights (generated cities with relief). Without it the city is flat. */
  terrain?: TerrainData;
  /** The water level of each `water` entry, meters (0 for the sea; a lake on the volcano is higher). */
  waterLevel?: number[];
  /**
   * With `terrain`: each road's height at each of its points (a straight grade between them, level
   * across the road), or 0 for a bridge (a straight grade between the ground at its ends).
   */
  roadY?: (number[] | 0)[];
}
