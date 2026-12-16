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
}

export interface SkeletonRoad {
  kind: RoadKind;
  name: string;
  pts: P[];
  lanes: number;
  oneway: boolean;
  maxspeed: number;
  elevated: boolean;
}

export interface Skeleton {
  name: string;
  /** Water: the sea's rings (outer first, then the land it surrounds) and lakes. */
  sea: P[][];
  lakes: P[][];
  lakeNames: string[];
  rivers: { name: string; pts: P[]; width: number }[];
  districts: District[];
  roads: SkeletonRoad[];
  rails: { name: string; pts: P[] }[];
  /** Beaches: a line along the coast, snapped to it, `width` meters of sand inland. */
  beaches: { name: string; pts: P[]; width: number }[];
  /** Piers: a line from the shore out over the water (a walkway on piles, boats moored along it). */
  piers: { name: string; pts: P[]; width: number }[];
}

interface Feature {
  properties: Record<string, unknown>;
  geometry: { type: string; coordinates: unknown };
}

const toMeters = (c: [number, number][]): P[] => c.map(([lon, lat]): P => [lon * MX, -lat * MZ]);
/** GeoJSON rings repeat the first point at the end; drop it. */
const open = (r: P[]): P[] => (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r);

const DISTRICTS = new Set(['downtown', 'neon', 'residential', 'harbor', 'park']);
const ROADS = new Set(['ring', 'coastal', 'expressway', 'avenue', 'mountain']);

/** Reads a skeleton GeoJSON (already parsed) into meters. Unknown kinds are an error. */
export function parseSkeleton(json: { properties?: { name?: string }; features: Feature[] }): Skeleton {
  const sk: Skeleton = { name: json.properties?.name ?? 'city', sea: [], lakes: [], lakeNames: [], rivers: [], districts: [], roads: [], rails: [], beaches: [], piers: [] };
  for (const f of json.features) {
    const p = f.properties;
    const kind = String(p.kind);
    const name = String(p.name ?? '');
    if (f.geometry.type === 'Polygon') {
      const rings = (f.geometry.coordinates as [number, number][][]).map((r) => open(toMeters(r)));
      if (kind === 'sea') sk.sea = rings;
      else if (kind === 'lake') {
        sk.lakes.push(rings[0]);
        sk.lakeNames.push(name);
      }
      else if (DISTRICTS.has(kind))
        sk.districts.push({ kind: kind as DistrictKind, name, ring: rings[0], grid: typeof p.grid === 'number' ? p.grid : undefined });
      else throw new Error(`skeleton: unknown polygon kind "${kind}" (${name})`);
    } else if (f.geometry.type === 'LineString') {
      const pts = toMeters(f.geometry.coordinates as [number, number][]);
      if (kind === 'river') sk.rivers.push({ name, pts, width: Number(p.width ?? 20) });
      else if (kind === 'rail') sk.rails.push({ name, pts });
      else if (kind === 'beach') sk.beaches.push({ name, pts, width: Number(p.width ?? 30) });
      else if (kind === 'pier') sk.piers.push({ name, pts, width: Number(p.width ?? 3) });
      else if (ROADS.has(kind))
        sk.roads.push({
          kind: kind as RoadKind,
          name,
          pts,
          lanes: Number(p.lanes ?? 2),
          oneway: p.oneway === true,
          maxspeed: Number(p.maxspeed ?? 50),
          elevated: p.elevated === true,
        });
      else throw new Error(`skeleton: unknown line kind "${kind}" (${name})`);
    }
  }
  return sk;
}
