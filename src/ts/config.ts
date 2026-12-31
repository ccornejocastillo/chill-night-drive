// Visual parameters in one place (docs/design.md §5.1). Tweak the look here, not in the systems.

export const RENDER = {
  /** Max device pixel ratio; higher costs a lot of GPU for little gain. */
  maxPixelRatio: 2,
  /** Narrower windows than this aspect ratio get a 16:9 letterbox. */
  minAspect: 1.3,
};

/**
 * The view's frame, in the pixels of the drawing the car's cabin was traced from (docs/design.md §5.5): the
 * camera shows it scaled to cover the window, from the bottom up, so the vehicle is always in sight.
 */
export const FRAME = { width: 1376, height: 768 };

export const CAMERA = {
  fov: 70,
  near: 0.3,
  // far enough for the volcano on the skyline (docs/design.md §4.6); the sky dome writes no depth
  far: 4500,
  /** Driver's eye height above the road, in meters. */
  eyeHeight: 1.15,
  /**
   * The driver looks at a point 16 m ahead at this height: below the eye, slightly down (about 8°),
   * so the road shows over the 80s car's high dashboard.
   */
  lookHeight: -1.2,
};

export const SKY = {
  radius: 1300,
  /** Linear RGB. Horizon is lighter, zenith darker; a faint amber city glow sits on the horizon. */
  horizon: [0.10, 0.12, 0.20],
  zenith: [0.025, 0.035, 0.08],
  glow: [0.07, 0.045, 0.02],
};

export const FOG = { color: 0x182238, density: 0.0065 };

/**
 * Big merged meshes are split into square tiles of `size` meters; a tile farther than `far` meters
 * from the camera is not drawn (the fog leaves under 0.1% of anything past ~400 m).
 */
export const TILES = { size: 300, far: 450 };

/**
 * The terrain mesh (docs/design.md §4.6): the coarse whole-island mesh takes every `farStep`-th
 * grid point, sits `farDrop` m lower and is drawn only past `farFrom` m (nearer, the tiles cover it).
 */
export const TERRAIN = { farStep: 4, farDrop: 1.5, farFrom: 440 };

/**
 * Adaptive quality (scene/quality.ts): multisampling for the scene (none on GPUs where it is slow),
 * and the frame-rate cap, which drops from `fps` to `lowFps` for good when the average over `window`
 * seconds of driving stays under `dropBelow` fps. `?msaa=0|2|4` and `?fps=30|60` override; `?stats`
 * shows the frame rate.
 */
export const QUALITY = {
  msaa: 4,
  fps: 60,
  lowFps: 30,
  dropBelow: 50,
  window: 3,
  /**
   * Dynamic resolution (scene/quality.ts): the scene is drawn at one of these shares of the window's
   * resolution. It steps down when a frame's work (GPU or script, whichever is longer) passes `high`
   * of the frame's time, and back up once the next step up would stay under `up` of it for `wait`
   * seconds running.
   */
  scales: [1, 0.9, 0.8, 0.7, 0.6],
  high: 0.7,
  up: 0.55,
  wait: 3,
  /** Back from 30 to 60 fps once a frame's work would fit in this share of a 60 fps frame for `wait` seconds. */
  recover: 0.5,
};

export const LIGHTS = {
  hemisphere: { sky: 0x4a5c94, ground: 0x06080e, intensity: 0.5 },
  moon: { color: 0x9fc8ff, intensity: 0.3, position: [-200, 300, 100] as const },
};

export const GROUND = { color: 0x05080f, size: 6000 };

/**
 * Post-processing looks (docs/design.md §5.1), picked with `?look=<name>` in the address (default
 * `retro`). Bloom: strength, radius, the brightness where it starts (threshold) and how much further
 * up it is whole (ease), and a tint for its wide layers (halation).
 */
export interface Look {
  bloom: { strength: number; radius: number; threshold: number; ease: number; tint: readonly [number, number, number] };
  exposure: number;
  /** Split toning: multipliers for the shadows and the highlights. */
  shadows: readonly [number, number, number];
  highlights: readonly [number, number, number];
  /** Saturation in the darks and how much it rises towards the lights (film: less color in the darks). */
  saturation: number;
  saturationRise: number;
  /** How far amber and yellow lights turn towards cyan (0 = not at all, 1 = fully). */
  cool: number;
  /**
   * The street lamps' light in the air (props/beams.ts). It mixes with the blue of the night, so the
   * grading cannot tell it from it and turn it: it has the color the look gives the lamps already.
   */
  lampAir: number;
  /** Extra saturation for reds (tail lights, signals), 0 = none. */
  reds: number;
  /** Film grain: strength, and size of its specks in pixels. */
  grain: number;
  grainSize: number;
  /** Share of pixels that flash as bright dust specks each frame (0 = off). */
  sparkle: number;
  /** How much the corners darken (0 = off). */
  vignette: number;
  /**
   * Grain and vignette laid over the whole screen (scene/film.ts), instead of only
   * over the 3D view: opacity of the grain layer and darkness of the corners. Null: none.
   */
  film: { grain: number; vignette: number } | null;
}

export const LOOKS = {
  /** The original look (until 2026-12): dark base, warm lights; it shifts the hue, not the saturation. */
  warm: {
    bloom: { strength: 0.3, radius: 0.25, threshold: 0.62, ease: 0.2, tint: [1, 1, 1] },
    exposure: 1.45,
    shadows: [0.9, 1.02, 1.1],
    highlights: [1.1, 1.0, 0.86],
    saturation: 0.8,
    saturationRise: 0.3,
    cool: 0,
    lampAir: 0xffa046,
    reds: 0,
    grain: 0.022,
    grainSize: 1,
    sparkle: 0,
    vignette: 0.25,
    film: null,
  },
  /** The default: an 80s city-pop photo. Cyan light, red accents, red halation, coarse grain. */
  retro: {
    bloom: { strength: 0.45, radius: 0.55, threshold: 0.6, ease: 0.2, tint: [1.15, 0.7, 0.65] },
    exposure: 1.5,
    shadows: [0.82, 1.0, 1.2],
    highlights: [0.95, 1.04, 1.1],
    saturation: 0.95,
    saturationRise: 0.45,
    cool: 0.8,
    lampAir: 0x86d4ea,
    reds: 0.6,
    // the vignette and most of the grain are on the film layer; a little
    // grain stays on the 3D view only, so the street gets more of it than the cabin
    grain: 0.03,
    grainSize: 2,
    sparkle: 0,
    vignette: 0,
    film: { grain: 0.25, vignette: 0.4 },
  },
} satisfies Record<string, Look>;

export type LookName = keyof typeof LOOKS;

export const BUILDINGS = {
  /** On a slope, walls start this far below the lowest ground under the footprint (docs/design.md §4.6). */
  sink: 0.5,
  /** Per kind: 0 house, 1 apartments, 2 office/commercial, 3 civic, 4 shophouse. Emissive drives how bright windows glow. */
  kinds: [
    { color: 0x120d12, emissive: 2.2, roughness: 0.9 },
    { color: 0x090d16, emissive: 2.4, roughness: 0.85 },
    { color: 0x071224, emissive: 2.0, roughness: 0.35 },
    { color: 0x161014, emissive: 2.0, roughness: 0.9 },
    // the neon district's narrow shops: dim, so the signs carry the light
    { color: 0x0d0a12, emissive: 1.3, roughness: 0.85 },
  ],
  /** Apartment and office buildings this tall or taller are towers: many small windows, mostly cool. */
  tower: { minHeight: 28, color: 0x060a14, emissive: 2.4, roughness: 0.5 },
  /** The facade textures of towers and offices repeat every `width` m along a wall, with `bays` ground-floor bays to a repeat. */
  facade: { width: 51, bays: 8 },
  crownMinHeight: 35,
  crownColor: 0x6fd8ff,
};

/**
 * The houses (city/house.ts, city/houses.ts): how strong their lit windows are, how much of the rest shows
 * by itself in the dark and in what color, and a porch's light on the ground and on the wall behind it, meters.
 * What is too small to see from farther (eaves, porches, chimneys) is drawn within `far` m, in tiles of `tile` m.
 */
export const HOUSES = {
  emissive: 1.7,
  hint: 0.52,
  night: '#6d86bd',
  pool: { size: 10, wall: 6, inner: 'rgba(255, 160, 70, 0.34)', innerWall: 'rgba(255, 160, 70, 0.26)', outer: 'rgba(255, 150, 60, 0)' },
  far: 170,
  tile: 100,
};

/**
 * The player's garage, where the game starts (props/garageSite.ts, props/garage.ts), meters: beside `street`,
 * on the side of the point `near`, its door to the road over a slab `apron` m long. The vehicle stands `inside`
 * m behind the door, `bay` m to one side; the vehicle not chosen waits under a cover in the other. The land across the road is kept
 * free of trees for `view` m. `lamp` is the color of the light inside: rosier than it looks, as the grading
 * turns everything from orange to yellow cyan.
 */
export const GARAGE = {
  street: 'River Road',
  near: [1001, 1330] as [number, number],
  width: 9.4,
  depth: 10,
  height: 3.15,
  wall: 0.16,
  door: 7.6,
  lintel: 2.7,
  apron: 6,
  inside: 6.5,
  bay: 1.95,
  view: 260,
  lamp: [1, 0.66, 0.77] as [number, number, number],
  /** The house beside it: how far its middle is to the side and its front behind the garage's, its sizes and its height (two floors). */
  house: { side: 16.5, behind: 1.5, width: 11.5, depth: 8.5, height: 6.6 },
};

/** Facades of the neon district's buildings (city/shophouse.ts). Shares are of the buildings, or of their bays, facing a street. */
export const SHOPHOUSES = {
  /** A front is about this wide, meters: a wall takes as many as fit it. */
  bay: 5.6,
  /** Buildings with shops on the ground floor, and those with only homes; the rest are closed up. */
  shops: 0.82,
  homes: 0.12,
  /** In a building with shops: the bays that are open, and the buildings that also have a door to the homes upstairs. */
  open: 0.74,
  door: 0.4,
  /** The same front does not show again within this distance, meters. */
  apart: 60,
  /** A wall faces a street if a carriageway's edge is this close to it, meters; and the sidewalk's height over the land. */
  street: 5,
  sidewalk: 0.2,
};

/** Setbacks of the tall buildings (city/massing.ts): which ones step back, where and by how much. */
export const MASSING = {
  /** Buildings at least this tall may step back, except this share of them; from `twoSteps` m up, most do it twice. */
  minHeight: 28,
  plain: 0.25,
  twoSteps: 45,
  /** Where the steps are, as shares of the height: a single one, or the first and the second of two. */
  oneStep: [0.58, 0.86] as [number, number],
  step: [[0.42, 0.6], [0.7, 0.88]] as [number, number][],
  /** Each step takes this share of the width off each side, at least `minInset` m, leaving a tower at least `minWidth` m wide. */
  inset: [0.1, 0.2] as [number, number],
  minInset: 0.9,
  minWidth: 5.5,
  /** Share of steps that are not even all round: twice as deep on two sides, flush on the other two. */
  offset: 0.4,
};

/** What stands on the roofs (props/rooftops.ts). Heights and sizes in meters. */
export const ROOFTOPS = {
  /** Roofs of buildings under this height, or with a side shorter than this, stay bare. */
  minHeight: 9,
  minSide: 5,
  /** Painted metal and concrete, a little lighter than the facades, so it reads against them and dark against the sky. */
  color: 0x36425c,
  /** Not drawn past this distance (the fog leaves under 5% of it). */
  far: 270,
  /** Beacons and brand signs are few and small, so they go in larger tiles (m) than the buildings: fewer draws downtown. */
  lightTile: 900,
  /** Water tanks on legs, on this share of the buildings between two heights. */
  tank: { from: 11, to: 40, share: 0.4 },
  /** Masts with a beacon: on `share` of the buildings from `minHeight` up, on all from `always` up. */
  mast: { minHeight: 32, share: 0.45, always: 50, height: [8, 15] as [number, number] },
  aerial: { share: 0.4, height: [2.5, 4.5] as [number, number] },
  /** The red light on a mast: it swells and fades every `period` s or so, down to `low` of its light. */
  beacon: { color: 0xff2a3d, size: 0.75, period: 2.8, low: 0.12 },
  /**
   * Lit signs on a few roofs, `apart` m from each other and `clear` m from the city's own roof signs, on two sides of the roof. The brands are
   * invented (docs/design.md §10), in the look's cyan and red: the name's color, then the emblem's.
   */
  sign: {
    minHeight: 18,
    maxHeight: 75,
    minSide: 11,
    apart: 110,
    clear: 45,
    max: 44,
    height: 5,
    aspect: 5,
    lift: 1.1,
    brightness: 1.5,
    brands: [
      { name: 'NOKTAVOX', colors: ['#5ad8ff', '#ff3a4e'], emblem: 'ring' },
      { name: 'CRATER LAGER', colors: ['#ff3a4e', '#ff3a4e'], emblem: 'peak' },
      { name: 'ORBIZENT', colors: ['#5ad8ff', '#5ad8ff'], emblem: 'ring' },
      { name: 'TIDEGLOW FM', colors: ['#5ad8ff', '#ff3a4e'], emblem: 'waves' },
      { name: 'DRIVOLUX', colors: ['#ff3a4e', '#5ad8ff'], emblem: 'bars' },
      { name: 'LOWLIGHT COLA', colors: ['#ff3a4e', '#5ad8ff'], emblem: 'waves' },
      { name: 'VELQUORA', colors: ['#5ad8ff', '#5ad8ff'], emblem: 'peak' },
    ] as { name: string; colors: [string, string]; emblem: 'ring' | 'peak' | 'bars' | 'waves' }[],
  },
};

export const ROADS = {
  /** Road surface height above the ground, in meters. */
  height: 0.07,
  /**
   * On a city with relief a road's edges and its curbs reach down to the ground beside them, and this
   * many meters past it, so no gap shows between a road and the ground (an embankment, the bed the road
   * sits on).
   */
  skirt: 0.3,
  asphalt: 0x0a0f18,
  /** Lane markings stop this far (meters) past the edge of a road that meets theirs. */
  junctionMargin: 1.5,
  /** Lane markings fade into the asphalt between these distances from the camera, meters. */
  paintFade: [25, 80] as [number, number],
  /** A lane line is drawn on a band this many times as wide, for its edges to blend (city/roads.ts). */
  lineBand: 7,
  /** Lane paint, just bright enough for the bloom to start: it glows where the headlights add to it. */
  white: 0x9ea9b4,
  yellow: 0xc2a84c,
};

/** Reflections of lights on the wet road (Phase 5.1). */
export const WET = {
  /** Streak width near the viewer, meters (it widens a little with distance). Wide ones look like pools. */
  width: 0.8,
  /** A streak runs from spread[0] to spread[1] times the mirror point's distance from the light's foot. */
  spread: [0.05, 1.6] as [number, number],
  /** Just above the sidewalks (0.15 m), so a curb never cuts a streak in two. */
  height: 0.17,
  /** Lights farther than this leave no streak (the fog hides them), and a streak is at most maxLength long, meters. */
  maxDistance: 110,
  maxLength: 30,
  /** Brightness of the streaks of each kind of light. */
  lamps: 1.8,
  signals: 2,
  shops: 1.1,
  lampColor: 0xffa046,
  /**
   * The street is always a little damp (the look needs its reflections); the rain soaks it. How strong the
   * reflections and the sheen are, damp and soaked, and how much further a soaked street stretches a streak.
   */
  gloss: [0.8, 1.2] as [number, number],
  shine: [0.8, 1.15] as [number, number],
  stretch: 1.6,
  /** Puddles on a soaked street: their size, meters, and how much more they reflect than the asphalt round them. */
  puddles: { size: 2.4, gain: 0.7 },
  /** Light from an open shop on the street: its strength, how wide a streak it leaves, meters, and the height of the window's middle. */
  windows: { gain: 0.7, width: 2.6, height: 1.6 },
  /**
   * The same for each bay of the towers and offices by a street (within `street` m of a carriageway): its
   * lobby and the floors over it, each with its strength, width and height, meters.
   */
  lobbies: { street: 10, lobby: { gain: 2, width: 3.4, height: 1.7 }, floors: { gain: 1.9, width: 3, height: 7 } },
  /** The sheen of the wet asphalt: the color it reflects when looked at flat (towards the horizon), and how fast it fades looking down. */
  sheen: [0.09, 0.11, 0.17] as [number, number, number],
  sheenPower: 6,
};

/** The fine relief of the streets (city/relief.ts): one tile of grains, bumps and cracks, read by every light on them. */
export const RELIEF = {
  /** The tile's side, meters and texels (1.6 cm each). */
  tile: 8,
  texels: 512,
  /** How much lighter and darker it makes the asphalt, its sheen, the lane paint, the sidewalks and the pools of light. */
  asphalt: 0.8,
  sheen: 0.8,
  paint: 0.35,
  sidewalk: 0.5,
  pools: 0.65,
  /** The headlights come in low: the side of a bump that faces them lights up and the other goes dark; and its tone. */
  headlights: { slope: 0.9, tone: 0.75 },
  /** It breaks up the reflections of the lights; a soaked street, under its film of water, keeps this share of it. */
  streaks: 0.9,
  soaked: 0.6,
};

/** Light seen in the air (props/beams.ts): soft cones under the street lamps and ahead of the other cars. */
export const BEAMS = {
  /** How bright, on a clear night and in the heaviest rain. */
  strength: [0.1, 0.3] as [number, number],
  /** Lamps farther than this show none, meters. */
  maxDistance: 120,
  /** A street lamp's cone: its radius at the bulb, meters, and on the ground, as a fraction of the bulb's height. */
  lamp: { bulb: 0.25, spread: 0.36 },
  /**
   * A car's headlight: its radius at the lamp and at its end, how far it reaches, and how much it falls
   * on the way, meters (it stays clear of the road, which would cut it with a hard edge); and its brightness.
   */
  head: { lamp: 0.12, end: 0.5, length: 8, drop: 0.1, gain: 1 },
};

/** The light of the car's headlights on the street ahead (props/headlights.ts): a fan of additive light, no real light source. */
export const HEADLIGHTS = {
  /** From the nose, where the fan starts (`VEHICLES`), to its first row and its end, meters. */
  near: 0.5,
  range: 46,
  /** The sheet's points: rows along the light (closer together near the car) by columns across it. */
  rows: 24,
  columns: 13,
  /** Half the sheet's width at the nose, and how much wider it gets per meter ahead (each side). */
  halfWidth: 2.4,
  flare: 0.42,
  /** Just above the sidewalks (0.15 m), like the streaks, so a curb does not cut it. */
  height: 0.17,
  /** The width of each lamp's beam at the nose and per meter ahead (where the lamps are and their strength: `VEHICLES`). */
  spread: [0.9, 0.16] as [number, number],
  /** Halogen white (linear RGB); the look's grading cools it. */
  color: [1, 0.97, 0.9] as [number, number, number],
  /** A ray ends where the ground changes height by more than this grade, plus a curb's height (m), between two points. */
  steep: 0.35,
  curb: 0.3,
  /** Beside a road, ground this far below it (m) is past a bridge's edge, not under a sidewalk. */
  drop: 1,
};

/** Other cars on the streets (src/ts/traffic). Distances in meters, speeds in m/s, accelerations in m/s². */
export const TRAFFIC = {
  /**
   * How many: `perKm` cars for each kilometer of street within `spawn[1]` of the player (a main road
   * counts `mainShare` times), at least `min` and at most `max`.
   */
  perKm: 2.3,
  mainShare: 5,
  min: 4,
  max: 30,
  /** New cars appear this far away, where the fog hides them, most of them ahead; past `gone` they are taken away. */
  spawn: [285, 320] as [number, number],
  gone: 340,
  ahead: 0.75,
  /** When the game starts (or after a trip) the streets are filled from this distance on, and cars are never put closer than `apart` to each other. */
  first: 45,
  apart: 22,
  /** Each driver holds this share of the speed limit, turns with at most `lateral` of sideways push, and drives like this (the Intelligent Driver Model). */
  pace: [0.72, 0.95] as [number, number],
  lateral: 1.9,
  accel: 1.5,
  brake: 2.2,
  hardBrake: 7,
  headway: 1.5,
  gap: 2.2,
  /** How far a driver looks ahead. */
  look: 90,
  /** A car stuck this long (s) out of the player's sight (this far away) is taken away. */
  stuck: { after: 40, beyond: 130 },
  /** Kinds and their shares; length and width of the body. */
  kinds: {
    sedan: { share: 0.62, length: 4.3, width: 1.7 },
    van: { share: 0.2, length: 4.5, width: 1.78 },
    taxi: { share: 0.18, length: 4.3, width: 1.7 },
  },
  /** Paints, mostly sober ones, as the era's cars; the taxis' own. */
  paints: [0x9aa6b8, 0x5d6b80, 0x2f3a4c, 0xc9d2de, 0x7a2530, 0x2b5566, 0x6b6f78, 0x39465c],
  taxiPaint: 0x2f8f9c,
  /** How much brighter than a matte surface the bodies are, so they read in the dark. */
  shine: 2,
  /** How much more the player's headlights add to a car right ahead. */
  lit: 0.6,
  /** Lights: head, tail and brake colors, the taxi's roof sign, and how strongly each streaks on the wet road. */
  head: 0xf2f6ff,
  tail: 0xc01622,
  brakeLight: 0xff3346,
  sign: 0x9be9ff,
  streaks: { head: 0.75, tail: 0.75, brake: 1.4 },
  /** The glare round a lamp (m) and the light a car throws on the road ahead of it (length and width, m, and strength). */
  glare: { head: 1.5, tail: 0.8 },
  pool: { length: 17, width: 5, gain: 0.4 },
};

/** Random weather (Phase 5.2), seconds of game time: about a third of the time it rains. */
export const WEATHER = {
  firstRain: [60, 420] as [number, number],
  dry: [360, 900] as [number, number],
  rain: [180, 480] as [number, number],
  /** How hard a shower is, 0–1 (the number of drops scales with it). */
  strength: [0.45, 1] as [number, number],
  /** Seconds to go from dry to the heaviest rain, or back. */
  ramp: 30,
  /** Seconds of the heaviest rain until the streets are soaked, and to dry once it stops. */
  soak: 60,
  drying: 240,
};

/** Rain (Phase 5.2): falling streaks around the camera, at full strength. */
export const RAIN = {
  /** Falling streaks in a box around the camera, meters: width, height, depth. */
  drops: 4500,
  box: [60, 18, 60] as [number, number, number],
  /** The box starts this far under the road the car is on, meters, so the rain reaches the ground where the road ahead goes down. */
  below: 3,
  /** Fall speed, m/s, streak length, m, and wind drift (x, z), m/s. */
  speed: 9,
  length: 0.7,
  wind: [0.8, 0.3] as [number, number],
  /** The car's own headlights light the drops in front of them: how much brightness they add at most, in times the drop's own (5: six times as bright), and how far it reaches, meters. */
  lit: 5,
  reach: 14,
  color: 0x3c4858,
};

export const STREETSCAPE = {
  /** Sidewalks: a slab of gray concrete this high over the ground, with a lighter curb. Narrow OSM sidewalks are widened to `minWidth`. */
  sidewalk: { height: 0.15, minWidth: 2.4, color: 0x3a3d42, curb: 0x575b62, curbGlow: 0x101214 },
  /** Footpaths and pedestrian streets, flush with the ground. */
  footpath: { height: 0.055, color: 0x10151f },
  /** Parks by OSM kind (0 plaza, 1 park/garden, 2 forest/pitch), slightly emissive so they read at night. */
  parks: { height: 0.03, colors: [0x061510, 0x081c13, 0x0a2818], glow: 0.35 },
  beach: { color: 0x3a3022, emissive: 0x1a140c },
  water: { height: 0.045, color: 0x081a36, emissive: 0x0a1c3c },
};

/** Top-down masks of the city (channels, carriageways): `size`² pixels over ±`extent` meters, 2 m per pixel. */
export const MASK = {
  /** The masks reach at least ±this many meters, and as far as the city's roads plus `margin`. */
  extent: 2048,
  margin: 100,
  /** Meters per pixel; a larger city gets a larger canvas, up to `maxSize` pixels a side. */
  metersPerPixel: 2,
  maxSize: 4096,
  /** The carriageway mask is this much wider than the roads, in meters. Props stay off it. */
  roadMargin: 0.6,
};

export const CHANNELS = {
  /** The hole is this much narrower than the channel, so the ground edge hides the top of the walls. */
  holeInset: 2.4,
  /** Water sits this far above the channel floor (`depth` from city.json). */
  waterAboveFloor: 0.6,
  wall: 0x10141f,
  wallGlow: 0x060810,
  /** Light line where the walls meet the water. */
  waterLine: 0x2f8fd0,
};

/** The sea's shore, all around an island (city/shore.ts). Meters over the sea, and colors. */
export const SHORE = {
  /** How high the sand goes up, how much that wanders along the coast, and over how much height it gives way to the land. */
  top: 1.55,
  wander: 0.32,
  fade: 0.22,
  sand: 0x7c6875,
  /** The top of a beach, and from where to where it turns so: gray, as the grading breaks a rosy one under the street lamps into red and green. */
  high: 0x62666f,
  highFrom: [1.5, 2.3] as [number, number],
  /** What the sea has wet: its color, and up to where. */
  wet: 0x2c2a33,
  wetTo: [0.2, 0.6] as [number, number],
  /** The foam the sea leaves at its edge: its color, and up to where. */
  foam: 0xd3dfea,
  foamTo: 0.16,
  /** Rock where the ground is steeper: its color, and how far up the ground's normal goes where it is all rock, and all sand. */
  rock: 0x2c2f36,
  steep: [0.955, 0.985] as [number, number],
  /** How far from the seafront's wall the land is all sand: the strip left between it and the sea is higher than `top` in places. (On the other side the sidewalk and the road hide it.) */
  seafront: 12,
  /** How much it shows by itself, with no light near. */
  glow: 0.13,
  /** Stones: one every so often where there are most, how far to each side of the water's edge, their sizes, and how much bigger where it is rocky. */
  stones: { every: 0.9, spread: 13, size: [0.12, 0.8] as [number, number], rocky: 1.5, color: 0x6c6e76, far: 190 },
};

/**
 * The river of an island (city/river.ts), in the channel the ground is cut away for: banks of earth down to the
 * water, with stones and reeds. Meters.
 */
export const RIVER = {
  step: 4,
  /** The bank from the land to the bed: how far in from the channel's edge, how far under the land, how much that wanders, and its color. It comes up through the ground a little before that one's edge (at `CHANNELS.holeInset` / 2), so there is no gap to see through. */
  bank: [
    [-0.4, 0.5, 0, 0x35453a],
    [0.4, 0.25, 0, 0x35453a],
    [0.85, -0.05, 0, 0x35453a],
    [1.5, -0.04, 0, 0x35453a],
    [1.9, 0.1, 0, 0x3a463c],
    [2.5, 0.62, 0.35, 0x474a42],
    [4, 1.5, 0.7, 0x4c4544],
    [5.4, 2.45, 0.9, 0x353133],
    [7.4, 3.3, 0.6, 0x15161b],
  ] as [number, number, number, number][],
  relief: 0.5,
  /** Stones along the water: one every so often on each side, their sizes, and where on the bank (as `bank`'s first number). */
  stones: { every: 2.1, size: [0.22, 0.95] as [number, number], from: 3.6, to: 5.8, color: 0x7a7c84, far: 170 },
  reeds: { every: 0.75, from: 4.4, to: 5.9, height: [0.6, 1.35] as [number, number] },
};

/** The bridges over it (props/riverBridges.ts): a stone curb, a wooden rail the water shows through, and a stone pillar at each end. Meters. */
export const RIVER_BRIDGES = {
  curb: { height: 0.32, width: 0.34, color: 0x4b4e55, glow: 0x0d0f13 },
  rail: { height: 1.05, every: 2.2, width: 0.13, bars: [0.3, 0.68], thick: 0.09, color: 0x6d5a58, glow: 0x100c0d, paint: '#4a3b3b', shine: '#6b5756' },
  pillar: { size: 0.62, height: 1.35, cap: 0.14 },
  /** On the pillars: a lantern in a town, a reflector in the country. */
  lantern: { glow: 0xff9ca4, size: 1.1, lit: 0xffd3d6 },
  reflector: 0xc02030,
};

/** The seafront's edge (props/seafront.ts): a stone base, the rail over it, its lanterns and the palms before it. Meters. */
export const SEAFRONT = {
  far: 1500,
  /** The base, with a cap `cap` thick that sticks out `lip`, and under it a light, `lit`, and how strong it is from the cap (0) down to the sidewalk (1). */
  base: { height: 0.28, thickness: 0.4, cap: 0.07, lip: 0.06, color: 0x4b5360, glow: 0x12161e, stone: 0x323844, stoneGlow: 0x0c0f16, lit: [80, 205, 235], light: [[0, 1], [0.2, 0.95], [0.34, 0.38], [0.65, 0.14], [1, 0]] as [number, number][] },
  /** The rail: its height, the handrail's width, and its colors. What is under it, a post and two tubes, is the picture `seafront-rail.webp`, once every so often. */
  rail: { height: 1.02, width: 0.09, every: 2.4, color: 0x5c6979, glow: 0x131a24 },
  /** The lanterns (`seafront-lantern.webp`, switched off) on the base: their size, how high up them the light is (0…1), how much they come out towards you, clear of the handrail, and the glass when lit. */
  lantern: { every: 24, height: 1.6, width: 0.294, lamp: 0.875, out: 0.1, glass: 0xffc4c6, glow: 0xff9ca4, size: 0.8 },
  /** The palms (`TREES.atlas` 6): one every so often, how far from the rail, and how far they keep from a lamp, a traffic light and the welcome sign. */
  palms: { every: 24, inward: 0.95, kind: 6 as const, lamp: 6, signal: 12, welcome: 45 },
};

/** What holds the decks up (city/structures.ts, docs/design.md §4.6). */
export const STRUCTURES = {
  /**
   * T-shaped concrete pillars: a square column and a cap beam across the deck (`capWidth` of its
   * width), one every `spacing` m under an elevated road and every `bridgeSpacing` m under a bridge
   * (none between a cable-stayed bridge's towers), where the deck stands `minClear` m or more over the ground.
   */
  pillar: {
    spacing: 30,
    bridgeSpacing: 50,
    size: 1.8,
    capDepth: 1.4,
    capThick: 2.2,
    capWidth: 0.85,
    minClear: 3,
    /** How far a pillar may move along the deck (m, tried in this order) and off its middle line, to keep off the lanes below. */
    shifts: [0, 3, -3, 6, -6, 9, -9],
    maxAside: 5,
    /** Room a pillar keeps from a lane's edge (m); it may also stand in a median at least this much wider than itself. */
    margin: 0.5,
    color: 0x1a1f2b,
  },
  /**
   * Raised medians under elevated decks (where the pillars stand): `height` m over the road, reaching
   * `sink` m below it, built in `step` m pieces, open within `gap` m of a street meeting the road, on
   * roads whose median is at least twice `minHalf` m wide, where the road's middle line is within
   * `within` m of the deck's.
   */
  median: { height: 0.2, sink: 0.3, step: 2, gap: 2, minHalf: 1, within: 0.5, color: 0x4a5266 },
  /** A cable-stayed bridge's towers: two legs beside the deck, two cross beams, a red light on top and a lit strip up each leg. */
  tower: { leg: 3, gap: 1.5, beam: 2.5, light: 0.9, lightColor: 0xff2a3a, strip: 0.3, stripColor: 0x8fdcff, stripGain: 0.55, color: 0x1c2230 },
  /** Cables every `spacing` m along the deck, hung `step` m apart down the tower from `topGap` under its top, none within `endGap` m of the bridge's ends. */
  cable: { spacing: 16, step: 1.4, topGap: 4, endGap: 40, color: 0xbfefff, gain: 0.9 },
};

export const BRIDGES = {
  railHeight: 1,
  deckDepth: 1.3,
  rail: 0x181d28,
  railGlow: 0x0a0d16,
  deck: 0x151b2a,
  /** Neon along the top of the railing: violet for roads, cyan for footbridges. */
  neonRoad: 0xb46cff,
  neonFoot: 0x5ad8ff,
};

export const TREES = {
  /**
   * Atlas `trees.webp` (2560×1024), one painted tree per species, indexed by TreeKind. Bottom row:
   * 0 jacaranda, 1 fan palm, 2 London plane, 3 conifer, 4 generic; top row (2026-12-16, straight trunks and no
   * roots, night-tinted like the cabin): 5 Japanese black pine, 6 coconut palm, 7 cherry in bloom, 8 bamboo, 9 zelkova.
   * u0–u1 is the tree's column, v0 its trunk base and v1 the top of its crown, height its typical
   * height in meters.
   */
  atlas: [
    { u0: 0.0074, u1: 0.1922, v0: 0, v1: 0.4922, height: 8 },
    { u0: 0.2676, u1: 0.332, v0: 0, v1: 0.4903, height: 12 },
    { u0: 0.423, u1: 0.5762, v0: 0, v1: 0.4922, height: 12.5 },
    { u0: 0.6473, u1: 0.7527, v0: 0, v1: 0.4912, height: 11 },
    { u0: 0.8199, u1: 0.9801, v0: 0, v1: 0.4922, height: 7.5 },
    { u0: 0.033, u1: 0.171, v0: 0.5234, v1: 0.9699, height: 11 },
    { u0: 0.2388, u1: 0.3598, v0: 0.5234, v1: 0.9587, height: 11 },
    { u0: 0.4125, u1: 0.5915, v0: 0.5234, v1: 0.9297, height: 7 },
    { u0: 0.6344, u1: 0.7661, v0: 0.5223, v1: 0.9609, height: 8 },
    { u0: 0.8237, u1: 0.9754, v0: 0.5234, v1: 0.9542, height: 12 },
  ],
  atlasAspect: 2560 / 1024,
  /** Each tree is scaled by a random factor in this range, and tinted slightly lighter or darker. */
  scale: [0.75, 1.25] as [number, number],
  tint: [0.85, 1.15] as [number, number],
  /** A trunk that lands on a carriageway or a channel is moved up to this far, or dropped. */
  maxShift: 4.5,
};

/** The countryside (props/country*.ts): grass over all the open land and, along `roads`, worn edges, thicker plants, groves and wooden poles with cables. Meters. */
export const COUNTRY = {
  /** The country roads, and the trees of the groves along each (species of `TREES.atlas`): farmland, the windy coast, the hills' woods, the hot springs. */
  roads: {
    'Orchard Road': [4, 4, 4, 9, 9, 2],
    'River Road': [4, 4, 4, 9, 9, 2],
    'Valley Road': [4, 4, 4, 9, 9, 2],
    'Coast Road': [5, 5, 5, 4, 9],
    'Lighthouse Road': [5, 5, 5, 4, 9],
    'North Road': [3, 3, 4, 4, 9, 5],
    'West Hill Road': [3, 3, 3, 5, 9],
    'Volcano Pass': [3, 3, 3, 5, 9],
    'Crater Loop': [3, 3, 3, 3, 5],
    'Hot Springs Road': [8, 8, 9, 4, 7],
  } as Record<string, number[]>,
  /** It starts this far out of a district. */
  margin: 12,
  /** The edge: dirt creeps up to `worn` m over the asphalt, and spreads between these two past it. */
  verge: { worn: 0.42, wide: [0.8, 2.4] as [number, number], color: 0x8a7258 },
  /**
   * Clumps of grass, on each side: how many to a meter of road, how far past the asphalt (they thin out
   * with the distance), how tall and how wide for their height. Planted with the field around them (`field`).
   */
  grass: { perMeter: 11, from: 0.8, reach: 15, height: [0.26, 0.68] as [number, number], aspect: 2.1 },
  /** Bushes: one to every `every` m of each side, more or less. */
  bushes: { every: 6, from: 2.6, reach: 15, height: [0.7, 1.9] as [number, number], aspect: 1.35, far: 260, tile: 150 },
  /**
   * All the open country: the land is this color, coming up over `fade` m past the districts, with grass
   * everywhere (`density` clumps to a square meter where it is thickest) and a bush here and there (their
   * share of the plants). Planted around the camera as it goes, in tiles of `tile` m, up to `far` m away; none on ground
   * steeper than `steep`, nor in parks smaller than `park` m² (the lawn of a roundabout).
   */
  field: { color: 0x2a3b28, fade: 40, density: 0.62, bushes: 0.014, height: [0.24, 0.62] as [number, number], far: 120, tile: 40, steep: 0.6, park: 5000 },
  /** Groves of trees, with open country in between. */
  groves: { every: [55, 130] as [number, number], off: [13, 48] as [number, number], trees: [3, 8] as [number, number], radius: 9 },
  /** Wooden poles on one side of the road, `every` m or sooner in a bend (once it has turned `bend` radians), and three cables that sag between them. */
  poles: { every: 40, bend: 0.5, off: 3.4, height: 8.2, thick: 0.13, arm: 1.9, sag: 0.9, wood: 0x5a4534, glow: 0x0d0a08, cable: 0x05070c },
  /** What lights the plants: the night, the vehicle's headlights (how strong, and how far they fall off) and the street lamps near them. */
  light: { night: [0.115, 0.155, 0.225] as [number, number, number], head: 0.8, reach: 30, lamp: [0.85, 0.56, 0.27] as [number, number, number], lampRadius: 7 },
};

export const LAMPS = {
  /** One lamp every `spacing` meters along each street, alternating sides, at most `max`. */
  spacing: 26,
  max: 500,
  /** How far past the road's edge a tall one stands. */
  aside: 1.3,
  /** Lamps on every street within `radius` meters, re-placed after `refresh` meters. */
  radius: 240,
  refresh: 40,
  /**
   * Atlas `lamps.webp` (2048×768), by type: 0 LED single arm, 1 LED double arm, 2 heritage, 3 short post.
   * u0–u1 and v1 locate the picture, aspect is its width over height, pole the x of the pole (fraction
   * of the width), height in meters, and lights the bulbs as [x, y] fractions of the picture.
   */
  atlas: [
    { u0: 0.0532, u1: 0.1968, v1: 0.9974, aspect: 0.384, pole: 0.047, height: 9.5, lights: [[0.837, 0.97]] },
    { u0: 0.251, u1: 0.499, v1: 0.9909, aspect: 0.668, pole: 0.392, height: 10, lights: [[0.907, 0.969], [0.085, 0.739]] },
    { u0: 0.5664, u1: 0.6831, v1: 0.9974, aspect: 0.312, pole: 0.216, height: 4.8, lights: [[0.822, 0.887]] },
    { u0: 0.8208, u1: 0.9287, v1: 0.9974, aspect: 0.289, pole: 0.139, height: 4.3, lights: [[0.742, 0.89]] },
  ] as { u0: number; u1: number; v1: number; aspect: number; pole: number; height: number; lights: [number, number][] }[],
  /** Bulbs (bright pixels in the picture) glow this much, tinted sodium amber, so bloom picks them up. */
  bulbGain: 4.5,
  bulbTint: [1, 0.72, 0.42] as [number, number, number],
  /** Light pool on the ground under each bulb. */
  pool: { inner: 'rgba(255, 160, 70, 0.42)', outer: 'rgba(255, 150, 60, 0)', minSize: 5, height: 0.17 },
};

export const CROSSINGS = {
  /** Painted lines, flush on the asphalt. */
  color: 0xa9b6c8,
  height: 0.09,
  /** Zebra sign: plate size and height, tint. */
  sign: { size: 0.7, height: 2.35, tint: 0xb8c4dc, post: 0x6a7488 },
};

export const SIGNALS = {
  /** Cycle in seconds: green, then amber, then red. The cross street runs half a cycle out of phase. */
  green: 12,
  amber: 3,
  red: 15,
  /** Signals closer than this form one intersection (meters). */
  groupRadius: 45,
  /** A mast arm over the lanes on roads at least this wide (meters). */
  armMinWidth: 10,
  /** How often lights are refreshed, ms. */
  updateMs: 250,
  /** Atlas `signals.webp`: [u0, u1, v1] of each face. */
  atlas: {
    front: [0, 0.21978, 0.99306],
    back: [0.22344, 0.44322, 0.99306],
    side: [0.44689, 0.61172, 0.99306],
    ped: [0.61538, 0.82784, 0.78993],
    pedSide: [0.8315, 0.99634, 0.78993],
  } as Record<'front' | 'back' | 'side' | 'ped' | 'pedSide', [number, number, number]>,
  /** Lit lens colors (red, amber, green) and the same lenses when off. */
  lit: [0xff2a3d, 0xffb02a, 0x39ff6a],
  dim: [0x220406, 0x1e1404, 0x04200a],
  pedStop: 0xff3a3a,
  pedWalk: 0x3aff8a,
  steel: 0x2a3040,
  faceTint: 0x8c8c9c,
};

/** The card at the start (ui/intro.ts): it goes once the car has driven `drive` meters, or after `last` seconds. */
export const INTRO = { drive: 250, last: 25 };

/** The "Welcome to Lowlight" sign by the road ahead of the start (props/welcome.ts). */
export const WELCOME = {
  /** Panel size and the height of its lower edge, meters. */
  width: 7,
  height: 2.8,
  bottom: 2.6,
  /** The face is lit at this fraction of its colors (bloom does the rest); the frame and posts are dark metal. */
  brightness: 0.8,
  frame: 0x1a2230,
  /** Two posts, this far in from the panel's ends. */
  postInset: 1.2,
  /** A soft cyan pool on the ground under it. */
  glow: { size: 9, color: 'rgba(90,216,255,0.35)' },
};

/** The statue on Bridge Circle's island (props/statue.ts): a bronze long-necked dinosaur on a stone plinth, lit from below. */
export const STATUE = {
  /** The plinth: radius and height, meters; dark stone with a cyan light line round its top edge. */
  plinth: { radius: 3.6, height: 1.2, color: 0x141820, line: 0x5ad8ff },
  /** The dinosaur is drawn this many times its modeled size (about 21 m long, its head 7.8 m up). */
  scale: 1,
  /** Bronze with a green patina, linear RGB. */
  bronze: [0.3, 0.24, 0.17] as [number, number, number],
  /** Light that falls on it from above (the night sky), as a share of the bronze. */
  sky: 0.18,
  /** Uplights at the plinth's edge: how many, their color (linear RGB) and strength, and how fast they fade (m²). */
  uplights: { count: 4, color: [0.35, 0.85, 1] as [number, number, number], strength: 2.4, falloff: 60 },
  /** A soft cyan pool on the lawn round the plinth. */
  glow: { size: 16, color: 'rgba(90,216,255,0.28)' },
};

export const SHOPS = {
  /** Neon colors by OSM shop kind: 0 food, 1 cafe, 2 pub/bar, 3 pharmacy, 4 bank/ATM, 5 shop. */
  colors: [0xff3dc8, 0xffb347, 0xb05cff, 0x39ff9e, 0x3df0ff, 0x8aff5d],
  /** Signs are lit at this fraction of their color; a soft glow of the same color lies on the sidewalk (just over its 0.15 m slab). */
  brightness: 0.6,
  /** Share of vertical signs (the rest are horizontal bands over the shop front). */
  vertical: 0.45,
  glow: { size: 5, height: 0.17, inner: 'rgba(255,255,255,0.32)' },
};

/**
 * Boats and piers (Phase C.5). Boat sizes are fractions of its length: the hull sits `waterline` m
 * above the ground (the water's surface), the mast reaches `mast` × length. Masthead lights and pier
 * lanterns are additive points `lightSize` m wide.
 */
export const BOATS = {
  hull: 0x1c2433,
  cabin: 0x56627a,
  waterline: 0.05,
  mast: 0.55,
  // (rosier than they look: the grading turns yellows cyan)
  light: 0xffb9bb,
  /** Cabin windows, lit warm, and the streaks of all these lights on the water (as WET's gains). */
  window: 0xc08486,
  lightSize: 0.9,
  lantern: { spacing: 10, height: 1.6, color: 0xffc070 },
  streaks: 1.4,
};

/** The dirt tracks (props/trackSites.ts, props/tracks.ts). Meters. */
export const TRACKS = {
  color: 0x8a7258,
  /** A row of points every so often along one, and those across it: how far out (1 its edge), how much of the dirt shows over the ground, and how light it is. */
  step: 1,
  across: [[-1.28, 0, 1], [-0.95, 0.75, 0.75], [-0.62, 1, 1], [-0.34, 0.95, 0.9], [0, 0.42, 0.75], [0.34, 0.95, 0.9], [0.62, 1, 1], [0.95, 0.75, 0.75], [1.28, 0, 1]] as [number, number, number][],
  /** From the road to a country house's door: between these distances, and on no slope over `steep`. */
  drive: { from: 4, far: 70, width: 2.1, steep: 0.3 },
  /** How far ahead of a clearing no tree stands. */
  view: 60,
  /** The sign where a track leaves the road: so far down it, so far out from its side, the board's sizes and its lower edge. */
  sign: { inside: 1.6, aside: 1.3, width: 1.9, height: 0.36, bottom: 1.35 },
};

/** The railway (props/railwaySite.ts, props/railway.ts). Meters; heights over the line's own, which is the streets' where they cross. */
export const RAILWAY = {
  /** What a car drives on along the line: its width. */
  width: 3.8,
  /** How much of the street's relief its stones and panels take. */
  relief: 0.4,
  bed: {
    step: 5,
    height: -0.02,
    /** Points across it, from its middle, and whether they are on the ground. */
    across: [[-2.7, true], [-1.6, false], [1.6, false], [2.7, true]] as [number, boolean][],
    /** Its picture's length along the line, and the stones' colors (rosier than they look, as all that is warm). */
    tile: 2.6,
    /** The moon on it, so it shows from the road. */
    moon: 0x4a5568,
    stones: ['#3f3b44', '#4e4851', '#312e36', '#5c545c', '#443e44'],
    sleeper: { every: 0.65, length: 2.5, width: 0.25, colors: ['#8f868c', '#857c83', '#978e93', '#8a8086'] },
  },
  /** The rails: half the distance between them, how wide, their top (flush with the panels), and how far they are more than a picture. */
  rail: { gauge: 0.75, width: 0.08, top: 0.155, color: 0x7d93ad, far: 60, tileSize: 48 },
  /** Its bridge over a river: the girders' distance from the middle, how far over and under the line they reach, their thickness and colors. */
  bridge: { aside: 2.6, over: 0.75, under: 1.1, thick: 0.1, color: 0x2c343e, rib: 0x434d59 },
  /**
   * The tunnel's mouths (props/portal.ts), set in the hills of `HILL` (gen/rails.ts): half the block's width, its height
   * and depth; the arch, half as wide as `arch`, straight up to `spring`; how far in the dark is, and the colors.
   */
  portal: { half: 5.2, high: 7.7, deep: 17, arch: 2.75, spring: 3.45, dark: 2.6, stone: 0x3a4049, pale: 0x59616c, soot: 0x0b0d11, black: 0x020306 },
  /** The masts: the farthest apart, how far from the middle of the line, and how far the wire may stray from it between two. */
  mast: { every: 46, off: 2.95, stray: 0.5, height: 7.1, thick: 0.17, color: 0x4d5762, glow: 0x10151c },
  /** The wires: the one the train touches, the one it hangs from and how much that sags, and the ones between both, every so often. */
  wire: { contact: 5.4, carrier: 6.7, sag: 0.75, hang: 7.5, color: 0x07090d },
  /** Where a street or a dirt track goes over: strips along the line, from and to so far from its middle, in their colors; and how far past the way's edges. Over the lane paint. */
  panel: {
    height: 0.145,
    street: { more: 1.1, strips: [[-1.5, -1.42, 0x6a7078], [-1.42, -0.81, 0x24282f], [-0.81, -0.62, 0x05070a], [-0.62, -0.02, 0x272b32], [-0.02, 0.02, 0x0b0d11], [0.02, 0.62, 0x24282f], [0.62, 0.81, 0x05070a], [0.81, 1.42, 0x272b32], [1.42, 1.5, 0x6a7078]] as [number, number, number][] },
    track: { more: 0.4, strips: [[-1.45, -1.14, 0x4a383b], [-1.12, -0.83, 0x55423f], [-0.83, -0.61, 0x070607], [-0.61, -0.31, 0x4d3a3d], [-0.29, 0, 0x584447], [0.02, 0.31, 0x493639], [0.33, 0.61, 0x524043], [0.61, 0.83, 0x070607], [0.83, 1.12, 0x4d3a3d], [1.14, 1.45, 0x564245]] as [number, number, number][] },
  },
  /** The crossed boards that warn of the line: how far back from it, how far from the way's side, how high their middle and how long. */
  warning: { back: 4.2, aside: 0.9, height: 2.5, size: 1.25, pale: 0xd8d0d4, red: 0xc01f2e, post: 0x4b525b, glow: 0x15151a },
};

/** The body of the Coast Line's trains (props/trainModel.ts): how many cars, their length and the gap between them, their sizes over the rails, how far the bogies are from the middle, how much the cab leans back, and the wire's height. */
const TRAIN_BODY = { count: 3, car: 20, gap: 0.9, width: 2.85, floor: 0.95, eaves: 3.35, roof: 3.78, bogie: 6.9, rake: 0.45, wire: 5.24 };

/** The trains, all one way: one every so many seconds, how fast (m/s) and how long. The line goes on in a tunnel from one end to the other. Meters. */
export const TRAINS = {
  every: 210,
  speed: 16,
  length: TRAIN_BODY.count * TRAIN_BODY.car + (TRAIN_BODY.count - 1) * TRAIN_BODY.gap,
  body: TRAIN_BODY,
  /** Drawn only this near. */
  far: 460,
  colors: { shell: 0x5b6674, under: 0x39424e, dark: 0x0e1116, metal: 0x68727e, glow: 0x0a0d12 },
  /** The paint of its sides and fronts, and what is lit inside, from the ceiling down; `bright`, how much, and `night`, how much the paint shows by itself. */
  picture: {
    base: '#7d8a9a', band: '#d9dfe6', stripe: '#b3202e', skirt: '#2a313b', seam: '#1b2028', glass: '#0b0f16',
    inside: ['#ffffff', '#dfeefa', '#b4cfe4', '#7f9cb6'], seat: 'rgba(120, 24, 36, 0.85)', people: ['#131a26', '#1d2433', '#26202b', '#0f1620'], sign: '#ff8c96', bright: 0.85, night: 0.26,
  },
  /** Its lamps: how far from the middle and how high, their colors, and how far ahead the light shows. */
  lamps: { aside: 0.92, height: 1.45, head: 0xf2f6ff, tail: 0xd01a28, glare: 3.4, beam: 16, beamGain: 1.6 },
  /** The windows' reflections on the wet road: so many to each side of a car. */
  spill: { each: 4, height: 2.4, color: 0xcfe6f6, gain: 0.55 },
  /** How far before its front the player is already moved aside. */
  push: 9,
  sound: { volume: 0.9, far: 190 },
};

/** The level crossings' barriers (props/railTraffic.ts, props/levelCrossings.ts), a half one for each way. Meters and seconds. */
export const GATES = {
  /** The lights blink for `warn` s before the train; after `lag` the barriers come down, in `lower`; they go up `clear` after its end, in `raise`. */
  warn: 17,
  lag: 3,
  lower: 5,
  clear: 1.5,
  raise: 4,
  /** Drawn, and heard, only this near. */
  far: 420,
  /** The arm: its height, how far it goes up (radians), its size, and the length of each stripe. */
  arm: { height: 1.02, up: 1.42, thick: 0.1, stripe: 0.62, pale: 0x9a949b, red: 0x9c1826, box: 0x39424d, glow: 0x12141a },
  /** The two lights under the crossed boards, how often they swap (s), and the small ones along the arm. */
  lights: { height: 1.72, apart: 0.36, radius: 0.13, blink: 0.55, on: 0xff2034, off: 0x140407, board: 0x0b0d12, glare: 1.5, small: 0.055, along: [0.35, 0.68, 0.97] },
  /** The white line where cars stop: how far before the barrier, and how wide. */
  line: { before: 1, width: 0.4, color: 0xaab4c0 },
  /** Cars keep this far from the line's middle past the crossing, and wait before it if there is no room there. */
  room: 3.2,
  /** Its bell: how loud beside it, and how far it is heard. */
  bell: { volume: 0.3, far: 130 },
};

/** A wooden pier (`PIERS.coves`). Meters. */
export interface PierSpec {
  /** From where the skeleton draws its start: how far inland it begins, and how far out it ends. */
  back: number;
  out: number;
  /** The walkway's width. */
  width: number;
  /** The platform at its end: how wide across the pier, and how long. */
  head: { width: number; length: number };
  /** The benches at its end: how far to a side each begins. */
  benches: number[];
  /** Whether the fishermen have their hut and crates on it. */
  fishing: boolean;
  /** On a cliff: a platform at the top, `from` its start, where the vehicles stay; stairs go down from it. */
  lookout?: { from: number; width: number; length: number };
}

/** The wooden piers (props/pierSite.ts, props/pier.ts), by the cove they are in; a pier without an entry here is still drawn as a footbridge. Meters. */
export const PIERS = {
  coves: {
    // the fishermen's: the longest
    'West Cove': { back: 0, out: 90, width: 3.2, head: { width: 12, length: 8 }, benches: [0.6, 3.2], fishing: true },
    // for a walk from the beach
    'South Cove': { back: 0, out: 46, width: 3, head: { width: 10, length: 6 }, benches: [-4.6, -2.4, 0.6, 2.8], fishing: false },
    // a lookout on the cliff, and a landing at its foot
    'North Cove': { back: 5.5, out: 51, width: 2.6, head: { width: 8, length: 6 }, benches: [1], fishing: false, lookout: { from: 1.5, width: 7.4, length: 8 } },
  } as Record<string, PierSpec>,
  /** The deck's height over the water; from the street it comes down to it at this grade. */
  deck: 1.35,
  grade: 0.15,
  /** Stairs: how steep, and a landing `landing` m long every `flight` m down. */
  stairs: { grade: 0.8, flight: 5.6, landing: 1.6 },
  /** The longest boat moored along a pier with no fishermen. */
  small: 7,
  /** The posts at the entrance leave this much between them: the motorcycle passes, the car does not. */
  gate: { at: 1.2, gap: 1.5, post: 0.11 },
  /** Between the posts that hold the ropes, and how high they are. */
  posts: { every: 3.8, high: 0.95 },
  /** A lantern every so many posts, one side and the other; how high; their light (rosier than it looks, as the garage's lamp). */
  lanterns: { every: 3, high: 2.25, light: [1, 0.62, 0.68] as [number, number, number], glow: 0xff9ca4, size: 0.8 },
  /** The night's own light on the wood. */
  night: [0.26, 0.31, 0.44] as [number, number, number],
  /** The fishermen's hut on the platform: from the pier's middle to its side, from the platform's near edge, and its sizes. */
  hut: { side: -3.9, from: 2, width: 3.2, depth: 3, height: 2.3 },
  /** The crates, on the other side: their middle and half their sizes. */
  crates: { side: 4.5, from: 1.6, half: [1, 0.9] as [number, number] },
};

/**
 * The big map (ui/bigmap.ts): margin around the city's streets (m), padding in the window (px), how
 * near a name the pointer must be (px), and how far from a click (m) or a place (m) a street may be.
 */
/**
 * Which trees grow where in a generated city (gen/fill.ts), as shares of each species (TreeKind:
 * 0 jacaranda, 1 fan palm, 2 plane, 3 conifer, 4 generic, 5 black pine, 6 coconut palm, 7 cherry,
 * 8 bamboo, 9 zelkova): near the sea (within `coast` m), in the
 * woods, and along the streets of each kind of district. Street trees are one species per block.
 */
export const BIOMES = {
  coast: 160,
  seaside: [0, 0.35, 0, 0, 0.05, 0.25, 0.35, 0, 0, 0],
  woods: [0, 0, 0, 0.55, 0.2, 0.15, 0, 0, 0, 0.1],
  streets: {
    downtown: [0, 0, 0.5, 0, 0.1, 0, 0, 0, 0, 0.4],
    residential: [0.15, 0, 0.3, 0, 0.2, 0, 0, 0.15, 0, 0.2],
    /** a district named here gets its own mix: the hot-spring town blossoms, among bamboo */
    'Hot Springs': [0.3, 0, 0, 0, 0, 0, 0, 0.45, 0.25, 0],
  } as Record<string, number[]>,
  /** Palms along the inland edge of each beach, every `beachPalms` meters. */
  beachPalms: 11,
};

export const BIGMAP = {
  margin: 150,
  padding: 24,
  pickRadius: 26,
  clickReach: 120,
  placeReach: 400,
  /** The avenues' names: the letters' size and the space between them, px. */
  avenues: { size: 11, spacing: 0.6 },
  colors: {
    land: '#141a24',
    water: '#123a6b',
    park: '#163a2c',
    beach: '#8c7a52',
    street: '#3a4a60',
    main: '#9fb3cc',
    avenue: '#c3d3e8',
    pier: '#b08a60',
    track: '#8f7a68',
    rail: '#ff7a86',
    sleeper: '#141a24',
    label: '#e8f2ff',
    landmark: '#9fe0b0',
    cove: '#5ad8ff',
    hover: '#ffd23a',
    halo: 'rgba(6, 10, 18, 0.9)',
    car: '#ff4a5e',
  },
};

/** The neon district's own lights (Phase C.5): word signs and garlands. */
export const NEON = {
  /** Signs are lit at this fraction of their palette color (brighter than shop signs: they are the district's light). */
  brightness: 0.9,
  /** Atlas cell size in pixels: blades (word top to bottom) and roof panels. */
  cell: { blade: [96, 384] as [number, number], roof: [512, 128] as [number, number] },
  /** Panel color behind the letters (tinted by the sign's color, so it stays dark). */
  panel: '#15121c',
  /** Bulbs every `spacing` m, the middle `sag` m below the ends; points `size` m wide. */
  garland: { spacing: 0.8, sag: 0.6, size: 0.5, warm: 0xffc070, wire: 0x0b0b10 },
};

/** What the water and the glass towers mirror (scene/nightMirror.ts): two small pictures of the night, made at load. */
export const MIRROR = {
  /** Columns round the horizon in the picture of its lights, and columns and rows in the one of towers. */
  columns: 2048,
  towers: [512, 64] as [number, number],
  /**
   * The water: how much sky it mirrors at a glance and looked straight down on; how strong the lights of the horizon
   * lie on it, and how fast they fade as the look goes down (per sine of the angle); and how much the waves break them.
   */
  water: { glance: 0.85, down: 0.05, lights: 0.5, reach: 14, waves: 0.8 },
  /** Glass: how much it mirrors head-on and at a glance, how bright the towers opposite look in it, and how unevenly its panes hang, radians. */
  glass: { front: 0.25, glance: 1, towers: 0.9, tilt: 0.035 },
};

export const DISTANCE = {
  /** Far city lights: candidates scattered on a ring around the camera, kept mostly to the west. */
  lights: { candidates: 7000, ring: [950, 1250] as [number, number], eastShare: 0.12, maxHeight: 55 },
  /** The Andes to the east: a ridge on a ring of this radius, between these angles from due east. */
  /** The ranges to the east, the nearer one last: where they go round the horizon, up to what height the haze thins out (m), and each one's distance, height, shape and the color of its crest. */
  mountains: {
    from: -1.35,
    to: 1.35,
    steps: 220,
    snowLine: 150,
    haze: 110,
    ranges: [
      { radius: 1290, height: 0.95, shift: 4.2, crest: [0.062, 0.08, 0.138] as [number, number, number] },
      { radius: 1200, height: 0.62, shift: 1, crest: [0.044, 0.057, 0.098] as [number, number, number] },
    ],
  },
};

export const DRIVE = {
  /** On slopes (docs/design.md §4.6): how fast the seat and the look-ahead follow the road (per second), a height jump taken at once (m), and the share of gravity along the slope the car feels. */
  rideSeat: 14,
  rideLook: 5,
  /** The point looked at is never higher or lower than this grade from the seat (past a deck's edge it would be the ground, or a deck below). */
  rideLookGrade: 0.15,
  rideJump: 4,
  gravity: 0.5,
  /** Ground steeper than this (rise over run) stops the car off the road: over the banks the generator makes (`RELIEF.embankment`, 0.5), so only cliffs do. */
  steep: 0.6,
  /** km/h when a road has no maxspeed. */
  defaultLimit: 50,
  /** Max body roll in curves, radians. */
  maxRoll: 0.05,
};

/** Driving (Phase D). Speeds in m/s, accelerations in m/s². */
export const CAR = {
  /** Top speed forward (about 120 km/h) and in reverse. */
  topSpeed: 120 / 3.6,
  reverseSpeed: 5,
  accel: 2.2,
  reverseAccel: 2,
  brake: 8,
  /** Rolling resistance and air drag when no pedal is pressed. */
  coast: 0.35,
  drag: 0.00015,
  /**
   * Above the speed limit the throttle pulls only this share as hard: holding ↑ reaches the
   * limit and then creeps past it slowly, so you can cruise at the limit without tapping.
   */
  overLimitAccel: 0.15,
  /** Holding ↓ goes from `brakeStart` to full brake in `brakeRamp` seconds, so braking is not abrupt. */
  brakeStart: 0.5,
  brakeRamp: 1,
  /** Distance between axles (turning circle) and the front-wheel angle at standstill, radians. */
  wheelbase: 2.7,
  maxWheelAngle: 0.55,
  /** The wheel angle shrinks with speed: maxWheelAngle / (1 + speed / steerFade). */
  steerFade: 14,
  /** How fast the front wheels turn towards the input, radians per second. */
  steerRate: 1.4,
  /** Grip: the most sideways acceleration the tires take; beyond it the car turns less (understeer). */
  maxLateral: 7,
  /** The body for collisions (Phase D.5), meters: three circles as wide as the car along its length. */
  length: 4.4,
  width: 1.8,
  /** A touch within 15° × grazeSteps of the motion slides along the obstacle, keeping this much speed per second. */
  grazeSteps: 2,
  grazeFriction: 0.5,
  /** A real hit stops the car and bounces it back at this share of its speed, at most maxRebound m/s. */
  rebound: 0.15,
  maxRebound: 1.5,
  /** Radius of the round obstacles: tree trunks, and signal, lamp and sign poles, meters. */
  trunkRadius: 0.35,
  poleRadius: 0.15,
  /** On a hit the camera nods forward by up to `jolt` radians (at `joltSpeed` m/s or more) and settles back. */
  jolt: 0.06,
  joltSpeed: 8,
  joltFade: 6,
  /** The driver sits this far left of the car's center line, meters. */
  seatOffset: 0.35,
  /** A street counts as "the one under the car" within this distance, meters. */
  roadSearch: 15,
};

/** How a vehicle drives and what it hits: the car's numbers, or others in their place. */
export type Handling = typeof CAR;

/**
 * The motorcycle (drive/motorcycle.ts): a light naked bike of our own. Same units as `CAR`, and the
 * car's numbers where it says nothing.
 */
export const MOTORCYCLE = {
  ...CAR,
  topSpeed: 150 / 3.6,
  /** Backwards the rider pushes it with the feet. */
  reverseSpeed: 1.2,
  reverseAccel: 1,
  accel: 3.4,
  /** The engine holds it back more than a car's with the throttle closed. */
  coast: 0.6,
  wheelbase: 1.42,
  maxWheelAngle: 0.5,
  length: 2.1,
  width: 0.8,
  seatOffset: 0,
  maxLateral: 8.5,
  lean: {
    /**
     * The lean that goes with `maxLateral`, radians (24°). A real motorcycle would need 41°: on a
     * screen, with no push to feel, that looks like far too much lean for the turn.
     */
    full: 0.42,
    /** How fast it falls into a lean and picks itself up again (rad/s of a critically damped spring). */
    rate: 5.5,
    /** Under `from` m/s the handlebars steer it; from `to` m/s on, the lean does; in between, both. */
    from: 2,
    to: 6,
    /** Share of the lean the rider's head takes: the horizon tilts by it, and the bike by the rest on the screen. */
    head: 0.5,
    /** The rider looks into the bend: radians per radian of lean. */
    look: 0.3,
  },
};

export type VehicleName = 'car' | 'motorcycle';

/** What the player can drive: how it handles, where the eyes are (meters over the road; `CAMERA`), its headlights (`HEADLIGHTS`) and how much it dips when it brakes. */
export interface VehicleSpec {
  handling: Handling;
  eyeHeight: number;
  lookHeight: number;
  /** From its middle to the headlights, each lamp's distance from its middle line, and their strength. */
  lamps: { nose: number; side: number; gain: number };
  /** Camera pitch per m/s² of speeding up or braking, radians. */
  dip: number;
}

/** Strength of one car headlight on the road (linear). */
const LAMP_GAIN = 0.13;

export const VEHICLES: Record<VehicleName, VehicleSpec> = {
  car: { handling: CAR, eyeHeight: CAMERA.eyeHeight, lookHeight: CAMERA.lookHeight, lamps: { nose: 2.2, side: 0.65, gain: LAMP_GAIN }, dip: 0 },
  // one round lamp: both beams in the same place
  motorcycle: { handling: MOTORCYCLE, eyeHeight: 1.45, lookHeight: -0.55, lamps: { nose: 0.9, side: 0, gain: LAMP_GAIN * 0.8 }, dip: 0.0035 },
};

/** How an engine revs (drive/engine.ts). */
export interface EngineSpec {
  /** Turns a minute standing still, and the most it takes. */
  idle: number;
  limit: number;
  /** What each gear does at 1,000 rpm, km/h. */
  gears: number[];
  /** It changes up at the first barely pulling and at the second flat out, and down below `down`, rpm. */
  up: [number, number];
  down: number;
  /** How far over idle the clutch slips to set off, rpm. */
  slip: number;
  /** Seconds a gear change takes, the engine takes to follow, and it flares up when it starts. */
  shift: number;
  inertia: number;
  start: number;
}

export const ENGINES: Record<VehicleName, EngineSpec> = {
  car: { idle: 850, limit: 6000, gears: [8, 14.5, 21.5, 29, 37], up: [2300, 4000], down: 1350, slip: 1000, shift: 0.32, inertia: 0.16, start: 0.7 },
  motorcycle: { idle: 1050, limit: 7000, gears: [10, 15.5, 20.5, 25.5, 30, 34], up: [2700, 4800], down: 1700, slip: 1300, shift: 0.16, inertia: 0.09, start: 0.6 },
};

/** A train going by: how many cars to a loop, the seconds each takes, its wheels over a joint (when, how strong), and how loud the rumble is; and the notes of a knock: Hz, seconds to die away, strength. */
export interface TrainVoice {
  cars: number;
  beat: number;
  joints: [number, number][];
  rumble: number;
  knock: [number, number, number][];
}

/** A bell: a strike every `every` s, `strikes` to a loop, and its notes: Hz, seconds to die away, strength. */
export interface BellVoice {
  every: number;
  strikes: number;
  notes: [number, number, number][];
}

/** What an engine sounds like (sound/loops.ts). */
export interface EngineVoice {
  /** The crank's angles at which a cylinder fires, of the 720° of a cycle, and how strong each cylinder is. */
  fires: number[];
  cylinders: number[];
  /** How much one firing differs from the next, 0–1, and the hiss of the gas. */
  uneven: number;
  hiss: number;
  /** The notes the exhaust rings at: hertz, seconds to fade, strength. */
  pipe: [number, number, number][];
}

/**
 * The sound (sound/engineSound.ts): how loud it all is; and, per vehicle, its voice, the speeds its two loops
 * are made at (rpm), the muffler's cutoff coasting and flat out (hertz), how loud it is idling and pulling,
 * and the wind at top speed.
 */
export const SOUND = {
  volume: 0.55,
  /** The train: at 16 m/s a car of 21 m takes 1.3 s. */
  train: { cars: 3, beat: 1.306, joints: [[0, 1], [0.13, 0.85], [0.86, 0.95], [0.99, 0.8]], rumble: 2.2, knock: [[74, 0.05, 0.9], [131, 0.03, 0.5], [420, 0.012, 0.25]] } as TrainVoice,
  /** The level crossings' bell: a strike every so many seconds, and its notes (Hz, how long each lasts, how strong). */
  bell: { every: 0.44, strikes: 8, notes: [[690, 0.3, 1], [1015, 0.2, 0.5], [1730, 0.1, 0.28], [2480, 0.05, 0.12]] } as BellVoice,
  vehicles: {
    // an old four-cylinder, heard from inside: even, and muffled
    car: {
      voice: { fires: [0, 180, 360, 540], cylinders: [1, 0.86, 0.95, 0.9], uneven: 0.16, hiss: 0.25, pipe: [[72, 0.028, 1], [128, 0.018, 0.65], [236, 0.01, 0.35], [410, 0.006, 0.14]] },
      layers: [1300, 3200],
      muffled: 210,
      open: 900,
      idle: 0.34,
      pull: 0.85,
      wind: 0.5,
      // what is heard of the world outside
      outside: 0.6,
    },
    // a big parallel twin with its cranks at 270°: it fires unevenly, like a V-twin, a gallop at low speed
    motorcycle: {
      voice: { fires: [0, 270], cylinders: [1, 0.88], uneven: 0.2, hiss: 0.55, pipe: [[62, 0.034, 1], [104, 0.024, 0.8], [188, 0.014, 0.55], [345, 0.008, 0.34], [720, 0.0045, 0.16]] },
      layers: [1500, 3900],
      muffled: 480,
      open: 2900,
      idle: 0.42,
      pull: 1,
      wind: 0.85,
      outside: 1,
    },
  } as Record<VehicleName, { voice: EngineVoice; layers: [number, number]; muffled: number; open: number; idle: number; pull: number; wind: number; outside: number }>,
};

/** The motorcycle's clock and mirrors (cockpit/motorcycleModel.ts). */
export const HANDLEBARS = {
  /** The clock's needle at zero and at full scale, degrees clockwise from straight up. */
  speedo: { maxKmh: 180, from: -130, to: 130 },
  /** Bar-end mirrors, each a picture 120 pixels square: vanishing point, projection scale and number of lights. */
  mirror: { vanish: [60, 56] as [number, number], focal: 90, count: 28, bright: 26 },
};

/** The car's cabin (cockpit/cabinModel.ts). */
export const COCKPIT = {
  /** Gauges: the needle's angle at zero and at full scale, degrees clockwise from straight up. */
  speedo: { maxKmh: 140, from: -123, to: 98 },
  tacho: { from: -123, to: 123 },
  /** Steering wheel angle = road curvature ahead × gain, clamped (radians). */
  steerGain: 3.2,
  maxSteer: 1.1,
  /** How fast the wheel follows its target (per second). */
  steerSmoothing: 3,
  /** Mirror reflections: vanishing point (frame pixels), projection scale and number of lights. */
  rearMirror: { vanish: [949, 168] as [number, number], focal: 32, count: 26 },
  sideMirror: { vanish: [182, 432] as [number, number], focal: 26, count: 18 },
};

export const MINIMAP = {
  /** Meters from the car to the edge of the round map. */
  radius: 200,
  /** Redraw interval, ms. */
  redrawMs: 66,
  colors: {
    bgCenter: '#0a2c44',
    bgEdge: '#061a2e',
    park: '#0e4a3e',
    water: '#0d4f94',
    road: '#2c6f94',
    mainRoad: '#58a8cc',
    track: '#a8887a',
    rail: '#ff7a86',
    car: '#ffffff',
  },
};
