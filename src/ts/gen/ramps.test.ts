import { describe, expect, it } from 'vitest';
import { dist, type P } from './geom';
import { Network, type Way } from './network';
import { deckWithRamps, interchanges, RAMP, rampLength, rampPieces, rampProfile, rampsAt } from './ramps';

const way = (name: string, width: number): Way => ({ name, lanes: 2, width, oneway: false, maxspeed: 50, main: true, rank: 1, sidewalks: 'none' });
// a straight 2.4 km deck along x; the land is south of it (z > 0), the bay north
const deck: P[] = [
  [0, 0],
  [2400, 0],
];
const onLand = (p: P) => p[1] > 0;

describe('interchanges', () => {
  // the street under the deck, with an avenue meeting it at 1200 m and side streets 50 m and 200 m from it
  const net = () => {
    const n = new Network();
    n.addLine(deck, way('Under', 9));
    n.addLine([[1200, 0], [1200, 300]], way('Avenue', 10));
    n.addLine([[1150, 0], [1150, 100], [1250, 100]], way('Side', 7));
    n.addLine([[1400, 0], [1400, 300]], way('Far', 7));
    n.splitCrossings();
    return n;
  };

  it('picks the avenue meeting the street under the deck', () => {
    const ics = interchanges(deck, 9, 'Under', net(), 1, RAMP.avenue);
    expect(ics.length).toBe(1);
    expect(ics[0].avenue).toBe('Avenue');
    expect(ics[0].s).toBeCloseTo(1200, 3);
  });

  it('cuts back a street that meets the deck street where a ramp comes down, and only that one', () => {
    const n = net();
    interchanges(deck, 9, 'Under', n, 1, RAMP.avenue);
    const names = new Set(n.polylines().map((l) => n.ways[l.way].name));
    // the side street's block to the deck street is gone; what is left of it ends on the avenue
    expect(n.polylines().some((l) => n.ways[l.way].name === 'Side' && l.pts.some((p) => p[1] === 0))).toBe(false);
    expect(names.has('Far')).toBe(true);
  });
});

describe('rampsAt', () => {
  const ic = { p: [1200, 0] as P, s: 1200, avenue: 'Avenue' };
  const ramps = rampsAt(deck, ic, 9, onLand);
  const L = rampLength(9);

  it('makes an exit and an entrance for each direction, on its right', () => {
    expect(ramps.map((r) => r.name).sort()).toEqual(['Avenue Entrance', 'Avenue Entrance', 'Avenue Exit', 'Avenue Exit']);
    for (const r of ramps) {
      const junction = r.exit ? r.pts[r.pts.length - 1] : r.pts[0];
      const onDeck = r.exit ? r.pts[0] : r.pts[r.pts.length - 1];
      expect(junction).toEqual([1200, 0]);
      expect(onDeck[1]).toBeCloseTo(0, 6);
      expect(Math.abs(onDeck[0] - 1200)).toBeCloseTo(L, 3);
      // travel along +x keeps to z > 0 (land, south), along −x to z < 0 (bay)
      const travel = Math.sign(r.pts[r.pts.length - 1][0] - r.pts[0][0]);
      const mid = r.pts[Math.floor(r.pts.length / 2)];
      expect(Math.sign(mid[1])).toBe(travel);
      expect(Math.abs(mid[1])).toBeCloseTo(r.bay ? RAMP.bay : RAMP.land, 3);
      expect(r.bay).toBe(travel < 0);
    }
  });

  it('puts a point on the deck where each ramp meets it', () => {
    const line = deckWithRamps(deck, ramps);
    for (const r of ramps) expect(line.some((p) => dist(p, r.exit ? r.pts[0] : r.pts[r.pts.length - 1]) === 0)).toBe(true);
  });
});

describe('rampProfile and rampPieces', () => {
  const u = [0, 10, 20, 30, 60, 120, 200];
  const y = rampProfile(u, 2, u.map(() => 11));

  it('is level at the junction, climbs at its grade and stays on the deck', () => {
    expect(y.slice(0, 3)).toEqual([2, 2, 2]);
    expect(y[3]).toBeCloseTo(2 + RAMP.grade * 10, 6);
    expect(y[6]).toBe(11);
  });

  it('is a road on the ground, then a low bridge over the water, then elevated', () => {
    const pts: P[] = u.map((x) => [x, 0]);
    const pieces = rampPieces({ name: 'R', pts, u, s: 0, bay: true, exit: false }, (p) => p[0] >= 25);
    expect(pieces.map((p) => p.deck)).toEqual([0, 1, 2]);
    // consecutive pieces share their end point
    for (let k = 1; k < pieces.length; k++) expect(pieces[k].pts[0]).toEqual(pieces[k - 1].pts[pieces[k - 1].pts.length - 1]);
  });
});
