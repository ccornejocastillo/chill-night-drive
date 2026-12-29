import * as THREE from 'three';
import { farCull } from '../city/tiles';
import { PIERS } from '../config';
import { Lit, type P3, type Rgb } from './lit';
import { deckAt, fromPier, type PierSite } from './pierSite';
import { seeded } from './random';

// The wooden piers (docs/design.md §5.7): planks on piles over the water, ropes between low posts, a few small
// warm lanterns, and at the end a platform with the fishermen's hut. All its light is worked out at load (lit.ts).

/** A pier drawn: its mesh, and where its lanterns are (x, y, z each), for their glow and their streaks on the water. */
export interface Pier {
  mesh: THREE.Mesh;
  lanterns: number[];
  beacon: P3;
}

/** The colors of its wood (the grading turns yellows cyan, so they lean to rose), its iron and its ropes. */
const WOOD: Rgb = [1.7, 1.42, 1.5];
const PILE: Rgb = [0.2, 0.17, 0.19];
const ROPE: Rgb = [0.5, 0.44, 0.47];
const IRON: Rgb = [0.12, 0.13, 0.16];

export function createPier(site: PierSite, ground: (x: number, z: number) => number, seed: number): Pier {
  const random = seeded(seed);
  const half = PIERS.width / 2;
  const { width: broad, length: long } = PIERS.head;
  const { posts, lanterns: spec, gate, hut, crates } = PIERS;
  const near = site.length - long;
  const end = site.length;
  const y = (z: number) => deckAt(site, z) + 0.05;
  const top = y(end);

  // where the ropes' posts stand: along both sides, then around the platform, leaving it open where the walkway comes in
  const sides = Array.from({ length: Math.floor((near - gate.at) / posts.every) + 1 }, (_, i) => gate.at + i * ((near - gate.at) / Math.floor((near - gate.at) / posts.every)));
  const [h, e] = [broad / 2 - 0.1, 0.1];
  const runs: [number, number][][] = [-1, 1].map((side) => [
    ...sides.slice(0, -1).map((z): [number, number] => [side * (half - 0.08), z]),
    [side * (half - 0.08), near + e],
    [side * h, near + e],
    [side * h, near + long / 2],
    [side * h, end - e],
    [side * (h / 2), end - e],
    [0, end - e],
  ]);

  // the lanterns first: everything else is lit by them
  const lamps: P3[] = [];
  runs.forEach((run, k) => {
    for (let i = k ? 1 : 2; i < sides.length - 1; i += spec.every * 2 - (k && i === 1 ? 1 : 0)) lamps.push([run[i][0], y(run[i][1]) + spec.high, run[i][1]]);
  });
  lamps.push([h, top + spec.high, near + e], [h, top + spec.high, end - e], [hut.side + hut.width / 2 + 0.22, top + 1.95, near + hut.from + hut.depth / 2]);
  const beacon: P3 = [-h, top + 3.1, end - e];
  const light = (p: P3, n: P3): Rgb => {
    let sum = 0;
    for (const l of lamps) {
      const d = [l[0] - p[0], l[1] - p[1], l[2] - p[2]];
      const r2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
      if (r2 > 100) continue;
      const r = Math.sqrt(r2) || 1;
      sum += ((0.25 + 0.75 * Math.max(0, (d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) / r)) * (1 - r2 / 100) * 1.5) / (0.6 + 0.3 * r2);
    }
    const sky = 0.55 + 0.45 * n[1];
    return PIERS.night.map((c, i) => c * sky + spec.light[i] * sum) as Rgb;
  };
  const lit = new Lit(([x, h, z]) => {
    const [wx, wz] = fromPier(site, x, z);
    return [wx, h, wz];
  }, light);
  const tinted = (paint: Rgb, k: number) => paint.map((c) => c * k) as Rgb;

  // the planks, one by one: across, with gaps the water shows through, none quite like the next
  const plank = (z: number, deep: number, wide: number) => {
    const [l, r] = [-wide - random() * 0.05, wide + random() * 0.05];
    const lift = random() * 0.012;
    const [a, b] = [y(z) + lift, y(z + deep) + lift];
    const paint = tinted(WOOD, 0.72 + random() * 0.5);
    lit.face([l, b, z + deep], [r - l, 0, 0], [0, a - b, -deep], 'wood', paint, 1.1);
    lit.face([r, a - 0.05, z], [l - r, 0, 0], [0, 0.05, 0], 'wood', tinted(paint, 0.6), 20);
    lit.face([l, b - 0.05, z + deep], [r - l, 0, 0], [0, 0.05, 0], 'wood', tinted(paint, 0.6), 20);
    for (const s of [-1, 1]) lit.face([s < 0 ? l : r, (s < 0 ? a : b) - 0.05, s < 0 ? z : z + deep], [0, s < 0 ? b - a : a - b, s < 0 ? deep : -deep], [0, 0.05, 0], 'wood', paint, 20);
  };
  for (let z = 0; z < end - 0.1; z += 0.27) plank(z, 0.24, z + 0.24 > near ? broad / 2 : half);

  // under them, beams along and across, on piles that go down into the sea floor
  const beam = (x: number, z0: number, z1: number) => {
    for (let z = z0; z < z1 - 0.01; z += 4) {
      const to = Math.min(z1, z + 4);
      const [a, b] = [y(z) - 0.05, y(to) - 0.05];
      for (const s of [-1, 1]) lit.face([x + s * 0.09, (s < 0 ? a : b) - 0.26, s < 0 ? z : to], [0, s < 0 ? b - a : a - b, s < 0 ? to - z : z - to], [0, 0.26, 0], 'wood', tinted(WOOD, 0.45), 2);
    }
  };
  for (const s of [-1, 1]) {
    beam(s * (half - 0.16), 0, end);
    beam(s * (broad / 2 - 0.16), near, end);
  }
  const pile = (x: number, z: number, from: number, to: number, r: number) => {
    lit.solid(new THREE.CylinderGeometry(r, r * 1.08, to - from, 9, Math.max(1, Math.round((to - from) / 0.8))).translate(x, (from + to) / 2, z), tinted(PILE, 0.85 + random() * 0.3));
  };
  const bed = (x: number, z: number) => Math.min(-0.8, ground(...fromPier(site, x, z)) - 0.4);
  const cross = (z: number, wide: number) => lit.box([-wide, y(z) - 0.42, z - 0.1], [wide, y(z) - 0.2, z + 0.1], 'wood', tinted(WOOD, 0.4));
  for (let z = 4; z < near; z += 4) {
    cross(z, half + 0.1);
    for (const s of [-1, 1]) pile(s * (half - 0.16), z, bed(s * half, z), y(z) - 0.2, 0.13);
  }
  for (const z of [near + 0.4, near + long / 2, end - 0.4]) {
    cross(z, broad / 2);
    for (const x of [-broad / 2 + 0.3, -broad / 6, broad / 6, broad / 2 - 0.3]) pile(x, z, bed(x, z), top - 0.2, 0.15);
  }

  // the posts and their two ropes, hanging a little
  const rope = (a: P3, b: P3, sag: number) => {
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(...a), new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - sag * 2, (a[2] + b[2]) / 2), new THREE.Vector3(...b));
    lit.solid(new THREE.TubeGeometry(curve, 6, 0.026, 5), ROPE);
  };
  for (const run of runs)
    run.forEach(([x, z], i) => {
      pile(x, z, y(z) - 0.4, y(z) + posts.high, 0.075);
      if (!i) return;
      const [px, pz] = run[i - 1];
      const far = Math.hypot(px - x, pz - z);
      for (const at of [0.46, 0.86]) rope([px, y(pz) + at, pz], [x, y(z) + at, z], far * 0.022);
    });
  for (const s of [-1, 1]) {
    const x = s * (gate.gap / 2 + gate.post);
    pile(x, gate.at, y(gate.at) - 0.3, y(gate.at) + 0.8, gate.post);
    lit.solid(new THREE.CylinderGeometry(gate.post + 0.012, gate.post + 0.012, 0.1, 9).translate(x, y(gate.at) + 0.66, gate.at), [0.75, 0.1, 0.12]);
  }

  // the lanterns: an iron cap over a lit glass, on a taller post
  const glass: Rgb = [1.5, 1.02, 1.04];
  lamps.forEach(([x, ly, z], i) => {
    const onHut = i === lamps.length - 1;
    if (!onHut) pile(x, z, y(z) + 0.5, ly - 0.14, 0.055);
    else lit.box([hut.side + hut.width / 2, ly + 0.16, z - 0.03], [x + 0.03, ly + 0.2, z + 0.03], 'wood', [0.4, 0.4, 0.5]);
    lit.solid(new THREE.CylinderGeometry(0.07, 0.07, 0.2, 8).translate(x, ly - 0.03, z), glass, true);
    lit.solid(new THREE.ConeGeometry(0.14, 0.1, 8).translate(x, ly + 0.12, z), IRON);
    lit.solid(new THREE.CylinderGeometry(0.09, 0.09, 0.03, 8).translate(x, ly - 0.14, z), IRON);
  });
  pile(beacon[0], beacon[2], top + 0.5, beacon[1] - 0.1, 0.06);
  lit.solid(new THREE.SphereGeometry(0.09, 10, 8).translate(...beacon), [1.4, 0.12, 0.16], true);

  // the hut: boards, a gable to each side, a lit window towards the shore, a door on the platform's side
  const [x0, x1] = [hut.side - hut.width / 2, hut.side + hut.width / 2];
  const [z0, z1] = [near + hut.from, near + hut.from + hut.depth];
  const [w, d, eaves] = [hut.width, hut.depth, top + hut.height];
  const wall: Rgb = [0.75, 0.62, 0.7];
  lit.face([x0, top, z1], [w, 0, 0], [0, hut.height, 0], 'boards', wall);
  lit.face([x1, top, z0], [-w, 0, 0], [0, hut.height, 0], 'boards', wall);
  lit.face([x1, top, z1], [0, 0, -d], [0, hut.height, 0], 'boards', wall);
  lit.face([x0, top, z0], [0, 0, d], [0, hut.height, 0], 'boards', wall);
  const [mid, rise, over] = [(x0 + x1) / 2, 0.85, 0.3];
  for (const [z, s] of [[z0, -1], [z1, 1]]) {
    const gable = new THREE.BufferGeometry();
    const [p, q] = s > 0 ? [x0, x1] : [x1, x0];
    gable.setAttribute('position', new THREE.Float32BufferAttribute([p, eaves, z, q, eaves, z, mid, eaves + rise, z], 3));
    gable.computeVertexNormals();
    lit.solid(gable, [0.17, 0.14, 0.16]);
  }
  const drop = (rise * over) / (w / 2);
  const ridge = eaves + rise + 0.05;
  const run = w / 2 + over;
  lit.face([mid, ridge, z1 + over], [run, -rise - drop, 0], [0, 0, -(d + 2 * over)], 'roof', [0.9, 0.9, 1]);
  lit.face([mid, ridge, z0 - over], [-run, -rise - drop, 0], [0, 0, d + 2 * over], 'roof', [0.9, 0.9, 1]);
  // its underside, seen from the platform
  lit.face([mid + run, ridge - rise - drop - 0.06, z1 + over], [-run, rise + drop, 0], [0, 0, -(d + 2 * over)], 'wood', tinted(WOOD, 0.4));
  lit.face([mid - run, ridge - rise - drop - 0.06, z0 - over], [run, rise + drop, 0], [0, 0, d + 2 * over], 'wood', tinted(WOOD, 0.4));
  // (each edge of the roof)
  for (const [z, s] of [[z0 - over, -1], [z1 + over, 1]])
    for (const k of [-1, 1]) {
      const [a, b]: P3[] = [[mid, ridge, z], [mid + k * run, ridge - rise - drop, z]];
      const [from, to] = k * s > 0 ? [a, b] : [b, a];
      lit.face([from[0], from[1] - 0.12, z], [to[0] - from[0], to[1] - from[1], 0], [0, 0.12, 0], 'wood', tinted(WOOD, 0.7));
    }
  lit.solid(new THREE.BoxGeometry(1, 0.7, 0.03).translate(mid, top + 1.4, z0 - 0.035), [0.92, 0.6, 0.61], true);
  lit.box([mid - 0.03, top + 1.05, z0 - 0.07], [mid + 0.03, top + 1.75, z0 - 0.05], 'wood', [0.4, 0.35, 0.4]);
  lit.box([mid - 0.5, top + 1.38, z0 - 0.07], [mid + 0.5, top + 1.43, z0 - 0.05], 'wood', [0.4, 0.35, 0.4]);
  lit.box([mid - 0.62, top + 0.97, z0 - 0.1], [mid + 0.62, top + 1.05, z0], 'wood', WOOD);
  lit.box([x1, top, z0 + d / 2 - 0.42], [x1 + 0.04, top + 1.9, z0 + d / 2 + 0.42], 'wood', [0.75, 0.3, 0.4]);
  // a life ring by the window, coils of rope by the door
  lit.solid(new THREE.TorusGeometry(0.27, 0.07, 8, 20).translate(mid - 1.05, top + 1.35, z0 - 0.09), [0.8, 0.12, 0.14]);
  for (const [k, r] of [[0, 0.27], [1, 0.24], [2, 0.2]]) lit.solid(new THREE.TorusGeometry(r, 0.045, 6, 16).rotateX(Math.PI / 2).translate(x1 + 0.45, top + 0.05 + k * 0.08, z1 - 0.25), ROPE);

  // crates and barrels, a heap of net over them
  const [cx, cz] = [crates.side, near + crates.from];
  for (const [ax, az, by, s] of [[-0.55, -0.4, 0, 0.62], [0.2, -0.45, 0, 0.7], [-0.45, 0.35, 0, 0.66], [-0.5, -0.35, 0.62, 0.5]]) {
    const o: P3 = [cx + ax - s / 2, top + by, cz + az - s / 2];
    lit.box(o, [o[0] + s, o[1] + s * 0.85, o[2] + s], 'wood', tinted([1.5, 1.1, 1.25], 0.7 + random() * 0.5));
    for (const k of [0.3, 0.62]) lit.box([o[0] - 0.01, o[1] + s * k, o[2] - 0.012], [o[0] + s + 0.01, o[1] + s * k + 0.03, o[2] + s + 0.012], 'wood', [0.3, 0.24, 0.28]);
  }
  for (const [ax, az] of [[0.62, 0.35], [0.3, 0.55]]) lit.solid(new THREE.CylinderGeometry(0.24, 0.24, 0.8, 12).translate(cx + ax, top + 0.4, cz + az), [0.12, 0.2, 0.32]);

  // two benches at the end, looking out to sea
  for (const bx of [0.4, 3.1]) {
    const [bz, l] = [end - 1.5, 1.9];
    for (const k of [0, 0.2]) lit.box([bx, top + 0.42, bz + k], [bx + l, top + 0.47, bz + k + 0.17], 'wood', WOOD);
    for (const k of [0.62, 0.82]) lit.box([bx, top + k, bz - 0.1], [bx + l, top + k + 0.14, bz - 0.06], 'wood', WOOD);
    for (const x of [bx + 0.15, bx + l - 0.23]) {
      lit.box([x, top, bz - 0.06], [x + 0.08, top + 0.95, bz], 'wood', [0.6, 0.5, 0.56]);
      lit.box([x, top, bz + 0.27], [x + 0.08, top + 0.42, bz + 0.34], 'wood', [0.6, 0.5, 0.56]);
    }
  }

  const mesh = lit.mesh();
  farCull.add(mesh);
  const world = ([x, h, z]: P3): P3 => {
    const [wx, wz] = fromPier(site, x, z);
    return [wx, h, wz];
  };
  return { mesh, lanterns: lamps.flatMap(world), beacon: world(beacon) };
}
