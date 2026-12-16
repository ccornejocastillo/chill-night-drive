import { seeded } from '../props/random';
import type { CityData, Road, River } from '../types';
import { fill, SIDEWALK, type Street } from './fill';
import { dist, inPolygon, lerp, type P } from './geom';
import { initialRoute } from './route';
import type { Skeleton } from './skeleton';
import { buildStreets } from './streets';
import { junctionControls } from './traffic';
import { sidewalks } from './walks';
import { Water } from './water';

// The city generator (docs/design.md §7, Phase C): from a hand-drawn skeleton to a city.json the
// game reads like any other city. The same skeleton and seed always give the same city.

/** Local street names: these, then the same with a suffix, so they do not run out. */
const NAMES = [
  'Los Aromos', 'Las Acacias', 'Los Alerces', 'Las Camelias', 'Los Ceibos', 'Los Cerezos', 'Las Dalias', 'El Faro',
  'Los Laureles', 'Las Lilas', 'Los Maitenes', 'Las Magnolias', 'Los Olmos', 'Los Pinos', 'Las Hortensias', 'Los Robles',
  'Las Violetas', 'Los Sauces', 'Los Tilos', 'Las Gaviotas', 'Los Pelícanos', 'Las Golondrinas', 'Los Albatros',
  'Las Garzas', 'Los Cisnes', 'El Muelle', 'La Marea', 'El Oleaje', 'La Bruma', 'El Ancla', 'La Brújula', 'El Timón',
  'Los Navegantes', 'Los Pescadores', 'La Caleta', 'El Mirador', 'La Cumbre', 'El Cerro', 'La Quebrada', 'El Sendero',
  'La Estación', 'Los Andenes', 'El Mercado', 'La Feria', 'Los Faroles', 'Las Linternas', 'El Neón', 'La Medianoche',
  'El Lucero', 'La Luna', 'Las Estrellas', 'El Cometa', 'La Aurora', 'El Ocaso', 'La Penumbra', 'El Crepúsculo',
  'Las Termas', 'El Vapor', 'Los Manantiales', 'La Lava', 'El Cráter', 'Los Volcanes', 'La Ceniza', 'El Basalto',
  'Los Arces', 'Las Glicinas', 'Los Bambúes', 'Las Azaleas', 'Los Jazmines', 'Las Orquídeas', 'Los Helechos', 'El Musgo',
];
const SUFFIX = ['', ' Norte', ' Sur', ' Oriente', ' Poniente', ' Alto', ' Bajo', ' Chico'];

const r1 = (v: number) => Math.round(v * 10) / 10;
const flat = (pts: P[]) => pts.flatMap(([x, z]) => [r1(x), r1(z)]);

/**
 * Cuts a polyline where it goes from land to water and back, so the stretches over water become
 * bridges. Returns the stretches, each with its points and whether it is over water.
 */
function splitWet(pts: P[], wet: (p: P) => boolean): { pts: P[]; wet: boolean }[] {
  const out: { pts: P[]; wet: boolean }[] = [];
  let cur = { pts: [pts[0]], wet: wet(pts[0]) };
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const n = Math.max(1, Math.ceil(dist(a, b) / 4));
    for (let k = 1; k < n; k++) {
      const p = lerp(a, b, k / n);
      const w = wet(p);
      if (w !== cur.wet) {
        cur.pts.push(p);
        out.push(cur);
        cur = { pts: [p], wet: w };
      }
    }
    cur.pts.push(b);
  }
  out.push(cur);
  return out.filter((s) => s.pts.length > 1);
}

export function generateCity(sk: Skeleton, seed = 1): CityData {
  const random = seeded(seed);
  let named = 0;
  const nextName = () => {
    const i = named++;
    return `Calle ${NAMES[i % NAMES.length]}${SUFFIX[Math.floor(i / NAMES.length) % SUFFIX.length]}`;
  };
  const water = new Water(sk);
  const net = buildStreets(sk, random, nextName);
  const built = sk.districts.filter((d) => d.kind !== 'park');
  const inBuilt = (p: P) => built.some((d) => inPolygon(p, d.ring));

  // roads, with the stretches over water as bridges
  const streetNames: string[] = [];
  const nameIdx = new Map<string, number>();
  const roads: Road[] = [];
  const kinds: { sidewalks: 'all' | 'district' | 'none' }[] = [];
  for (const line of net.polylines()) {
    const way = net.ways[line.way];
    if (!nameIdx.has(way.name)) nameIdx.set(way.name, streetNames.push(way.name) - 1);
    for (const part of splitWet(line.pts, (p) => water.wet(p, 1))) {
      roads.push([way.width, flat(part.pts), nameIdx.get(way.name)!, way.lanes, way.oneway ? 1 : 0, way.main ? 1 : 0, way.maxspeed, part.wet ? 1 : 0]);
      kinds.push({ sidewalks: part.wet ? 'none' : way.sidewalks });
    }
  }
  const pts = (f: number[]): P[] => {
    const out: P[] = [];
    for (let i = 0; i + 1 < f.length; i += 2) out.push([f[i], f[i + 1]]);
    return out;
  };

  const walks = sidewalks(
    roads.map(([width, f], i) => ({
      pts: pts(f),
      width,
      sidewalk: kinds[i].sidewalks === 'none' ? 0 : SIDEWALK,
      allowed: (p: P) => !water.wet(p, 1) && (kinds[i].sidewalks === 'all' || inBuilt(p)),
    })),
  );

  const streets: Street[] = roads.map(([width, f], i) => ({ pts: pts(f), width, sidewalks: kinds[i].sidewalks !== 'none' }));
  const filled = fill(sk.districts, streets, water, random);

  const busy = (p: P) => sk.districts.some((d) => (d.kind === 'downtown' || d.kind === 'neon') && inPolygon(p, d.ring));
  const { signals, cross } = junctionControls(net, busy);

  const rivers: River[] = sk.rivers.map((r) => [r.width, flat(r.pts), 3]);
  const route = initialRoute(roads, streetNames);
  return {
    ...route,
    roads,
    streetNames,
    foot: [],
    walks,
    blds: filled.blds.map(([h, c, k]) => [h, flat(c), k]),
    parks: sk.districts.filter((d) => d.kind === 'park').map((d) => [0, flat(d.ring)]),
    water: [...water.seaPolygons(), ...sk.lakes].map(flat),
    beach: [],
    rivers,
    trees: filled.trees.flat(),
    treeKind: filled.treeKind,
    signals,
    cross,
    pois: filled.pois,
    lamps: [],
    signs: filled.signs,
    garlands: filled.garlands,
  };
}
