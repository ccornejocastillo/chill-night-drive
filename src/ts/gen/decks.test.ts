import { describe, expect, it } from 'vitest';
import { archProfile, DECK, deckProfile, towersOn, underLine } from './decks';

type P = [number, number];
// a straight 1.2 km road along x, over flat ground at 2 m
const line: P[] = [
  [0, 0],
  [1200, 0],
];
const at = (pts: P[], i: number) => pts[i][0];

describe('deckProfile', () => {
  const { pts, y, natural } = deckProfile(line, () => 2, 2, 3);

  it('starts and ends at its junctions, and is at grade over the forks', () => {
    expect(y[0]).toBe(2);
    expect(y[y.length - 1]).toBe(3);
    for (let i = 0; i < pts.length; i++) if (at(pts, i) <= DECK.fork / 2) expect(y[i]).toBe(2);
  });

  it('rises to its height over the ground in the middle, never steeper than its grade', () => {
    const mid = y[Math.floor(y.length / 2)];
    expect(mid).toBeCloseTo(2 + DECK.height, 3);
    for (let i = 1; i < y.length; i++) {
      expect(y[i]).toBeGreaterThan(natural[i] - 1e-6);
      expect(Math.abs(y[i] - y[i - 1]) / (at(pts, i) - at(pts, i - 1))).toBeLessThan(DECK.grade + 1e-6);
    }
  });
});

describe('underLine', () => {
  const under = underLine(line, 14, 8, 1);
  const aside = 14 / 2 + DECK.gap + 8 / 2;

  it('joins the deck at its ends, runs beside the ramps and tucks under the middle', () => {
    expect(under[0][1]).toBeCloseTo(0, 6);
    expect(under[under.length - 1][1]).toBeCloseTo(0, 6);
    // the right of travel along +x is +z (z south)
    const beside = under.find((p) => p[0] >= DECK.fork + 10)!;
    expect(beside[1]).toBeCloseTo(aside, 3);
    expect(under[Math.floor(under.length / 2)][1]).toBeCloseTo(0, 6);
  });

  it('stays beside a deck too short to tuck under', () => {
    const short = underLine([[0, 0], [300, 0]], 14, 8, -1);
    expect(short[Math.floor(short.length / 2)][1]).toBeCloseTo(-aside, 3);
  });
});

describe('archProfile and towersOn', () => {
  const { pts, y } = archProfile(line, 1, 1, 24);

  it('arches from its ends to the top', () => {
    expect(y[0]).toBe(1);
    expect(y[y.length - 1]).toBe(1);
    expect(Math.max(...y)).toBeCloseTo(24, 1);
  });

  it('puts two towers at a third and two thirds, standing over the deck', () => {
    const t = towersOn(pts, y, 2, 70);
    expect(t.length).toBe(2);
    expect(t[0].p[0]).toBeCloseTo(360, 1);
    expect(t[1].p[0]).toBeCloseTo(840, 1);
    expect(t[0].angle).toBeCloseTo(0, 6);
    // still on the ramp at a third: 1 m + 5% of 360 m
    expect(t[0].top - 70).toBeCloseTo(19, 0);
    expect(towersOn(pts, y, 1, 70)[0].p[0]).toBeCloseTo(600, 1);
  });
});
