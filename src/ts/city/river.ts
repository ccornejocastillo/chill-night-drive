import * as THREE from 'three';
import { CHANNELS, RIVER } from '../config';
import type { Plant } from '../props/countrySites';
import { seeded } from '../props/random';
import type { River } from '../types';
import { drape } from './drape';
import { meshFromTriangles, ribbon, toPoints } from './geometry';
import { toned } from './relief';
import type { Ground } from './surface';
import { farCull, tileOf } from './tiles';

// An island's river (docs/design.md §5.2), in the channel that ChannelMask cuts out of the ground: a natural one, with
// banks of earth, stones along the water and reeds. (A city's channels, with their walls, are channels.ts's.)

/** A point of a river: there, the way it goes (a unit vector), and how far along it is. */
interface Spot {
  x: number;
  z: number;
  ux: number;
  uz: number;
  s: number;
}

function spots(flat: number[], step: number): Spot[] {
  const pts = toPoints(flat);
  const out: Spot[] = [];
  let s = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i], pts[i + 1]];
    const l = a.distanceTo(b);
    const n = Math.max(1, Math.round(l / step));
    // the way it goes turns evenly from one point to the next
    const way = (k: number) => {
      const [p, q] = [pts[Math.max(0, k - 1)], pts[Math.min(pts.length - 1, k + 1)]];
      return new THREE.Vector2().subVectors(q, p).normalize();
    };
    const [u, v] = [way(i), way(i + 1)];
    for (let k = 0; k < n + (i + 2 === pts.length ? 1 : 0); k++) {
      const t = k / n;
      const d = u.clone().lerp(v, t).normalize();
      out.push({ x: a.x + (b.x - a.x) * t, z: a.y + (b.y - a.y) * t, ux: d.x, uz: d.y, s: s + l * t });
    }
    s += l;
  }
  return out;
}

/** How much a bank wanders `s` m along it, -1 to 1: slow waves that do not repeat together. */
const wander = (s: number, side: number) => (Math.sin(s * 0.11 + side * 2) + Math.sin(s * 0.043 + side) + Math.sin(s * 0.29 - side)) / 3;

/** How far under the land a bank is, `d` m in from the channel's edge. */
export function bankDepth(d: number): number {
  const rows = RIVER.bank;
  for (let i = 1; i < rows.length; i++) {
    const [[d0, y0], [d1, y1]] = [rows[i - 1], rows[i]];
    if (d <= d1) return y0 + ((y1 - y0) * Math.max(0, d - d0)) / (d1 - d0);
  }
  return rows[rows.length - 1][1];
}

/** What stands along the banks of `rivers`, `every` m on each side more or less, from `from` to `to` m in: where, how far under the land, and a number from 0 to 1 of its own. None where it is `taken`. */
export function alongBanks(rivers: River[], every: number, from: number, to: number, taken: (x: number, z: number) => boolean, seed: number): { x: number; z: number; down: number; pick: number }[] {
  const random = seeded(seed);
  const out: { x: number; z: number; down: number; pick: number }[] = [];
  for (const [w, flat] of rivers)
    for (const p of spots(flat, every))
      for (const side of [1, -1]) {
        const [d, along, pick] = [from + (to - from) * random(), (random() - 0.5) * every, random()];
        const o = side * (w / 2 - d);
        const [x, z] = [p.x - p.uz * o + p.ux * along, p.z + p.ux * o + p.uz * along];
        if (!taken(x, z)) out.push({ x, z, down: bankDepth(d - wander(p.s, side) * 0.8), pick });
      }
  return out;
}

/** The reeds at the water's edge, and the ground they stand on. */
export function reeds(rivers: River[], land: Ground, taken: (x: number, z: number) => boolean): { plants: Plant[]; ground: Ground } {
  const { every, from, to, height } = RIVER.reeds;
  const down = new Map<string, number>();
  const key = (x: number, z: number) => `${x},${z}`;
  // (none where only their tips would be out of the water, nor in the sea)
  const dry = ({ x, z, down: y }: { x: number; z: number; down: number }) => y < 2.55 && land.height(x, z) - y > 0;
  const plants = alongBanks(rivers, every, from, to, taken, 71).filter(dry).map(({ x, z, down: y, pick }, i) => {
    down.set(key(x, z), y);
    return { x, z, h: height[0] + (height[1] - height[0]) * ((pick * 7.3) % 1) * (0.6 + 0.4 * Math.sin(i * 0.05)), pick };
  });
  return { plants, ground: { normal: (x, z) => land.normal(x, z), height: (x, z) => land.height(x, z) - (down.get(key(x, z)) ?? 0) } };
}

/** The rivers: water, banks and stones; `taken`, where no stone may lie. */
export function createRivers(rivers: River[], water: THREE.Material, land: Ground, taken: (x: number, z: number) => boolean): THREE.Group {
  const group = new THREE.Group();
  if (!rivers.length) return group;
  const height = (x: number, z: number) => land.height(x, z);
  const sheet: number[] = [];
  const position: number[] = [];
  const color: number[] = [];
  const colors = RIVER.bank.map(([, , , c]) => new THREE.Color(c));
  /** Rows of points side by side, one color to a row of the bank. */
  const strip = (rows: number[][][]) => {
    for (let i = 0; i + 1 < rows.length; i++)
      for (let k = 0; k + 1 < colors.length; k++) {
        const [a, b, c, d] = [rows[i][k], rows[i][k + 1], rows[i + 1][k], rows[i + 1][k + 1]];
        for (const [p, n] of [[a, k], [b, k + 1], [c, k], [c, k], [b, k + 1], [d, k + 1]] as [number[], number][]) {
          position.push(...p);
          color.push(colors[n].r, colors[n].g, colors[n].b);
        }
      }
  };
  for (const [w, flat, depth] of rivers) {
    ribbon(toPoints(flat), w, -depth + CHANNELS.waterAboveFloor, sheet);
    const line = spots(flat, RIVER.step);
    const at = (x: number, z: number, down: number) => [x, height(x, z) - down, z];
    for (const side of [1, -1])
      strip(line.map((p) => RIVER.bank.map(([d, down, wild]) => {
        const o = side * (w / 2 - d - wander(p.s, side) * wild);
        return at(p.x - p.uz * o, p.z + p.ux * o, down);
      })));
    // and across each end
    for (const [p, k] of [[line[0], 1], [line[line.length - 1], -1]] as const) {
      const n = Math.ceil(w / RIVER.step);
      strip(Array.from({ length: n + 1 }, (_, i) => RIVER.bank.map(([d, down]) => {
        const o = (i / n - 0.5) * (w + 1);
        return at(p.x + p.ux * k * d - p.uz * o, p.z + p.uz * k * d + p.ux * o, down);
      })));
    }
  }
  group.add(meshFromTriangles(drape(sheet, height), water));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.computeVertexNormals();
  group.add(new THREE.Mesh(g, toned(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), RIVER.relief)));

  const { every, from, to, size, color: grey, far } = RIVER.stones;
  const tiles = new Map<string, THREE.Matrix4[]>();
  const [turn, put, scale] = [new THREE.Euler(), new THREE.Vector3(), new THREE.Vector3()];
  for (const { x, z, down, pick } of alongBanks(rivers, every, from, to, taken, 29)) {
    const s = size[0] + (size[1] - size[0]) * pick ** 2.4;
    const m = new THREE.Matrix4().compose(put.set(x, height(x, z) - down + s * 0.1, z), new THREE.Quaternion().setFromEuler(turn.set(pick * 40, pick * 71, pick * 13)), scale.set(s * (1 + ((pick * 31) % 0.6)), s * 0.75, s));
    const k = tileOf(x, z);
    tiles.set(k, [...(tiles.get(k) ?? []), m]);
  }
  const stone = new THREE.IcosahedronGeometry(1, 0);
  const rock = new THREE.MeshLambertMaterial({ color: grey, flatShading: true });
  for (const list of tiles.values()) {
    const mesh = new THREE.InstancedMesh(stone, rock, list.length);
    list.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.computeBoundingSphere();
    farCull.add(mesh, far);
    group.add(mesh);
  }
  return group;
}
