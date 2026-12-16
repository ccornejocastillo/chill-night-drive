import { BIOMES } from '../config';
import type { BuildingKind, Garland, NeonSign, TreeKind } from '../types';
import { closestOnSegment, convexOverlap, dist, Grid, inPolygon, lerp, polygonArea, rect, type P } from './geom';
import type { District, DistrictKind } from './skeleton';
import type { Water } from './water';

// Buildings, shop signs and trees for a generated city (docs/design.md §7, Phase C).

export interface Street {
  pts: P[];
  width: number;
  /** Generates sidewalks; buildings keep behind them. */
  sidewalks: boolean;
}

interface Style {
  /** Frontage along the street and depth, in meters. */
  width: [number, number];
  depth: [number, number];
  /** Gap between the sidewalk and the facade. */
  setback: number;
  /** Height and kind, from a random number in [0, 1). */
  height: (r: () => number) => [number, BuildingKind];
  /** Share of street-facing buildings with a shop sign. */
  shops: number;
  /** Tries at filling the inside of blocks, per square meter of district. */
  fill: number;
}

const span = (r: () => number, [a, b]: [number, number]) => a + (b - a) * r();

/** How each district kind is built up. */
export const STYLES: Record<Exclude<DistrictKind, 'park'> | 'countryside', Style> = {
  downtown: {
    width: [18, 34],
    depth: [16, 28],
    setback: 1,
    height: (r) => (r() < 0.75 ? [30 + 90 * r() ** 2, 2] : [20 + 40 * r(), 1]),
    shops: 0.3,
    fill: 1 / 500,
  },
  neon: {
    width: [8, 15],
    depth: [12, 20],
    setback: 0,
    height: (r) => [9 + 24 * r() ** 1.5, 4],
    shops: 0.75,
    fill: 1 / 260,
  },
  residential: {
    width: [8, 13],
    depth: [8, 12],
    setback: 2.5,
    height: (r) => (r() < 0.25 ? [12 + 20 * r(), 1] : [5 + 3 * r(), 0]),
    shops: 0.06,
    fill: 1 / 220,
  },
  harbor: {
    width: [28, 60],
    depth: [20, 34],
    setback: 6,
    height: (r) => [8 + 7 * r(), 2],
    shops: 0,
    fill: 1 / 1500,
  },
  countryside: {
    width: [8, 11],
    depth: [7, 10],
    setback: 6,
    height: (r) => [4.5 + 2 * r(), 0],
    shops: 0,
    fill: 0,
  },
};

/** Garlands hang only across streets this narrow or narrower (the neon district's own). */
const GARLAND_MAX_WIDTH = 7;

/** Sidewalk width the generated sidewalks use (as the OSM pipeline does for local streets). */
export const SIDEWALK = 3;

export interface Filled {
  blds: [number, P[], BuildingKind][];
  pois: [x: number, z: number, angle: number, color: number][];
  trees: P[];
  treeKind: TreeKind[];
  signs: NeonSign[];
  garlands: Garland[];
}

/** Generic words for lit signs (no brands, docs/design.md §10); short ones for the vertical blades. */
export const BLADE_WORDS = ['BAR', 'HOTEL', 'CAFE', 'KARAOKE', 'OPEN', 'LIVE', 'CLUB', 'GAMES', 'DINER', 'MOTEL', 'JAZZ', 'ARCADE', '24H', 'SNACK', 'DISCO', 'VIDEO'];
export const ROOF_WORDS = ['HOTEL', 'KARAOKE', 'ARCADE', 'RECORDS', 'CINEMA', 'BOWLING', 'NOODLES', 'DANCE HALL', 'LIVE MUSIC', 'GAME CENTER'];
/** Signs per district kind: chance of a blade on a street-facing building, of a roof sign on a tall one (and how tall). */
const SIGNS: Partial<Record<DistrictKind, { blade: number; roof: number; roofMin: number }>> = {
  neon: { blade: 0.6, roof: 0.35, roofMin: 16 },
  downtown: { blade: 0.12, roof: 0.18, roofMin: 35 },
};
/** Share of signs that fail now and then. */
const FLICKER = 0.12;
/** Palette size of the shop-sign colors (SHOPS.colors in the game's config). */
const COLORS = 6;

/** Everything the buildings must keep clear of: streets (with sidewalks) and water. */
class Clearance {
  private readonly streets = new Grid<[P, P, number]>(40);
  private readonly blds = new Grid<number>(40);
  readonly placed: P[][] = [];

  constructor(
    streets: Street[],
    private readonly water: Water,
    private readonly blocked: (p: P) => boolean,
  ) {
    for (const s of streets) {
      const clear = s.width / 2 + (s.sidewalks ? SIDEWALK : 1) + 0.5;
      for (let i = 1; i < s.pts.length; i++) this.streets.addSegment(s.pts[i - 1], s.pts[i], [s.pts[i - 1], s.pts[i], clear]);
    }
  }

  /** Is `p` clear of every street (and of the water by `margin`)? */
  clearAt(p: P, margin = 0): boolean {
    if (this.water.wet(p, 3) || this.blocked(p)) return false;
    for (const [a, b, clear] of this.streets.near(p[0], p[1], 30)) if (closestOnSegment(p, a, b).d < clear + margin) return false;
    return true;
  }

  /** Can a building with these corners go here? Its outline is checked every ~6 m. */
  fits(corners: P[]): boolean {
    for (let i = 0; i < corners.length; i++) {
      const a = corners[i];
      const b = corners[(i + 1) % corners.length];
      const n = Math.max(1, Math.ceil(dist(a, b) / 6));
      for (let k = 0; k < n; k++) if (!this.clearAt(lerp(a, b, k / n))) return false;
    }
    const c = corners.reduce((s, p): P => [s[0] + p[0] / corners.length, s[1] + p[1] / corners.length], [0, 0]);
    if (!this.clearAt(c)) return false;
    const r = Math.max(...corners.map((p) => dist(p, c)));
    for (const i of new Set(this.blds.near(c[0], c[1], r + 40))) if (convexOverlap(this.placed[i], corners)) return false;
    return true;
  }

  add(corners: P[]) {
    const i = this.placed.push(corners) - 1;
    const c = corners.reduce((s, p): P => [s[0] + p[0] / corners.length, s[1] + p[1] / corners.length], [0, 0]);
    this.blds.add(c[0], c[1], i);
  }

  insideBuilding(p: P): boolean {
    for (const i of new Set(this.blds.near(p[0], p[1], 40))) if (inPolygon(p, this.placed[i])) return true;
    return false;
  }
}

/**
 * Lines each street with buildings in the style of the district they fall in, fills the inside of the
 * blocks, puts shop signs on street-facing facades and plants trees in parks and along streets.
 * Nothing goes where `blocked` says (the beaches).
 */
export function fill(
  districts: District[],
  streets: Street[],
  water: Water,
  random: () => number,
  blocked: (p: P) => boolean = () => false,
  beaches: P[][] = [],
): Filled {
  const out: Filled = { blds: [], pois: [], trees: [], treeKind: [], signs: [], garlands: [] };
  const clear = new Clearance(streets, water, blocked);
  const built = districts.filter((d) => d.kind !== 'park');
  const districtAt = (p: P) => built.find((d) => inPolygon(p, d.ring));
  const inPark = (p: P) => districts.some((d) => d.kind === 'park' && inPolygon(p, d.ring));
  /** Places a building if it fits; returns its height, or 0. */
  const place = (corners: P[], style: Style) => {
    if (!clear.fits(corners)) return 0;
    clear.add(corners);
    const [h, kind] = style.height(random);
    out.blds.push([Math.round(h * 10) / 10, corners, kind]);
    return h;
  };
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
  const flicker = () => (random() < FLICKER ? 1 : 0);

  // street fronts, both sides of every street
  for (const s of streets) {
    for (let i = 1; i < s.pts.length; i++) {
      const a = s.pts[i - 1];
      const b = s.pts[i];
      const len = dist(a, b);
      const heading = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const nx = -(b[1] - a[1]) / (len || 1);
      const nz = (b[0] - a[0]) / (len || 1);
      for (const side of [1, -1]) {
        for (let t = 4; t < len - 4; ) {
          const probe = lerp(a, b, t / len);
          const district = districtAt([probe[0] + side * nx * 20, probe[1] + side * nz * 20]);
          const style = district ? STYLES[district.kind as Exclude<DistrictKind, 'park'>] : STYLES.countryside;
          const w = span(random, style.width);
          // countryside: a house now and then, never in a park
          if (!district && (random() > 0.12 || inPark(probe))) {
            t += w * 3;
            continue;
          }
          const d = span(random, style.depth);
          const off = s.width / 2 + (s.sidewalks ? SIDEWALK : 1) + style.setback + d / 2 + 0.6;
          const at = lerp(a, b, Math.min(1, (t + w / 2) / len));
          const c: P = [at[0] + side * nx * off, at[1] + side * nz * off];
          const corners = rect(c, heading, w, d);
          const h = place(corners, style);
          const signs = district && SIGNS[district.kind];
          // the facade is `front` meters from the street's center line
          const front = off - d / 2;
          if (h && signs && h > 7 && random() < signs.blade) {
            // a blade: out of the facade over the sidewalk, somewhere along the building, from the first floor up
            const bw = 1.2 + random() * 0.5;
            const bh = Math.min(9, h - 3.5, 4 + random() * 5);
            const along = (random() - 0.5) * Math.max(0, w - 2);
            const at2 = lerp(a, b, Math.min(1, Math.max(0, (t + w / 2 + along) / len)));
            const o = front - bw / 2 - 0.1;
            out.signs.push([r1(at2[0] + side * nx * o), r1(at2[1] + side * nz * o), r3(heading + Math.PI / 2), r1(3.2 + bh / 2), r1(bw), r1(bh), pick(BLADE_WORDS), Math.floor(random() * COLORS), 0, flicker()]);
          }
          if (h && signs && h > signs.roofMin && random() < signs.roof) {
            // a panel on the roof, set back a meter from the facade, facing the street
            const pw = Math.min(w * 0.85, 16);
            const ph = Math.max(2.2, pw * 0.26);
            const o = front + 1;
            out.signs.push([r1(at[0] + side * nx * o), r1(at[1] + side * nz * o), r3(side > 0 ? heading + Math.PI : heading), r1(h + 0.8 + ph / 2), r1(pw), r1(ph), pick(ROOF_WORDS), Math.floor(random() * COLORS), 1, flicker()]);
          }
          if (h && random() < style.shops) {
            const f = s.width / 2 + (s.sidewalks ? SIDEWALK : 1) + style.setback + 0.2;
            out.pois.push([
              Math.round((at[0] + side * nx * f) * 10) / 10,
              Math.round((at[1] + side * nz * f) * 10) / 10,
              Math.round(heading * 1000) / 1000,
              Math.floor(random() * 6),
            ]);
          }
          t += w + (district ? 0.5 + random() * 1.5 : 10);
        }
      }
    }
  }

  // strings of bulbs across the narrow streets of the neon district, between two facades
  for (const s of streets) {
    if (s.width > GARLAND_MAX_WIDTH) continue;
    for (let i = 1; i < s.pts.length; i++) {
      const a = s.pts[i - 1];
      const b = s.pts[i];
      const len = dist(a, b);
      const nx = -(b[1] - a[1]) / (len || 1);
      const nz = (b[0] - a[0]) / (len || 1);
      for (let t = 10; t < len - 10; t += 14 + random() * 8) {
        const p = lerp(a, b, t / len);
        if (districtAt(p)?.kind !== 'neon' || random() > 0.85) continue;
        // facades at both ends: the bulbs hang from the buildings, never from nothing
        const o = s.width / 2 + SIDEWALK + STYLES.neon.setback + 0.3;
        const ends = [1, -1].map((side): P => [p[0] + side * nx * o, p[1] + side * nz * o]);
        if (!ends.every(([x, z]) => clear.insideBuilding([x + (x - p[0]) / o, z + (z - p[1]) / o]))) continue;
        out.garlands.push([r1(ends[0][0]), r1(ends[0][1]), r1(ends[1][0]), r1(ends[1][1]), r1(5.2 + random())]);
      }
    }
  }

  // the inside of the blocks, along the district's grid
  for (const d of built) {
    const style = STYLES[d.kind as Exclude<DistrictKind, 'park'>];
    const tries = Math.round(polygonArea(d.ring) * style.fill);
    const xs = d.ring.map((p) => p[0]);
    const zs = d.ring.map((p) => p[1]);
    const a = ((d.grid ?? 0) * Math.PI) / 180;
    for (let k = 0; k < tries; k++) {
      const c: P = [span(random, [Math.min(...xs), Math.max(...xs)]), span(random, [Math.min(...zs), Math.max(...zs)])];
      if (!inPolygon(c, d.ring)) continue;
      place(rect(c, a + (random() < 0.5 ? 0 : Math.PI / 2), span(random, style.width), span(random, style.depth)), style);
    }
  }

  /** A tree, clear of streets by their usual margin, or `margin` meters less (street trees stand on the sidewalk). */
  const plant = (p: P, kind: TreeKind, margin = 0) => {
    if (!clear.clearAt(p, margin) || clear.insideBuilding(p) || water.wet(p, 2)) return;
    out.trees.push([Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]);
    out.treeKind.push(kind);
  };
  /** A species drawn from a mix of shares (BIOMES); near the sea, palms win. */
  const pickTree = (mix: number[]): TreeKind => {
    let r = random() * mix.reduce((a, b) => a + b, 0);
    for (let k = 0; k < mix.length; k++) if ((r -= mix[k]) < 0) return k as TreeKind;
    return 4;
  };
  // (mixes list every species in TreeKind order; one too short simply never picks the later ones)
  const biome = (p: P, mix: number[]) => (water.coastDistance(p, BIOMES.coast) < BIOMES.coast ? BIOMES.seaside : mix);
  // woods: conifers and generic trees (palms by the sea), sparse enough to keep the tree count near a real city's
  for (const d of districts.filter((x) => x.kind === 'park')) {
    const xs = d.ring.map((p) => p[0]);
    const zs = d.ring.map((p) => p[1]);
    const n = Math.round(polygonArea(d.ring) / 900);
    for (let k = 0; k < n; k++) {
      const p: P = [span(random, [Math.min(...xs), Math.max(...xs)]), span(random, [Math.min(...zs), Math.max(...zs)])];
      if (inPolygon(p, d.ring)) plant(p, pickTree(biome(p, BIOMES.woods)));
    }
  }
  // street trees on residential and downtown sidewalks, one species per block (palms by the sea)
  for (const s of streets) {
    if (!s.sidewalks) continue;
    for (let i = 1; i < s.pts.length; i++) {
      const a = s.pts[i - 1];
      const b = s.pts[i];
      const len = dist(a, b);
      const nx = -(b[1] - a[1]) / (len || 1);
      const nz = (b[0] - a[0]) / (len || 1);
      const mid = lerp(a, b, 0.5);
      const d = districtAt(mid);
      if (!d || (d.kind !== 'residential' && d.kind !== 'downtown')) continue;
      const species = pickTree(biome(mid, BIOMES.streets[d.name] ?? BIOMES.streets[d.kind]));
      for (let t = 8; t < len - 8; t += 14) {
        const p = lerp(a, b, t / len);
        if (districtAt(p) !== d || random() > 0.55) continue;
        for (const side of [1, -1]) {
          const o = s.width / 2 + SIDEWALK - 0.8;
          plant([p[0] + side * nx * o, p[1] + side * nz * o], species, -2.5);
        }
      }
    }
  }
  // a row of palms along the inland edge of each beach (the polygon is the coast, then the edge back)
  for (const beach of beaches) {
    const n = beach.length / 2;
    for (let i = 0; i + 1 < n; i++) {
      const coast = beach[i];
      const edge = beach[beach.length - 1 - i];
      const l = dist(coast, edge) || 1;
      const p: P = [edge[0] + ((edge[0] - coast[0]) / l) * 3, edge[1] + ((edge[1] - coast[1]) / l) * 3];
      const next = beach[beach.length - 2 - i];
      // every few meters along this stretch of the edge
      for (let t = 0; t < dist(edge, next); t += BIOMES.beachPalms) {
        const q = lerp(p, [next[0] + p[0] - edge[0], next[1] + p[1] - edge[1]], t / (dist(edge, next) || 1));
        if (random() < 0.8) plant(q, random() < 0.5 ? 1 : 6);
      }
    }
  }
  return out;
}
