import type { StatueKind } from '../types';
import type { P } from './geom';

// The hand-drawn part of our own city: data/<city>/skeleton.geojson (docs/design.md §4.5).

/** Meters per degree around (0, 0), as in the skeleton's note. */
const MX = 111320;
const MZ = 110574;

export type DistrictKind = 'downtown' | 'neon' | 'residential' | 'harbor' | 'park';
export type RoadKind = 'ring' | 'coastal' | 'expressway' | 'avenue' | 'mountain';

export interface District {
  kind: DistrictKind;
  name: string;
  /** Outer ring, open (no repeated first point). */
  ring: P[];
  /** Street grid angle, degrees clockwise from east. */
  grid?: number;
  /** Size of its blocks against the usual ones of its kind (1 when absent): under 1 for a village. */
  blocks?: number;
}

/** An elevated road with no street under it (a skyway): it leaves the street network altogether and meets it only at its ends. */
export const isSky = (r: SkeletonRoad) => r.elevated && !r.under;

export interface SkeletonRoad {
  kind: RoadKind;
  name: string;
  pts: P[];
  lanes: number;
  oneway: boolean;
  maxspeed: number;
  elevated: boolean;
  /** An elevated road's deck height over the ground, meters (`DECK.height` when absent). */
  deck?: number;
  /** The street at grade under an elevated road (its name). */
  under?: string;
  /** A roundabout (a closed one-way ring): its junctions get no signals or crossings. */
  roundabout?: boolean;
  /** A roundabout's statue, in the middle of its island. */
  statue?: StatueKind;
  /** Interchanges along an elevated road: how many, each with four ramps to an avenue meeting the street under it. */
  ramps?: number;
  /** A bridge over the sea arches to this height over the water at its middle, meters. */
  clearance?: number;
  /** A cable-stayed bridge: towers per stretch over the sea. */
  towers?: number;
}

/** A crest (a closed one is a crater rim): an altitude per point, falling off to both sides over `width` meters. */
export interface Ridge {
  name: string;
  pts: P[];
  alt: number[];
  width: number;
}

/** A cone: `height` at the point, falling to the plain at `radius` meters. */
export interface Peak {
  name: string;
  p: P;
  height: number;
  radius: number;
}

/** Ground held at `height` inside the outline (a crater floor), blending into its surroundings. */
export interface Plateau {
  name: string;
  ring: P[];
  height: number;
}

/** The relief (docs/design.md §4.6). Empty: a flat city. */
export interface Relief {
  ridges: Ridge[];
  peaks: Peak[];
  plateaus: Plateau[];
}

export interface Skeleton {
  name: string;
  /** Water: the sea's rings (outer first, then the land it surrounds) and lakes. */
  sea: P[][];
  lakes: P[][];
  lakeNames: string[];
  /** Each lake's water level in meters (0 without relief). */
  lakeLevels: number[];
  relief: Relief;
  rivers: { name: string; pts: P[]; width: number }[];
  districts: District[];
  roads: SkeletonRoad[];
  rails: { name: string; pts: P[] }[];
  /** Beaches: a line along the coast, snapped to it, `width` meters of sand inland. */
  beaches: { name: string; pts: P[]; width: number }[];
  /** Piers: a line from the shore out over the water (a walkway on piles, boats moored along it). */
  piers: { name: string; pts: P[]; width: number }[];
  /** Dirt tracks: a line from a road to a place off the streets, with a round clearing of this radius at its end (0: none). */
  tracks: { name: string; pts: P[]; width: number; clearing: number }[];
  /** Where the game starts: a line from where the car stands towards where it faces; the welcome sign stands `sign` meters ahead, on the `side` of the road. */
  start?: { pts: P[]; sign: number; side: 'left' | 'right'; on?: string };
}

interface Feature {
  properties: Record<string, unknown>;
  geometry: { type: string; coordinates: unknown };
}

const toMeters = (c: number[][]): P[] => c.map(([lon, lat]): P => [lon * MX, -lat * MZ]);
/** GeoJSON rings repeat the first point at the end; drop it. */
const open = (r: P[]): P[] => (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r);

const DISTRICTS = new Set(['downtown', 'neon', 'residential', 'harbor', 'park']);
const ROADS = new Set(['ring', 'coastal', 'expressway', 'avenue', 'mountain']);

/** Reads a skeleton GeoJSON (already parsed) into meters. Unknown kinds are an error. */
export function parseSkeleton(json: { properties?: { name?: string }; features: Feature[] }): Skeleton {
  const sk: Skeleton = { name: json.properties?.name ?? 'city', sea: [], lakes: [], lakeNames: [], lakeLevels: [], relief: { ridges: [], peaks: [], plateaus: [] }, rivers: [], districts: [], roads: [], rails: [], beaches: [], piers: [], tracks: [] };
  for (const f of json.features) {
    const p = f.properties;
    const kind = String(p.kind);
    const name = String(p.name ?? '');
    if (f.geometry.type === 'Polygon') {
      const rings = (f.geometry.coordinates as number[][][]).map((r) => open(toMeters(r)));
      if (kind === 'sea') sk.sea = rings;
      else if (kind === 'lake') {
        sk.lakes.push(rings[0]);
        sk.lakeNames.push(name);
        sk.lakeLevels.push(Number(p.level ?? 0));
      } else if (kind === 'plateau') sk.relief.plateaus.push({ name, ring: rings[0], height: Number(p.height ?? 0) });
      else if (DISTRICTS.has(kind))
        sk.districts.push({ kind: kind as DistrictKind, name, ring: rings[0], grid: typeof p.grid === 'number' ? p.grid : undefined, ...(p.blocks !== undefined ? { blocks: Number(p.blocks) } : {}) });
      else throw new Error(`skeleton: unknown polygon kind "${kind}" (${name})`);
    } else if (f.geometry.type === 'Point') {
      // an altitude is the third coordinate, as GeoJSON allows
      const c = f.geometry.coordinates as number[];
      if (kind === 'peak') sk.relief.peaks.push({ name, p: toMeters([c])[0], height: Number(c[2] ?? 0), radius: Number(p.radius ?? 500) });
      else throw new Error(`skeleton: unknown point kind "${kind}" (${name})`);
    } else if (f.geometry.type === 'LineString') {
      const coords = f.geometry.coordinates as number[][];
      const pts = toMeters(coords);
      if (kind === 'ridge') sk.relief.ridges.push({ name, pts, alt: coords.map((c) => Number(c[2] ?? 0)), width: Number(p.width ?? 300) });
      else if (kind === 'river') sk.rivers.push({ name, pts, width: Number(p.width ?? 20) });
      else if (kind === 'rail') sk.rails.push({ name, pts });
      else if (kind === 'beach') sk.beaches.push({ name, pts, width: Number(p.width ?? 30) });
      else if (kind === 'pier') sk.piers.push({ name, pts, width: Number(p.width ?? 3) });
      else if (kind === 'track') sk.tracks.push({ name, pts, width: Number(p.width ?? 3), clearing: Number(p.clearing ?? 0) });
      else if (kind === 'start') sk.start = { pts, sign: Number(p.sign ?? 150), side: p.side === 'left' ? 'left' : 'right', ...(p.on ? { on: String(p.on) } : {}) };
      else if (ROADS.has(kind)) {
        if (p.statue !== undefined && p.statue !== 'dinosaur') throw new Error(`skeleton: unknown statue "${String(p.statue)}" (${name})`);
        sk.roads.push({
          kind: kind as RoadKind,
          name,
          pts,
          lanes: Number(p.lanes ?? 2),
          oneway: p.oneway === true,
          maxspeed: Number(p.maxspeed ?? 50),
          elevated: p.elevated === true,
          ...(p.deck !== undefined ? { deck: Number(p.deck) } : {}),
          ...(p.under !== undefined ? { under: String(p.under) } : {}),
          ...(p.ramps !== undefined ? { ramps: Number(p.ramps) } : {}),
          ...(p.roundabout === true ? { roundabout: true } : {}),
          ...(p.statue === 'dinosaur' ? { statue: 'dinosaur' as const } : {}),
          ...(p.clearance !== undefined ? { clearance: Number(p.clearance) } : {}),
          ...(p.towers !== undefined ? { towers: Number(p.towers) } : {}),
        });
      } else throw new Error(`skeleton: unknown line kind "${kind}" (${name})`);
    }
  }
  return sk;
}
