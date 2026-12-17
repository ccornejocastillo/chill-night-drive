import { seeded } from '../props/random';
import type { CityData, Place, Road, River } from '../types';
import { beachPolygon, boatsAlong, onBeach } from './coast';
import { fill, SIDEWALK, type Street } from './fill';
import { dist, inPolygon, lerp, type P } from './geom';
import { carve, GRADE, naturalTerrain, profiles, riverProfile, settleTowns, simplifyProfile, steepest } from './relief';
import { initialRoute } from './route';
import type { Skeleton } from './skeleton';
import { buildStreets } from './streets';
import { junctionControls } from './traffic';
import { startOn } from './start';
import { seafront, sidewalks } from './walks';
import { Water } from './water';

// The city generator (docs/design.md §7, Phase C): from a hand-drawn skeleton to a city.json the
// game reads like any other city. The same skeleton and seed always give the same city.

/** Local street names (English, like the rest of the game): these, then the same with a suffix, so they do not run out. */
const NAMES = [
  'Pine Street', 'Cedar Street', 'Maple Street', 'Willow Lane', 'Elm Street', 'Cherry Lane', 'Laurel Street', 'Birch Lane',
  'Magnolia Street', 'Juniper Way', 'Alder Street', 'Linden Street', 'Bamboo Lane', 'Fern Street', 'Ivy Lane', 'Moss Street',
  'Gull Street', 'Heron Lane', 'Pelican Street', 'Swallow Lane', 'Albatross Street', 'Crane Street', 'Swan Lane', 'Plover Way',
  'Harbor Lane', 'Anchor Street', 'Compass Street', 'Tide Street', 'Wave Lane', 'Mist Street', 'Pier Street', 'Rudder Lane',
  'Sailor Street', 'Fisher Lane', 'Cove Street', 'Lookout Lane', 'Summit Street', 'Hill Street', 'Ravine Lane', 'Trail Street',
  'Platform Street', 'Market Street', 'Fair Lane', 'Lantern Lane', 'Lamp Street', 'Neon Street', 'Midnight Lane', 'Signal Street',
  'Star Street', 'Moon Lane', 'Comet Street', 'Dawn Street', 'Dusk Lane', 'Twilight Street', 'Shadow Lane', 'Ember Street',
  'Spring Street', 'Steam Lane', 'Basalt Street', 'Ash Lane', 'Lava Street', 'Crater Street', 'Cinder Lane', 'Pumice Street',
  'Arcade Street', 'Record Lane', 'Jazz Street', 'Velvet Lane', 'Chrome Street', 'Cassette Lane', 'Radio Street', 'Vinyl Lane',
];
const SUFFIX = ['', ' North', ' South', ' East', ' West', ' Upper', ' Lower', ' Little'];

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

/**
 * Generates the city. `log` gets a report line per skeleton road on a city with relief (climb,
 * steepest grade, deepest cut or fill); a skeleton road steeper than its limit is an error.
 */
export function generateCity(sk: Skeleton, seed = 1, log: (line: string) => void = () => {}): CityData {
  const random = seeded(seed);
  let named = 0;
  const nextName = () => {
    const i = named++;
    return `${NAMES[i % NAMES.length]}${SUFFIX[Math.floor(i / NAMES.length) % SUFFIX.length]}`;
  };
  const water = new Water(sk);
  // beaches: sand along the coast, where nothing is built
  const beaches = sk.beaches.map((b) => beachPolygon(b.pts, b.width, sk.sea.slice(1))).filter((b): b is P[] => b !== null);
  const sand = onBeach(beaches);
  // local streets stay on land and off the sand: the sea, the lakes and the beaches cut them, rivers
  // do not (they get bridges)
  // the natural ground (before the towns are settled on it): streets on a slope follow its contours
  const ground = naturalTerrain(sk, water);
  const net = buildStreets(sk, random, nextName, (p) => water.onLand(p) && !sk.lakes.some((r) => inPolygon(p, r)) && !sand(p), {
    coast: (p, max) => water.nearestCoast(p, max),
    height: ground ? (x, z) => ground.height(x, z) : null,
  });
  const built = sk.districts.filter((d) => d.kind !== 'park');
  const inBuilt = (p: P) => built.some((d) => inPolygon(p, d.ring));

  // roads, with the stretches over water as bridges
  const streetNames: string[] = [];
  const nameIdx = new Map<string, number>();
  const roads: Road[] = [];
  const kinds: { sidewalks: 'all' | 'district' | 'none'; way: number }[] = [];
  for (const line of net.polylines()) {
    const way = net.ways[line.way];
    if (!nameIdx.has(way.name)) nameIdx.set(way.name, streetNames.push(way.name) - 1);
    // a bridge reaches past the water by half the road's width, so a road crossing a river at a
    // slant is on the bridge across its whole width
    for (const part of splitWet(line.pts, (p) => water.wet(p, way.width / 2 + 1))) {
      roads.push([way.width, flat(part.pts), nameIdx.get(way.name)!, way.lanes, way.oneway ? 1 : 0, way.main ? 1 : 0, way.maxspeed, part.wet ? 1 : 0]);
      kinds.push({ sidewalks: part.wet ? 'none' : way.sidewalks, way: line.way });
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

  // the seafront: a sidewalk and a low wall between a shore road and the sea
  const front = seafront(
    roads.map(([width, f, , , , , , bridge], i) => ({ pts: pts(f), width, bridge: bridge === 1 || kinds[i].sidewalks !== 'none' })),
    (p) => !water.onLand(p),
  );
  walks.push(...front.walks);

  const streets: Street[] = roads.map(([width, f], i) => ({ pts: pts(f), width, sidewalks: kinds[i].sidewalks !== 'none' }));
  const filled = fill(sk.districts, streets, water, random, sand, beaches);
  const boats = boatsAlong(sk, (p) => !water.onLand(p), random);

  const busy = (p: P) => sk.districts.some((d) => (d.kind === 'downtown' || d.kind === 'neon') && inPolygon(p, d.ring));
  const { signals, cross } = junctionControls(net, busy);

  const rivers: River[] = sk.rivers.map((r) => [r.width, flat(r.pts), 3]);

  // the relief (docs/design.md §4.6): the built districts settled to a gentle slope, the rivers, then
  // every road on the ground within its grade limit, carved into the ground; bridges span between the
  // ground at their ends
  // bridges span between the ground at their ends (0: no profile of their own)
  const roadY: (number[] | 0)[] = roads.map(() => 0);
  if (ground) {
    // the districts on hills, rising gently from the flat ones (downtown, the neon district, the harbor)
    const ringsOf = (kinds: string[]) => sk.districts.filter((d) => kinds.includes(d.kind)).map((d) => d.ring);
    settleTowns(ground, ringsOf(['residential']), ringsOf(['downtown', 'neon', 'harbor']));
    carve(ground, sk.rivers.map((r) => ({ ...riverProfile(ground, r.pts), half: r.width / 2 })));
    const onGround = roads.map((r, i) => i).filter((i) => roads[i][7] === 0);
    const solved = profiles(
      ground,
      onGround.map((i) => ({ pts: pts(roads[i][1]), grade: net.ways[kinds[i].way].grade ?? GRADE.local, half: roads[i][0] / 2 })),
    );
    // each road on the ground gets its profile: its points, plus any where the grade bends, and a
    // height at each (roadY); the ground is carved to exactly those straight grades
    const laid = solved.map((p) => simplifyProfile(p));
    laid.forEach((l, k) => {
      const i = onGround[k];
      roads[i][1] = flat(l.pts);
      roadY[i] = l.y.map((y) => Math.round(y * 100) / 100);
    });
    carve(ground, laid.map((l, k) => ({ pts: l.pts, y: l.y, half: roads[onGround[k]][0] / 2 })));
    // the report, per skeleton road
    const byName = new Map<string, { climb: number; grade: number; cut: number; limit: number }>();
    let local = 0;
    solved.forEach((p, k) => {
      const way = net.ways[kinds[onGround[k]].way];
      if (way.rank === 0) {
        local = Math.max(local, steepest(p));
        return;
      }
      const s = byName.get(way.name) ?? byName.set(way.name, { climb: 0, grade: 0, cut: 0, limit: way.grade ?? GRADE.local }).get(way.name)!;
      for (let i = 1; i < p.y.length; i++) s.climb += Math.max(0, p.y[i] - p.y[i - 1]);
      s.grade = Math.max(s.grade, steepest(p));
      s.cut = Math.max(s.cut, ...p.y.map((y, i) => Math.abs(y - p.natural[i])));
    });
    const steep: string[] = [];
    for (const [name, s] of byName) {
      log(`  ${name.padEnd(20)} climb ${s.climb.toFixed(0).padStart(4)} m, steepest ${(s.grade * 100).toFixed(1).padStart(4)}% (limit ${(s.limit * 100).toFixed(0)}%), deepest cut/fill ${s.cut.toFixed(1)} m`);
      if (s.grade > s.limit + 0.005) steep.push(name);
    }
    log(`  ${'local streets'.padEnd(20)} steepest ${(local * 100).toFixed(1)}% (limit ${(GRADE.local * 100).toFixed(0)}%)`);
    if (steep.length) throw new Error(`relief: too steep for their limit: ${steep.join(', ')}`);
  }
  // named places for the big map: each district at its middle, each pier at its end (the coves),
  // each beach at its middle, each lake
  const middle = (pts: P[]): P => pts.reduce((s, p): P => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length], [0, 0]);
  const place = (name: string, [x, z]: P, kind: Place[3]): Place => [name, r1(x), r1(z), kind];
  const coves = new Set(sk.piers.map((p) => p.name.replace(/ Pier$/, '')));
  const places: Place[] = [
    // a cove is named once, at its pier, not again at its village
    ...sk.districts.filter((d) => !coves.has(d.name)).map((d) => place(d.name, middle(d.ring), d.kind === 'park' ? 'landmark' : 'district')),
    ...sk.piers.map((p) => place(p.name.replace(/ Pier$/, ''), p.pts[p.pts.length - 1], 'cove')),
    ...sk.beaches.map((b) => place(b.name, b.pts[Math.floor(b.pts.length / 2)], 'beach')),
    ...sk.lakes.map((r, i) => place(sk.lakeNames[i] ?? 'Lake', middle(r), 'landmark')),
  ];
  // where the game starts, and the welcome sign ahead of it
  const entry = sk.start ? startOn(roads.map(([width, f]) => ({ width, pts: pts(f) })), sk.start.pts, sk.start.sign, sk.start.side === 'left') : null;
  if (sk.start && !entry) throw new Error('skeleton: the start is on no road');
  const sea = water.seaPolygons();
  const route = initialRoute(roads, streetNames);
  return {
    ...route,
    roads,
    streetNames,
    // piers are walkways over the water, drawn as footbridges (deck, railings, a cyan line)
    foot: sk.piers.map((pier) => [pier.width, flat(pier.pts), 1, 0]),
    walks,
    blds: filled.blds.map(([h, c, k]) => [h, flat(c), k]),
    parks: sk.districts.filter((d) => d.kind === 'park').map((d) => [0, flat(d.ring)]),
    water: [...sea, ...sk.lakes].map(flat),
    beach: beaches.map(flat),
    rivers,
    trees: filled.trees.flat(),
    treeKind: filled.treeKind,
    signals,
    cross,
    pois: filled.pois,
    lamps: [],
    signs: filled.signs,
    garlands: filled.garlands,
    boats,
    places,
    ...(entry ?? {}),
    land: sk.sea.slice(1).map(flat),
    // the built districts and Hot Springs: parks are not places one drives through by name
    districts: sk.districts.filter((d) => d.kind !== 'park').map((d): [string, number[]] => [d.name, flat(d.ring)]),
    seawalls: front.walls,
    ...(ground ? { terrain: ground.encode(), waterLevel: [...sea.map(() => 0), ...sk.lakeLevels], roadY } : {}),
  };
}
