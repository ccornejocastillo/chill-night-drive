// Visual parameters in one place (docs/design.md §5.1). Tweak the look here, not in the systems.

export const RENDER = {
  /** Max device pixel ratio; higher costs a lot of GPU for little gain. */
  maxPixelRatio: 2,
  /** Narrower windows than this aspect ratio get a 16:9 letterbox. */
  minAspect: 1.3,
};

/**
 * The cockpit illustration's frame, in its own pixels. The 3D camera uses the same frame and both
 * are cropped from the bottom-center the same way, so the street always shows through the windshield.
 */
export const FRAME = { width: 1376, height: 768 };

export const CAMERA = {
  fov: 70,
  near: 0.3,
  far: 1400,
  /** Driver's eye height above the road, in meters. */
  eyeHeight: 1.15,
};

export const SKY = {
  radius: 1300,
  /** Linear RGB. Horizon is lighter, zenith darker; a faint amber city glow sits on the horizon. */
  horizon: [0.10, 0.12, 0.20],
  zenith: [0.025, 0.035, 0.08],
  glow: [0.07, 0.045, 0.02],
};

export const FOG = { color: 0x182238, density: 0.0065 };

export const LIGHTS = {
  hemisphere: { sky: 0x4a5c94, ground: 0x06080e, intensity: 0.5 },
  moon: { color: 0x9fc8ff, intensity: 0.3, position: [-200, 300, 100] as const },
};

export const GROUND = { color: 0x05080f, size: 6000 };

export const BLOOM = { strength: 0.7, radius: 0.5, threshold: 0.7 };

export const GRADE = {
  exposure: 1.45,
  /** Strength of the film grain (0 = off). */
  grain: 0.022,
  /** How much the corners darken (0 = off). */
  vignette: 0.25,
};

export const BUILDINGS = {
  /** Per kind: 0 house, 1 apartments, 2 office/commercial, 3 civic. Emissive drives how bright windows glow. */
  kinds: [
    { color: 0x120d12, emissive: 2.2, roughness: 0.9 },
    { color: 0x090d16, emissive: 2.4, roughness: 0.85 },
    { color: 0x071224, emissive: 2.0, roughness: 0.35 },
    { color: 0x161014, emissive: 2.0, roughness: 0.9 },
  ],
  crownMinHeight: 35,
  crownColor: 0x6fd8ff,
  beaconMinHeight: 55,
  beaconColor: 0xff2a3d,
};

export const ROADS = {
  /** Road surface height above the ground, in meters. */
  height: 0.07,
  asphalt: 0x0a0f18,
  white: 0xc9d6e4,
  yellow: 0xe6c75a,
};

export const STREETSCAPE = {
  /** Sidewalks: a slab this high over the ground, with a light curb. Narrow OSM sidewalks are widened to `minWidth`. */
  sidewalk: { height: 0.15, minWidth: 2.4, color: 0x141a26, curb: 0x2c3446, curbGlow: 0x0c101a },
  /** Footpaths and pedestrian streets, flush with the ground. */
  footpath: { height: 0.055, color: 0x10151f },
  /** Parks by OSM kind (0 plaza, 1 park/garden, 2 forest/pitch), slightly emissive so they read at night. */
  parks: { height: 0.03, colors: [0x061510, 0x081c13, 0x0a2818], glow: 0.35 },
  beach: { color: 0x3a3022, emissive: 0x1a140c },
  water: { height: 0.045, color: 0x081a36, emissive: 0x0a1c3c },
};

export const CHANNELS = {
  /** Mask that cuts the channels out of the ground: 2 m per pixel over ±`extent` meters. */
  maskSize: 2048,
  extent: 2048,
  /** The hole is this much narrower than the channel, so the ground edge hides the top of the walls. */
  holeInset: 2.4,
  /** Water sits this far above the channel floor (`depth` from city.json). */
  waterAboveFloor: 0.6,
  wall: 0x10141f,
  wallGlow: 0x060810,
  /** Light line where the walls meet the water. */
  waterLine: 0x2f8fd0,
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
   * Atlas `trees.webp` (2560×512), one painted tree per species, indexed by TreeKind:
   * 0 jacaranda, 1 palm, 2 London plane, 3 conifer, 4 generic. u0–u1 is the tree's column, v1 the
   * top of its crown (the trunk base sits at v = 0), height its typical height in meters.
   */
  atlas: [
    { u0: 0.0074, u1: 0.1922, v1: 0.9844, height: 8 },
    { u0: 0.2676, u1: 0.332, v1: 0.9805, height: 12 },
    { u0: 0.423, u1: 0.5762, v1: 0.9844, height: 12.5 },
    { u0: 0.6473, u1: 0.7527, v1: 0.9824, height: 11 },
    { u0: 0.8199, u1: 0.9801, v1: 0.9844, height: 7.5 },
  ],
  atlasAspect: 2560 / 512,
  /** Each tree is scaled by a random factor in this range, and tinted slightly lighter or darker. */
  scale: [0.75, 1.25] as [number, number],
  tint: [0.85, 1.15] as [number, number],
  /** A trunk that lands on a carriageway or a channel is moved up to this far, or dropped. */
  maxShift: 4.5,
  /** Road mask: carriageways widened by this margin, in meters. */
  roadMargin: 0.6,
};

export const DRIVE = {
  /** km/h when a road has no maxspeed. */
  defaultLimit: 50,
  /** m/s² */
  accel: 1.6,
  brake: 3.2,
  /** Never slower than this in curves, m/s. */
  minSpeed: 4,
  /** How much a bend lowers the target speed (m/s per radian). */
  curveBrake: 38,
  /** Max body roll in curves, radians. */
  maxRoll: 0.05,
  /** Build the next route when this many meters are left, so the switch is seamless. */
  chainBeforeEnd: 400,
  /** Fallback if no next route is found: fade to black this many meters before the end and start over. */
  fadeBeforeEnd: 25,
};

export const COCKPIT = {
  /** Gauge centers in the 1376×768 cockpit frame. */
  speedo: { x: 416, y: 562, maxKmh: 120 },
  tacho: { x: 573, y: 565 },
  /** Needle sweep: from -125° (zero) to +125° (full scale). */
  needleSweep: 250,
  /** Steering wheel angle = road curvature ahead × gain, clamped (radians). */
  steerGain: 3.2,
  maxSteer: 1.1,
  /** How fast the wheel and needles follow their targets (per second). */
  steerSmoothing: 3,
  /** Mirror reflections: vanishing point (frame pixels), projection scale and number of lights. */
  rearMirror: { vanish: [906, 194] as [number, number], focal: 34, count: 26 },
  sideMirror: { vanish: [176, 452] as [number, number], focal: 26, count: 18 },
};

export const SCREEN = {
  /** The painted touchscreen in the 1376×768 cockpit frame; the HTML screen is laid over it. */
  frame: { x: 716, y: 536, width: 251, height: 194 },
  /** Map scale (screen units per meter) and where the car sits (fraction of the map height). */
  scale: 0.5,
  carY: 0.7,
  /** Redraw interval for the map, ms. */
  redrawMs: 66,
  colors: {
    bgTop: '#0a2c44',
    bgBottom: '#061a2e',
    park: '#0e4a3e',
    water: '#0d4f94',
    road: '#2c6f94',
    mainRoad: '#58a8cc',
    route: '#ffd23a',
    car: '#ffffff',
  },
};
