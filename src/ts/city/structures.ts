import * as THREE from 'three';
import { BRIDGES, STRUCTURES } from '../config';
import { type CityData, ELEVATED, type Flat, type Road, roadMedian } from '../types';
import { lineHeight } from './drape';
import type { Terrain } from './terrain';

// What holds the decks up (docs/design.md §4.6, step 2): T-shaped concrete pillars under the elevated
// roads and the arched bridges, and the towers and cables of the cable-stayed bridges. Pillars and
// towers are instanced boxes; the cables are lines, lit, so the bridge reads on the skyline at night.

/** A polyline walked by distance: a point and the direction there, and the distance of the point nearest a place. */
class Walk {
  private readonly at: number[] = [0];
  readonly length: number;

  constructor(private readonly f: Flat) {
    for (let i = 2; i + 1 < f.length; i += 2) this.at.push(this.at[this.at.length - 1] + Math.hypot(f[i] - f[i - 2], f[i + 1] - f[i - 1]));
    this.length = this.at[this.at.length - 1];
  }

  point(s: number): { x: number; z: number; dx: number; dz: number } {
    const { f, at } = this;
    let i = 1;
    while (i < at.length - 1 && at[i] < s) i++;
    const l = at[i] - at[i - 1] || 1;
    const t = Math.min(1, Math.max(0, (s - at[i - 1]) / l));
    const dx = (f[2 * i] - f[2 * i - 2]) / l;
    const dz = (f[2 * i + 1] - f[2 * i - 1]) / l;
    return { x: f[2 * i - 2] + dx * l * t, z: f[2 * i - 1] + dz * l * t, dx, dz };
  }

  nearest(x: number, z: number): number {
    const { f, at } = this;
    let best = Infinity;
    let s = 0;
    for (let i = 1; i < at.length; i++) {
      const ax = f[2 * i - 2];
      const az = f[2 * i - 1];
      const dx = f[2 * i] - ax;
      const dz = f[2 * i + 1] - az;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      const d = (ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2;
      if (d < best) {
        best = d;
        s = at[i - 1] + t * (at[i] - at[i - 1]);
      }
    }
    return s;
  }
}

/**
 * The carriageways on the ground, to keep pillars off their lanes: a pillar may stand beside a
 * street, or in its median where the median is wide enough (the street under an elevated road),
 * but not on a lane or in a junction.
 */
class Lanes {
  private readonly grid = new Map<string, number[]>();
  /** Per segment: ax, az, bx, bz, half the width, half the median, the road, and its heights at a and b (−∞ on the ground). */
  private readonly segs: number[] = [];

  constructor(roads: Road[], roadY: (number[] | 0)[] = []) {
    roads.forEach(([w, f, , , , , , deck], road) => {
      // an elevated road is in the way only of a pillar over it (a spiral's turn above, a deck crossing over)
      const ys = deck === ELEVATED ? roadY[road] : 0;
      if (deck === ELEVATED && !ys) return;
      const median = roadMedian(roads[road]);
      for (let i = 0; i + 3 < f.length; i += 2) {
        const n = this.segs.length / SEG;
        this.segs.push(f[i], f[i + 1], f[i + 2], f[i + 3], w / 2, median / 2, road, ys ? ys[i / 2] : -Infinity, ys ? ys[i / 2 + 1] : -Infinity);
        const pad = w / 2 + LANES_CELL;
        for (let cx = Math.floor((Math.min(f[i], f[i + 2]) - pad) / LANES_CELL); cx <= Math.floor((Math.max(f[i], f[i + 2]) + pad) / LANES_CELL); cx++)
          for (let cz = Math.floor((Math.min(f[i + 1], f[i + 3]) - pad) / LANES_CELL); cz <= Math.floor((Math.max(f[i + 1], f[i + 3]) + pad) / LANES_CELL); cz++) {
            const k = `${cx},${cz}`;
            (this.grid.get(k) ?? this.grid.set(k, []).get(k)!).push(n);
          }
      }
    });
  }

  /**
   * Whether a pillar `r` m in half-width at (x, z), holding up a deck at height `top`, keeps `margin` m
   * off every lane under that deck (half that in a median).
   */
  clear(x: number, z: number, r: number, margin: number, top = Infinity): boolean {
    for (const [d, half, median, , y] of this.near(x, z)) if (y < top - 1 && d < half + r + margin && d > median - r - margin / 2) return false;
    return true;
  }

  /** Whether a road other than `road` reaches within `margin` m of (x, z) (a junction, where a median opens). */
  crossing(x: number, z: number, road: number, margin: number): boolean {
    for (const [d, half, , other, y] of this.near(x, z)) if (other !== road && y === -Infinity && d < half + margin) return true;
    return false;
  }

  /** The segments around (x, z): the distance to each, half its width, half its median, its road and its height there (−∞ on the ground). */
  private *near(x: number, z: number): Generator<[number, number, number, number, number]> {
    const { segs } = this;
    for (const n of this.grid.get(`${Math.floor(x / LANES_CELL)},${Math.floor(z / LANES_CELL)}`) ?? []) {
      const [ax, az, bx, bz, half, median, road, ya, yb] = segs.slice(n * SEG, n * SEG + SEG);
      const dx = bx - ax;
      const dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      yield [Math.hypot(ax + dx * t - x, az + dz * t - z), half, median, road, ya === -Infinity ? ya : ya + (yb - ya) * t];
    }
  }
}
const LANES_CELL = 20;
/** Numbers per segment in `Lanes`. */
const SEG = 9;

/** Boxes as instances of one unit cube (its base at 0), each placed, turned about the vertical and scaled. */
class Boxes {
  private readonly matrices: THREE.Matrix4[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);

  add(x: number, y: number, z: number, angle: number, sx: number, sy: number, sz: number) {
    if (sy <= 0) return;
    this.q.setFromAxisAngle(this.up, -angle);
    this.matrices.push(this.m.compose(new THREE.Vector3(x, y, z), this.q, new THREE.Vector3(sx, sy, sz)).clone());
  }

  mesh(material: THREE.Material): THREE.InstancedMesh {
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    geometry.translate(0, 0.5, 0);
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, this.matrices.length));
    this.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.count = this.matrices.length;
    mesh.computeBoundingSphere();
    return mesh;
  }
}

/**
 * Raised medians, where a street with a median (Bayside Street) runs under an elevated deck: a low
 * concrete island the pillars stand on, open where another street meets it.
 */
function medians(city: CityData, lanes: Lanes): THREE.BufferGeometry | null {
  const { median: m } = STRUCTURES;
  const decks = city.roads.flatMap(([, f, , , , , , deck]) => (deck === ELEVATED ? [new Walk(f)] : []));
  // right under a deck's middle line, where the pillars stand on the island (not where the street
  // runs beside the deck or tucks under it)
  const under = (x: number, z: number) =>
    decks.some((walk) => {
      const p = walk.point(walk.nearest(x, z));
      return Math.hypot(p.x - x, p.z - z) < m.within;
    });
  const pos: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  city.roads.forEach((road, i) => {
    const [, f, , , , , , deck] = road;
    const ys = city.roadY?.[i];
    const half = roadMedian(road) / 2;
    if (deck || !ys || half < m.minHalf) return;
    const walk = new Walk(f);
    const height = lineHeight(f, ys);
    // the island's edges at s: left top, right top, left foot, right foot
    const edges = (s: number) => {
      const { x, z, dx, dz } = walk.point(s);
      const y = height(x, z);
      const [nx, nz] = [-dz * half, dx * half];
      return [
        [x + nx, y + m.height, z + nz],
        [x - nx, y + m.height, z - nz],
        [x + nx, y - m.sink, z + nz],
        [x - nx, y - m.sink, z - nz],
      ];
    };
    let prev: number[][] | null = null;
    for (let s = 0; s <= walk.length; s += m.step) {
      const { x, z } = walk.point(s);
      const on = under(x, z) && !lanes.crossing(x, z, i, half + m.gap);
      const cur = on ? edges(s) : null;
      if (cur && prev) {
        quad(prev[0], prev[1], cur[1], cur[0]);
        quad(prev[2], prev[0], cur[0], cur[2]);
        quad(prev[1], prev[3], cur[3], cur[1]);
      }
      // the ends of an island
      if (cur && !prev) quad(cur[2], cur[3], cur[1], cur[0]);
      if (!cur && prev) quad(prev[0], prev[1], prev[3], prev[2]);
      prev = cur;
    }
  });
  if (!pos.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * The pillars, towers and cables of a city's decks. Returns the meshes and, for collisions, where
 * the pillars and the towers' legs stand (they stop cars on the ground; a car on a deck never
 * reaches them).
 */
export function createStructures(city: CityData, terrain: Terrain): { group: THREE.Group; posts: Flat; legs: Flat } {
  const group = new THREE.Group();
  const posts: Flat = [];
  const legs: Flat = [];
  if (terrain.isFlat) return { group, posts, legs };
  const { pillar, tower, cable } = STRUCTURES;
  const columns = new Boxes();
  const caps = new Boxes();
  const towerParts = new Boxes();
  const lights = new Boxes();
  const strips = new Boxes();
  const cables: number[] = [];

  // where the towers stand along each bridge: no pillars between two towers of one bridge (the main span)
  const towersOf = new Map<number, number[]>();
  for (const [x, z, , , road] of city.towers ?? []) {
    const list = towersOf.get(road) ?? towersOf.set(road, []).get(road)!;
    list.push(new Walk(city.roads[road][1]).nearest(x, z));
  }

  const lanes = new Lanes(city.roads, city.roadY ?? []);
  city.roads.forEach((road, i) => {
    const ys = city.roadY?.[i];
    if (!road[7] || !ys) return;
    const [w, f] = road;
    const walk = new Walk(f);
    const height = lineHeight(f, ys);
    const spacing = road[7] === ELEVATED ? pillar.spacing : pillar.bridgeSpacing;
    const span = towersOf.get(i);
    const [from, to] = span && span.length > 1 ? [Math.min(...span) - 10, Math.max(...span) + 10] : [Infinity, -Infinity];
    // a pillar off the deck's middle line (to keep off a street's lanes) still stands under its cap
    const reach = Math.min(pillar.maxAside, (w * pillar.capWidth - pillar.size) / 2);
    for (let s = spacing / 2; s < walk.length; s += spacing) {
      // where the pillar can stand: near its place along the deck, as near the middle as the lanes below allow
      let spot: { x: number; z: number; o: number; s: number } | null = null;
      for (const ds of pillar.shifts) {
        const at = s + ds;
        if ((at > from && at < to) || at < 0 || at > walk.length) continue;
        const { x, z, dx, dz } = walk.point(at);
        for (let k = 0; k <= 2 * Math.floor(reach); k++) {
          const o = (k % 2 ? 1 : -1) * Math.ceil(k / 2);
          const px = x - dz * o;
          const pz = z + dx * o;
          if (lanes.clear(px, pz, pillar.size / 2, pillar.margin, height(x, z))) {
            spot = { x: px, z: pz, o, s: at };
            break;
          }
        }
        if (spot) break;
      }
      if (!spot) continue;
      const { x, z, dx, dz } = walk.point(spot.s);
      const deck = height(x, z);
      const ground = terrain.height(spot.x, spot.z);
      if (deck - ground < pillar.minClear) continue;
      const angle = Math.atan2(dz, dx);
      const capTop = deck - BRIDGES.deckDepth;
      const capBottom = capTop - pillar.capDepth;
      columns.add(spot.x, ground - 0.5, spot.z, angle, pillar.size, capBottom - ground + 0.5, pillar.size);
      caps.add(x, capBottom, z, angle, pillar.capThick, pillar.capDepth, w * pillar.capWidth);
      posts.push(spot.x, spot.z);
    }
  });

  for (const [x, z, angle, top, road] of city.towers ?? []) {
    const [w, f] = city.roads[road];
    const ys = city.roadY?.[road];
    if (!ys) continue;
    const walk = new Walk(f);
    const height = lineHeight(f, ys);
    const s0 = walk.nearest(x, z);
    const deck = height(x, z);
    const base = terrain.height(x, z) - 1;
    // the two legs, beside the deck's edges
    const nx = -Math.sin(angle);
    const nz = Math.cos(angle);
    const apart = w / 2 + tower.leg / 2 + tower.gap;
    for (const side of [-1, 1]) {
      const lx = x + nx * apart * side;
      const lz = z + nz * apart * side;
      towerParts.add(lx, base, lz, angle, tower.leg, top - base, tower.leg);
      legs.push(lx, lz);
      // a red light on top, and a lit strip up the inner face from the deck to the top
      lights.add(lx, top, lz, angle, tower.light, tower.light, tower.light);
      strips.add(lx - nx * side * (tower.leg / 2 + 0.05), deck + 2, lz - nz * side * (tower.leg / 2 + 0.05), angle, tower.strip, top - deck - 4, tower.strip);
    }
    // cross beams: under the deck, and near the top
    for (const y of [deck - BRIDGES.deckDepth - tower.beam, top - tower.beam * 3]) towerParts.add(x, y, z, angle, tower.leg * 0.8, tower.beam, apart * 2 + tower.leg);

    // the cables: from the tower's upper part down to the deck's edges on both sides, fanned out
    // ahead and behind, as far as halfway to the next tower or near the bridge's end
    const others = (towersOf.get(road) ?? []).filter((s) => Math.abs(s - s0) > 1);
    for (const dir of [-1, 1]) {
      const next = others.filter((s) => (s - s0) * dir > 0).map((s) => Math.abs(s - s0));
      const reach = Math.min(next.length ? Math.min(...next) / 2 - cable.spacing / 2 : Infinity, dir > 0 ? walk.length - s0 - cable.endGap : s0 - cable.endGap);
      const count = Math.floor(reach / cable.spacing);
      for (let k = 1; k <= count; k++) {
        const p = walk.point(s0 + dir * k * cable.spacing);
        const y = height(p.x, p.z);
        // the farthest anchors hang from the highest point of the tower
        const from = top - cable.topGap - (count - k) * cable.step;
        for (const side of [-1, 1]) {
          const ax = p.x + -p.dz * (w / 2 + 0.3) * side;
          const az = p.z + p.dx * (w / 2 + 0.3) * side;
          cables.push(x + nx * apart * side, from, z + nz * apart * side, ax, y + 0.8, az);
        }
      }
    }
  }

  const concrete = new THREE.MeshStandardMaterial({ color: pillar.color, roughness: 0.92 });
  group.add(columns.mesh(concrete), caps.mesh(concrete));
  const islands = medians(city, lanes);
  if (islands) group.add(new THREE.Mesh(islands, new THREE.MeshStandardMaterial({ color: STRUCTURES.median.color, roughness: 0.9, side: THREE.DoubleSide })));
  if (city.towers?.length) {
    group.add(towerParts.mesh(new THREE.MeshStandardMaterial({ color: tower.color, roughness: 0.8 })));
    group.add(lights.mesh(new THREE.MeshBasicMaterial({ color: tower.lightColor })));
    group.add(strips.mesh(new THREE.MeshBasicMaterial({ color: new THREE.Color(tower.stripColor).multiplyScalar(tower.stripGain) })));
    const lines = new THREE.BufferGeometry();
    lines.setAttribute('position', new THREE.Float32BufferAttribute(cables, 3));
    group.add(new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: new THREE.Color(cable.color).multiplyScalar(cable.gain) })));
  }
  return { group, posts, legs };
}
