import * as THREE from 'three';
import { toned } from '../city/relief';
import type { Ground } from '../city/surface';
import { farCull, tileOf } from '../city/tiles';
import { COUNTRY, GROUND, PIERS, RELIEF, STREETSCAPE, TRACKS } from '../config';
import type { Track } from '../types';
import { Lit, type P3, type Rgb } from './lit';
import { addBench, addLantern } from './pier';
import { seeded } from './random';
import { clearing, type Lane, signAt } from './trackSites';

// The dirt tracks (docs/design.md §5.7): two ruts with grass between them and ragged edges that turn into the
// ground's own color; the wooden signs where the city's tracks leave the road; and the clearing at the end of one.

/** Everything of the tracks: to draw, the posts that stop a car (x, z each), and the lanterns (x, y, z each). */
export interface Tracks {
  group: THREE.Group;
  posts: number[];
  lanterns: number[];
}

/** `surface` is what a wheel stands on (the road's edge, then the land); `open`, how much of the land there is country, and `sand`, whether it is a beach. */
export function createTracks(lanes: Lane[], tracks: Track[], surface: Ground, open: (x: number, z: number) => number, sand: (x: number, z: number) => boolean): Tracks {
  const group = new THREE.Group();
  const random = seeded(17);
  const [plain, grassy, beach, dirt] = [GROUND.color, COUNTRY.field.color, STREETSCAPE.beach.color, TRACKS.color].map((c) => new THREE.Color(c));
  const tiles = new Map<string, { position: number[]; color: number[] }>();
  /** The ground's color at a point. */
  const land = (x: number, z: number) => (sand(x, z) ? beach.clone() : plain.clone().lerp(grassy, Math.min(1, open(x, z))));
  const tile = (x: number, z: number) => {
    const key = tileOf(x, z);
    let t = tiles.get(key);
    if (!t) tiles.set(key, (t = { position: [], color: [] }));
    return t;
  };
  type Point = { at: P3; c: THREE.Color };
  const quad = (a: Point, b: Point, c: Point, d: Point) => {
    const t = tile(a.at[0], a.at[2]);
    for (const p of [a, b, c, b, d, c]) {
      t.position.push(...p.at);
      t.color.push(p.c.r, p.c.g, p.c.b);
    }
  };

  for (const { flat, width } of lanes) {
    const rows: Point[][] = [];
    const phase = random() * 9;
    let s = 0;
    for (let i = 0; i + 3 < flat.length; i += 2) {
      const [x, z, qx, qz] = flat.slice(i, i + 4);
      const l = Math.hypot(qx - x, qz - z);
      if (!l) continue;
      const [rx, rz] = [-(qz - z) / l, (qx - x) / l];
      const n = Math.max(1, Math.round(l / TRACKS.step));
      for (let k = 0; k < n + (i + 5 >= flat.length ? 1 : 0); k++, s += l / n) {
        const [cx, cz] = [x + ((qx - x) * k) / n, z + ((qz - z) * k) / n];
        const half = width / 2;
        // wider where it leaves the road, as wheels turn in
        const flare = Math.max(0, 1 - s / 4) ** 2 * 1.6;
        const wave = 0.18 * Math.sin(s * 0.7 + phase) + 0.12 * Math.sin(s * 1.9 + phase * 2);
        const cross = TRACKS.across.map(([u, share, tone]) => {
          const d = u * (half + flare) + (Math.abs(u) > 0.9 ? Math.sign(u) * (wave + 0.22 * random()) : 0.05 * (random() - 0.5));
          const [px, pz] = [cx + rx * d, cz + rz * d];
          return { at: [px, surface.height(px, pz) + (share ? 0.05 : 0.03), pz] as P3, c: land(px, pz).lerp(dirt.clone().multiplyScalar(tone * (0.9 + 0.2 * random())), share) };
        });
        rows.push(cross);
      }
    }
    for (let i = 0; i + 1 < rows.length; i++) for (let k = 0; k + 1 < rows[i].length; k++) quad(rows[i][k], rows[i][k + 1], rows[i + 1][k], rows[i + 1][k + 1]);
  }

  // the clearing at the end of a track: a round of trodden dirt, with two benches and a lantern
  const lanterns: number[] = [];
  const posts: number[] = [];
  for (const track of tracks) {
    const place = clearing(track);
    if (!place) continue;
    const radius = track[3];
    const [N, RINGS] = [28, [0, 0.35, 0.7, 0.9, 1.12]];
    const ring = RINGS.map((r, k) =>
      Array.from({ length: N }, (_, i): Point => {
        const a = (i / N) * Math.PI * 2;
        const d = radius * r * (k > 2 ? 1 + 0.09 * Math.sin(a * 3 + 1) + 0.07 * Math.sin(a * 7) : 1);
        const [px, pz] = [place.x + Math.cos(a) * d, place.z + Math.sin(a) * d];
        const share = k === RINGS.length - 1 ? 0 : 0.95 - 0.1 * k;
        return { at: [px, surface.height(px, pz) + (share ? 0.06 : 0.03), pz], c: land(px, pz).lerp(dirt.clone().multiplyScalar(0.8 + 0.25 * random()), share) };
      }),
    );
    for (let k = 0; k + 1 < ring.length; k++) for (let i = 0; i < N; i++) quad(ring[k][i], ring[k][(i + 1) % N], ring[k + 1][i], ring[k + 1][(i + 1) % N]);
    // the benches and the lantern stand on the clearing's own axes: z the way the track goes
    const floor = surface.height(place.x, place.z) + 0.04;
    const [lx, lz] = [place.lantern[0] - place.x, place.lantern[1] - place.z];
    const lamp: P3 = [lx * place.uz - lz * place.ux, PIERS.lanterns.high, lx * place.ux + lz * place.uz];
    const lit = new Lit(
      ([x, y, z]) => [place.x + place.uz * x + place.ux * z, floor + y, place.z - place.ux * x + place.uz * z],
      (p, n): Rgb => {
        const d = [lamp[0] - p[0], lamp[1] - p[1], lamp[2] - p[2]];
        const r = Math.hypot(...d) || 1;
        const sum = (1.5 * (0.25 + 0.75 * Math.max(0, (d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) / r))) / (0.6 + 0.3 * r * r);
        return PIERS.night.map((c, i) => c * (0.55 + 0.45 * n[1]) + PIERS.lanterns.light[i] * sum) as Rgb;
      },
    );
    for (const [bx, bz] of place.benches) {
      const [dx, dz] = [bx - place.x, bz - place.z];
      const [u, v] = [dx * place.uz - dz * place.ux, dx * place.ux + dz * place.uz];
      addBench(lit, u - 0.875, 0, v);
      for (const k of [-0.6, 0, 0.6]) posts.push(bx + place.uz * k, bz - place.ux * k);
    }
    addLantern(lit, lamp, 0);
    posts.push(...place.lantern);
    lanterns.push(place.lantern[0], floor + PIERS.lanterns.high, place.lantern[1]);
    const mesh = lit.mesh();
    farCull.add(mesh);
    group.add(mesh);
  }

  const material = toned(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), RELIEF.sidewalk);
  for (const { position, color } of tiles.values()) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, material);
    farCull.add(mesh);
    group.add(mesh);
  }

  // the signs
  const wood = new THREE.MeshLambertMaterial({ color: COUNTRY.poles.wood, emissive: COUNTRY.poles.glow });
  const { width, height, bottom } = TRACKS.sign;
  for (const track of tracks) {
    const { name, x, z, ux, uz } = signAt(track);
    const y = surface.height(x, z);
    posts.push(x, z);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, bottom + height + 0.5, 0.12).translate(x, y + (bottom + height - 0.3) / 2, z), wood);
    farCull.add(post);
    group.add(post);
    // the board points down the track, with its name on both faces, for who comes along the road either way
    for (const side of [-1, 1]) {
      const face = new THREE.PlaneGeometry(width, height);
      const [nx, nz] = [-uz * side, ux * side];
      face.rotateY(Math.atan2(nx, nz)).translate(x + nx * 0.075 + ux * (width / 2 - 0.35), y + bottom + height / 2, z + nz * 0.075 + uz * (width / 2 - 0.35));
      // (a face's right, as it is read, is up × normal: down the track, or back from it)
      const right = nz * ux - nx * uz > 0;
      const mesh = new THREE.Mesh(face, new THREE.MeshBasicMaterial({ map: signTexture(name.toUpperCase(), right), transparent: true, alphaTest: 0.5 }));
      farCull.add(mesh);
      group.add(mesh);
    }
  }
  return { group, posts, lanterns };
}

/** A board of weathered wood cut to a point, to the right or to the left, with a name burnt pale into it. */
function signTexture(name: string, right: boolean): THREE.CanvasTexture {
  const { width, height } = TRACKS.sign;
  const canvas = Object.assign(document.createElement('canvas'), { width: 1024, height: Math.round((1024 * height) / width) });
  const [w, h] = [canvas.width, canvas.height];
  const c = canvas.getContext('2d')!;
  c.save();
  if (!right) {
    c.translate(w, 0);
    c.scale(-1, 1);
  }
  c.beginPath();
  for (const [px, py] of [[4, 4], [w - h * 0.55, 4], [w - 4, h / 2], [w - h * 0.55, h - 4], [4, h - 4]]) c.lineTo(px, py);
  c.closePath();
  c.clip();
  c.fillStyle = '#4a353b';
  c.fillRect(0, 0, w, h);
  const random = seeded(name.length * 31);
  for (let i = 0; i < 60; i++) {
    c.fillStyle = random() < 0.5 ? 'rgba(20, 10, 14, 0.2)' : 'rgba(255, 215, 220, 0.05)';
    c.fillRect(0, random() * h, w, 1 + random() * 5);
  }
  c.restore();
  c.fillStyle = '#e6d6d8';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.letterSpacing = '3px';
  const room = w - h * 0.95;
  let size = h * 0.5;
  c.font = `600 ${size}px "Space Grotesk", sans-serif`;
  size *= Math.min(1, room / c.measureText(name).width);
  c.font = `600 ${size}px "Space Grotesk", sans-serif`;
  c.fillText(name, w / 2 + (right ? -1 : 1) * h * 0.2, h * 0.53);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
