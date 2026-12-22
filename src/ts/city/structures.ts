import * as THREE from 'three';
import { BRIDGES, STRUCTURES } from '../config';
import { type CityData, ELEVATED, type Flat } from '../types';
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

  city.roads.forEach((road, i) => {
    const ys = city.roadY?.[i];
    if (!road[7] || !ys) return;
    const [w, f] = road;
    const walk = new Walk(f);
    const height = lineHeight(f, ys);
    const spacing = road[7] === ELEVATED ? pillar.spacing : pillar.bridgeSpacing;
    const span = towersOf.get(i);
    const [from, to] = span && span.length > 1 ? [Math.min(...span) - 10, Math.max(...span) + 10] : [Infinity, -Infinity];
    for (let s = spacing / 2; s < walk.length; s += spacing) {
      if (s > from && s < to) continue;
      const { x, z, dx, dz } = walk.point(s);
      const deck = height(x, z);
      const ground = terrain.height(x, z);
      if (deck - ground < pillar.minClear) continue;
      const angle = Math.atan2(dz, dx);
      const capTop = deck - BRIDGES.deckDepth;
      const capBottom = capTop - pillar.capDepth;
      columns.add(x, ground - 0.5, z, angle, pillar.size, capBottom - ground + 0.5, pillar.size);
      caps.add(x, capBottom, z, angle, pillar.capThick, pillar.capDepth, w * pillar.capWidth);
      posts.push(x, z);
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
