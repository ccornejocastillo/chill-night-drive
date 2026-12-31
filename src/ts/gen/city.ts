import { seeded } from '../props/random';
import type { CityData, Place, Road, River, Tower } from '../types';
import { beachPolygon, boatsAlong, onBeach, pierFrom } from './coast';
import { hill, layRail, lineEnds, partsWhere, RAIL, type RailCrossing, railDistance } from './rails';
import { trackFrom } from './tracks';
import { archProfile, DECK, deckProfile, selfOverlaps, towersOn } from './decks';
import { fill, SIDEWALK, type Street } from './fill';
import { closestOnSegment, dist, inPolygon, lerp, type P } from './geom';
import { carve, clearSea, GRADE, naturalTerrain, profiles, riverProfile, settleBeaches, settleTowns, simplifyProfile, steepest } from './relief';
import { deckWithRamps, heightOn, type Interchange, interchanges, RAMP, rampPieces, rampProfile, rampsAt, rampWay } from './ramps';
import { isSky, type Skeleton, type SkeletonRoad } from './skeleton';
import { buildStreets, laneWidth, skeletonWay, underWay } from './streets';
import { junctionControls } from './traffic';
import { startOn } from './start';
import { seafront, sidewalks } from './walks';
import { Water } from './water';
import { roundaboutIslands } from './islands';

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

/** A skyway is this high over a street it crosses at least, meters (headroom and the deck). */
const SKY_CLEAR = 5.5;

/** The first `length` meters of a polyline. */
function cutLine(pts: P[], length: number): P[] {
  const out: P[] = [pts[0]];
  let left = length;
  for (let i = 1; i < pts.length && left > 0; i++) {
    const d = dist(pts[i - 1], pts[i]);
    out.push(d <= left ? pts[i] : lerp(pts[i - 1], pts[i], left / d));
    left -= d;
  }
  return out;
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
  // interchanges on the elevated roads: where they are, with the streets cut back where their ramps come down
  const plans = new Map<SkeletonRoad, Interchange[]>();
  for (const r of sk.roads.filter((r) => r.elevated && r.ramps))
    plans.set(r, interchanges(r.pts, r.deck ?? DECK.height, underWay(r).name, net, r.ramps!, RAMP.avenue));
  // a skyway's ends at grade: the local streets it would cross where it is still too low to pass
  // under are cut back (main roads are kept and reported)
  for (const r of sk.roads.filter(isSky)) {
    const half = laneWidth(r.lanes) / 2;
    const low = DECK.fork + SKY_CLEAR / DECK.grade;
    for (const line of [r.pts, [...r.pts].reverse()]) {
      const end = line[0];
      const grade = water.onLand(end) && sk.roads.some((o) => !isSky(o) && o.pts.some((q, k) => k > 0 && closestOnSegment(end, o.pts[k - 1], q).d < 20));
      if (!grade) continue;
      const kept = net.cutNear(cutLine(line, low), half + 1.5);
      if (kept.length) log(`  ${r.name.padEnd(20)} low over ${kept.join(', ')} near ${end.map((v) => v.toFixed(0)).join(', ')}`);
    }
  }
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
      const road: Road = [way.width, flat(part.pts), nameIdx.get(way.name)!, way.lanes, way.oneway ? 1 : 0, way.main ? 1 : 0, way.maxspeed, part.wet ? 1 : 0];
      if (way.median) road.push(way.median);
      roads.push(road);
      kinds.push({ sidewalks: part.wet ? 'none' : way.sidewalks, way: line.way });
    }
  }
  const under = new Map(sk.roads.filter((r) => r.elevated && r.under).map((r) => [underWay(r).name, r]));
  // elevated roads: the deck is a road of its own, over the street that took its place in the network,
  // joined to the other roads only at its two ends (docs/design.md §4.6)
  const decks: { i: number; deck: number; r: SkeletonRoad }[] = [];
  for (const r of sk.roads.filter((r) => r.elevated)) {
    const way = skeletonWay(r);
    const w = net.ways.push(way) - 1;
    if (!nameIdx.has(way.name)) nameIdx.set(way.name, streetNames.push(way.name) - 1);
    roads.push([way.width, flat(r.pts), nameIdx.get(way.name)!, way.lanes, way.oneway ? 1 : 0, 1, way.maxspeed, 2]);
    kinds.push({ sidewalks: 'none', way: w });
    decks.push({ i: roads.length - 1, deck: r.deck ?? DECK.height, r });
  }
  const pts = (f: number[]): P[] => {
    const out: P[] = [];
    for (let i = 0; i + 1 < f.length; i += 2) out.push([f[i], f[i + 1]]);
    return out;
  };
  // each deck's ends on the junctions there (the clean-up can have moved a junction a few meters):
  // the ends of the roads, and the points two roads share; an end on another deck stays (a skyway's fork)
  const seen = new Map<string, number>();
  const at = ([x, z]: P) => `${r1(x)},${r1(z)}`;
  const ends: P[] = [];
  roads.forEach((r) => {
    if (r[7] === 2) return;
    for (let k = 0; k + 1 < r[1].length; k += 2) {
      const p: P = [r[1][k], r[1][k + 1]];
      const n = (seen.get(at(p)) ?? 0) + 1;
      seen.set(at(p), n);
      if (n === 2 || k === 0 || k === r[1].length - 2) ends.push(p);
    }
  });
  const onDeck = (p: P, self: SkeletonRoad) => decks.some(({ r }) => r !== self && r.pts.some((q) => dist(q, p) < 0.5));
  for (const { i, r } of decks) {
    const f = roads[i][1];
    for (const k of [0, f.length - 2]) {
      const p: P = [f[k], f[k + 1]];
      if (onDeck(p, r)) continue;
      // on a point of a road (a skyway joining a roundabout), or else the nearest junction
      const exact = roads.find((o) => o[7] !== 2 && pts(o[1]).some((q) => dist(q, p) < 1));
      if (exact) {
        const q = pts(exact[1]).find((q) => dist(q, p) < 1)!;
        [f[k], f[k + 1]] = q;
        continue;
      }
      const near = ends.reduce((b, q) => (dist(q, p) < dist(b, p) ? q : b), ends[0]);
      if (dist(near, p) > 20) throw new Error(`skeleton: the deck of ${streetNames[roads[i][2]]} ends on no junction`);
      [f[k], f[k + 1]] = near;
    }
  }
  // the ramps of each interchange: one-way roads from the deck to the junction and back, in pieces by
  // what they stand on (the ground, a low bridge over the water, or elevated like the deck)
  const ramps: { i: number; u: number[]; junction: P; deck: number }[] = [];
  for (const { i, deck, r } of decks) {
    const plan = plans.get(r);
    if (!plan?.length) continue;
    const line = pts(roads[i][1]);
    const all = plan.flatMap((ic) => rampsAt(line, ic, deck, (p) => water.onLand(p)).map((ramp) => ({ ramp, ic })));
    roads[i][1] = flat(deckWithRamps(line, all.map((a) => a.ramp)));
    for (const { ramp, ic } of all) {
      const way = rampWay(ramp.name);
      const w = net.ways.push(way) - 1;
      if (!nameIdx.has(way.name)) nameIdx.set(way.name, streetNames.push(way.name) - 1);
      for (const piece of rampPieces(ramp, (p) => water.wet(p, RAMP.width / 2))) {
        roads.push([way.width, flat(piece.pts), nameIdx.get(way.name)!, way.lanes, 1, 0, way.maxspeed, piece.deck]);
        kinds.push({ sidewalks: 'none', way: w });
        ramps.push({ i: roads.length - 1, u: piece.u, junction: ic.p, deck: i });
      }
    }
    log(`  ${streetNames[roads[i][2]].padEnd(20)} interchanges at ${plan.map((ic) => `${ic.avenue} (${ic.s.toFixed(0)} m)`).join(', ')}`);
  }
  const isRamp = new Set(ramps.map((r) => r.i));

  const walks = sidewalks(
    roads.map(([width, f], i) => ({
      pts: pts(f),
      width,
      sidewalk: kinds[i].sidewalks === 'none' ? 0 : SIDEWALK,
      over: roads[i][7] === 2,
      allowed: (p: P) => !water.wet(p, 1) && (kinds[i].sidewalks === 'all' || inBuilt(p)),
    })),
  );

  // the seafront: a sidewalk and a low wall between a shore road and the sea
  const front = seafront(
    roads.map(([width, f, , , , , , deck], i) => ({
      pts: pts(f),
      width,
      bridge: deck === 1 || kinds[i].sidewalks !== 'none',
      over: deck === 2,
      // the street under a deck is narrower than the deck: the sea counts as near as it was for the deck
      ...(under.has(streetNames[roads[i][2]]) ? { reach: 9 + (laneWidth(under.get(streetNames[roads[i][2]])!.lanes) - roads[i][0]) / 2 } : {}),
    })),
    (p) => !water.onLand(p),
  );
  walks.push(...front.walks);

  const streets: Street[] = roads.map(([width, f], i) => ({ pts: pts(f), width, sidewalks: kinds[i].sidewalks !== 'none' }));
  // a roundabout's island stays open (no buildings in the middle of a junction)
  const islands = sk.roads.filter((r) => r.roundabout).map((r) => r.pts);
  const filled = fill(sk.districts, streets, water, random, (p) => sand(p) || islands.some((ring) => inPolygon(p, ring)), beaches);
  const boats = boatsAlong(sk, (p) => !water.onLand(p), random);

  const busy = (p: P) => sk.districts.some((d) => (d.kind === 'downtown' || d.kind === 'neon') && inPolygon(p, d.ring));
  const { signals, cross } = junctionControls(net, busy);

  // the railway: its crossings with the streets become points of both, and what was built on its way goes
  const roadLines = roads.map((r) => (r[7] === 0 ? pts(r[1]) : null));
  const rails: { name: string; line: P[]; crossings: RailCrossing[]; laid?: { pts: P[]; y: number[] } }[] = sk.rails.map((r) => ({ name: r.name, ...layRail(r.pts, roadLines) }));
  if (rails.length) {
    roadLines.forEach((line, i) => line && (roads[i][1] = flat(line)));
    const toRail = railDistance(rails.map((r) => r.line));
    const clear = (p: P, reach: number) => toRail(p, reach + 1) >= reach;
    // (a building's corners and the middles of its sides)
    const gone = filled.blds.filter(([, c]) => c.some((p, i) => !clear(p, RAIL.building) || !clear([(p[0] + c[(i + 1) % c.length][0]) / 2, (p[1] + c[(i + 1) % c.length][1]) / 2], RAIL.building)));
    const onGone = (p: P) => gone.some(([, c]) => inPolygon(p, c) || c.some((q, i) => closestOnSegment(p, q, c[(i + 1) % c.length]).d < 1.5));
    filled.blds = filled.blds.filter((b) => !gone.includes(b));
    filled.pois = filled.pois.filter(([x, z]) => !onGone([x, z]));
    filled.signs = filled.signs.filter(([x, z]) => !onGone([x, z]));
    filled.garlands = filled.garlands.filter(([ax, az, bx, bz]) => !onGone([ax, az]) && !onGone([bx, bz]));
    const kept = filled.trees.map((p) => clear(p, RAIL.tree));
    filled.trees = filled.trees.filter((_, i) => kept[i]);
    filled.treeKind = filled.treeKind.filter((_, i) => kept[i]);
    const cut = walks.flatMap(([w, f]): typeof walks => partsWhere(pts(f), (p) => clear(p, RAIL.walk)).map((part) => [w, flat(part)]));
    walks.splice(0, walks.length, ...cut);
    for (const r of rails) log(`  ${r.name.padEnd(20)} ${r.crossings.length} level crossings, ${gone.length} buildings out of its way`);
  }

  const tracks = sk.tracks.map((t) => ({ ...t, line: trackFrom(t.pts, roads.filter((r) => r[7] === 0).map(([width, f]) => ({ pts: pts(f), width }))) }));

  const rivers: River[] = sk.rivers.map((r) => [r.width, flat(r.pts), 3]);

  // the relief (docs/design.md §4.6): the built districts settled to a gentle slope, the rivers, then
  // every road on the ground within its grade limit, carved into the ground; bridges span between the
  // ground at their ends
  // bridges span between the ground at their ends (0: no profile of their own)
  const roadY: (number[] | 0)[] = roads.map(() => 0);
  const towers: Tower[] = [];
  if (ground) {
    // the districts on hills, rising gently from the flat ones (downtown, the neon district, the harbor)
    const ringsOf = (kinds: string[]) => sk.districts.filter((d) => kinds.includes(d.kind)).map((d) => d.ring);
    settleTowns(ground, ringsOf(['residential']), ringsOf(['downtown', 'neon', 'harbor']));
    settleBeaches(ground, beaches, (p, max) => water.coastDistance(p, max));
    carve(ground, sk.rivers.map((r) => ({ ...riverProfile(ground, r.pts), half: r.width / 2 })));
    const onGround = roads.map((r, i) => i).filter((i) => roads[i][7] === 0 && !isRamp.has(i));
    const all = profiles(ground, [
      ...onGround.map((i) => ({ pts: pts(roads[i][1]), grade: net.ways[kinds[i].way].grade ?? GRADE.local, half: roads[i][0] / 2 })),
      ...rails.map((r) => ({ pts: r.line, grade: RAIL.grade, half: RAIL.half, balanced: true })),
    ]);
    const solved = all.slice(0, onGround.length);
    rails.forEach((r, k) => {
      const p = all[onGround.length + k];
      r.laid = simplifyProfile(p);
      log(`  ${r.name.padEnd(20)} steepest ${(steepest(p) * 100).toFixed(1)}% (limit ${RAIL.grade * 100}%), deepest cut/fill ${Math.max(...p.y.map((y, i) => Math.abs(y - p.natural[i]))).toFixed(1)} m`);
    });
    // each road on the ground gets its profile: its points, plus any where the grade bends, and a
    // height at each (roadY); the ground is carved to exactly those straight grades
    const laid = solved.map((p) => simplifyProfile(p));
    laid.forEach((l, k) => {
      const i = onGround[k];
      roads[i][1] = flat(l.pts);
      roadY[i] = l.y.map((y) => Math.round(y * 100) / 100);
    });
    // a dirt track across the railway goes evenly from its road to the rails, and from there to its end
    const paths = tracks.flatMap(({ line }) => {
      const at = line.findIndex((p) => rails.some((r) => railDistance([r.line])(p, 3) < 1.2));
      if (at < 1) return [];
      const [x, z] = line[at];
      const near = <T extends { pts: P[]; y: number[] }>(list: T[], p: P) => {
        let best = { d: Infinity, y: 0 };
        for (const l of list)
          for (let i = 0; i + 1 < l.pts.length; i++) {
            const c = closestOnSegment(p, l.pts[i], l.pts[i + 1]);
            if (c.d < best.d) best = { d: c.d, y: l.y[i] + (l.y[i + 1] - l.y[i]) * c.t };
          }
        return best.y;
      };
      const [from, over, to] = [near(laid, line[0]), near(rails.map((r) => r.laid!), [x, z]), ground.height(...line[line.length - 1])];
      const s = line.reduce<number[]>((l, p, i) => [...l, i ? l[i - 1] + dist(line[i - 1], p) : 0], []);
            // (level beside the rails)
      const [a, b] = [Math.max(0.1, s[at] - RAIL.level), Math.min(s[s.length - 1], s[at] + RAIL.level)];
      return [{ pts: line, y: s.map((d) => (d <= a ? from + ((over - from) * d) / a : d >= b ? over + ((to - over) * (d - b)) / (s[s.length - 1] - b || 1) : over)), half: RAIL.bed }];
    });
    carve(ground, [...paths, ...laid.map((l, k) => ({ pts: l.pts, y: l.y, half: roads[onGround[k]][0] / 2 })), ...rails.map((r) => ({ ...r.laid!, half: RAIL.bed, footprint: RAIL.clear }))]);

    // the heights of the junctions, where decks and bridges meet the roads on the ground
    const atNode = new Map<string, number>();
    const key = ([x, z]: P) => `${r1(x)},${r1(z)}`;
    for (const i of onGround) {
      const ys = roadY[i];
      if (ys) pts(roads[i][1]).forEach((p, k) => atNode.set(key(p), ys[k]));
    }
    const heightAt = (p: P) => atNode.get(key(p)) ?? ground.height(p[0], p[1]);
    const ends = (line: P[]) => [heightAt(line[0]), heightAt(line[line.length - 1])] as const;
    const laidOut = (i: number, l: { pts: P[]; y: number[] }) => {
      roads[i][1] = flat(l.pts);
      roadY[i] = l.y.map((y) => Math.round(y * 100) / 100);
    };
    // decks: up ramps from their ends to their height over the ground (the sea counts as 0). An end
    // on no road on the ground (a skyway's fork, the high end of a bridge) is high: on a point of a
    // deck already laid (the skyway a spur forks off) it takes that deck's height there, else it is
    // as high as the highest deck ending there. Decks with no high end are laid first.
    const endsOf = (i: number) => [pts(roads[i][1])[0], pts(roads[i][1])[roads[i][1].length / 2 - 1]];
    const high = new Set<string>();
    const tops = new Map<string, number>();
    for (const { i, deck } of decks)
      for (const p of endsOf(i))
        if (!atNode.has(key(p))) {
          high.add(key(p));
          tops.set(key(p), Math.max(tops.get(key(p)) ?? -Infinity, Math.max(ground.height(p[0], p[1]), 0) + deck));
        }
    const highEnds = (i: number) => endsOf(i).filter((p) => high.has(key(p))).length;
    const laidDecks: number[] = [];
    for (const { i, deck } of [...decks].sort((a, b) => highEnds(a.i) - highEnds(b.i))) {
      for (const p of endsOf(i)) {
        if (!high.has(key(p)) || atNode.has(key(p))) continue;
        const on = laidDecks.find((j) => pts(roads[j][1]).some((q) => key(q) === key(p)));
        atNode.set(key(p), on === undefined ? tops.get(key(p))! : (roadY[on] as number[])[pts(roads[on][1]).findIndex((q) => key(q) === key(p))]);
      }
      laidDecks.push(i);
      const line = pts(roads[i][1]);
      const [yA, yB] = ends(line);
      const prof = deckProfile(line, ([x, z]) => Math.max(ground.height(x, z), 0), yA, yB, deck, { a: high.has(key(line[0])), b: high.has(key(line[line.length - 1])) });
      // where the deck is still at grade (its ends), the ground is carved for it like for any road
      const low: { pts: P[]; y: number[]; half: number }[] = [];
      let run: { pts: P[]; y: number[]; half: number } | null = null;
      prof.pts.forEach((p, k) => {
        if (prof.y[k] - prof.natural[k] < 1.5) {
          run ??= { pts: [], y: [], half: roads[i][0] / 2 };
          run.pts.push(p);
          run.y.push(prof.y[k]);
        } else if (run) {
          if (run.pts.length > 1) low.push(run);
          run = null;
        }
      });
      if (run && (run as { pts: P[] }).pts.length > 1) low.push(run);
      carve(ground, low);
      laidOut(i, simplifyProfile(prof));
      // a deck that passes over itself (a spiral) is cut into pieces that do not, so each point of a
      // piece has one height (the pieces share their ends)
      const laid = pts(roads[i][1]);
      const ys = roadY[i] as number[];
      const cuts = selfOverlaps(laid, roads[i][0] + 1);
      if (cuts.length) {
        const bounds = [0, ...cuts, laid.length - 1];
        for (let c = bounds.length - 2; c >= 0; c--) {
          const [a, b] = [bounds[c], bounds[c + 1]];
          if (c === 0) {
            roads[i][1] = flat(laid.slice(a, b + 1));
            roadY[i] = ys.slice(a, b + 1);
          } else {
            roads.push([...roads[i]] as Road);
            roads[roads.length - 1][1] = flat(laid.slice(a, b + 1));
            roadY.push(ys.slice(a, b + 1));
            kinds.push(kinds[i]);
          }
        }
      }
      const top = Math.max(...prof.y.map((y, k) => y - prof.natural[k]));
      log(`  ${streetNames[roads[i][2]].padEnd(20)} elevated: ${top.toFixed(1)} m over the ground at most, ramps ${(DECK.grade * 100).toFixed(0)}%`);
    }
    // ramps: from their junction's height up to the deck's surface; on the ground, carved like any road
    const rampCarve: { pts: P[]; y: number[]; half: number }[] = [];
    for (const { i, u, junction, deck } of ramps) {
      const line = pts(roads[i][1]);
      const deckLine = pts(roads[deck][1]);
      const deckY = roadY[deck] as number[];
      const y = rampProfile(u, heightAt(junction), line.map((p) => heightOn(deckLine, deckY, p)));
      roadY[i] = y.map((v) => Math.round(v * 100) / 100);
      if (roads[i][7] === 0) rampCarve.push({ pts: line, y, half: roads[i][0] / 2 });
    }
    carve(ground, rampCarve);
    // bridges over the sea arch to their clearance; cable-stayed ones get their towers
    roads.forEach((road, i) => {
      const way = net.ways[kinds[i].way];
      if (road[7] !== 1 || way.clearance === undefined) return;
      const line = pts(road[1]);
      const [yA, yB] = ends(line);
      const l = simplifyProfile(archProfile(line, yA, yB, way.clearance));
      laidOut(i, l);
      const span = l.pts.reduce((s, p, k) => (k ? s + dist(l.pts[k - 1], p) : 0), 0);
      if (way.towers && span >= DECK.cableSpan)
        for (const t of towersOn(l.pts, l.y, way.towers, DECK.tower)) towers.push([r1(t.p[0]), r1(t.p[1]), Math.round(t.angle * 1000) / 1000, Math.round(t.top * 10) / 10, i]);
      log(`  ${way.name.padEnd(20)} arch over ${span.toFixed(0)} m of sea, ${Math.max(...l.y).toFixed(1)} m at its crest`);
    });
    clearSea(ground, water, [...roads.filter((r) => r[7] === 0).map(([width, f]) => ({ pts: pts(f), half: width / 2 })), ...rails.map((r) => ({ pts: r.line, half: RAIL.half }))]);
    // the railway goes into a hill at each end
    const rise = hill(rails.flatMap((r) => lineEnds(r.line)));
    for (let r = 0; r < ground.rows; r++) for (let c = 0; c < ground.cols; c++) ground.h[r * ground.cols + c] += rise([ground.x0 + c * ground.cell, ground.z0 + r * ground.cell]);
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
  // (on the road named by `on`, if given: the deck, not the street under it)
  const startable = roads.map((r, i) => i).filter((i) => !sk.start?.on || streetNames[roads[i][2]] === sk.start.on);
  const found = sk.start ? startOn(startable.map((i) => ({ width: roads[i][0], pts: pts(roads[i][1]) })), sk.start.pts, sk.start.sign, sk.start.side === 'left') : null;
  const entry = found ? { ...found, start: [found.start[0], found.start[1], found.start[2], startable[found.start[3]]] as typeof found.start } : null;
  if (sk.start && !entry) throw new Error('skeleton: the start is on no road');
  const sea = water.seaPolygons();
  // the roundabouts' islands: a lawn, palms and (if asked for) a statue
  const islandParts = roundaboutIslands(
    sk.roads.filter((r) => r.roundabout).map((r) => ({ pts: r.pts, width: roads.find(([, , n]) => streetNames[n] === r.name)?.[0] ?? 7, ...(r.statue ? { statue: r.statue } : {}) })),
    roads,
  );
  return {
    roads,
    streetNames,
    // piers are walkways over the water, drawn as footbridges (deck, railings, a cyan line)
    foot: sk.piers.map((pier) => [pier.width, flat(pierFrom(pier.pts, streets)), 1, 0]),
    rails: rails.map((r) => [r.name, flat(r.laid?.pts ?? r.line), (r.laid?.y ?? r.line.map(() => 0)).map((y) => Math.round(y * 100) / 100)]),
    railCross: rails.flatMap((r) => r.crossings.map(({ p, angle, road }): [number, number, number, number] => [p[0], p[1], Math.round(angle * 1000) / 1000, road])),
    tracks: tracks.map((t) => [t.name, t.width, flat(t.line), t.clearing]),
    walks,
    blds: filled.blds.map(([h, c, k]) => [h, flat(c), k]),
    parks: [...sk.districts.filter((d) => d.kind === 'park').map((d): [number, number[]] => [0, flat(d.ring)]), ...islandParts.parks],
    water: [...sea, ...sk.lakes].map(flat),
    beach: beaches.map(flat),
    rivers,
    trees: [...filled.trees, ...islandParts.trees].flat(),
    treeKind: [...filled.treeKind, ...islandParts.treeKind],
    signals,
    cross,
    pois: filled.pois,
    lamps: [],
    signs: filled.signs,
    garlands: filled.garlands,
    // (none where the ground still stands over the water, beside a street at its edge)
    boats: ground ? boats.filter(([x, z]) => ground.height(x, z) < -0.5) : boats,
    places,
    ...(entry ?? {}),
    ...(towers.length ? { towers } : {}),
    ...(islandParts.statues.length ? { statues: islandParts.statues } : {}),
    land: sk.sea.slice(1).map(flat),
    // the built districts and Hot Springs: parks are not places one drives through by name
    districts: sk.districts.filter((d) => d.kind !== 'park').map((d): [string, number[]] => [d.name, flat(d.ring)]),
    seawalls: front.walls,
    ...(ground ? { terrain: ground.encode(), waterLevel: [...sea.map(() => 0), ...sk.lakeLevels], roadY } : {}),
  };
}
