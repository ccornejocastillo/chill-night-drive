import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toned } from '../city/relief';
import type { Ground } from '../city/surface';
import { farCull, tileOf } from '../city/tiles';
import { RAILWAY } from '../config';
import type { CityData } from '../types';
import { levels, type Mast, masts, reach, type Station, stations, warnings } from './railwaySite';
import { seeded } from './random';

// The railway (docs/design.md §5.7): a bed of stones with its sleepers, two rails, masts on the sea's side with the
// wires over the track, the panels where a street or a dirt track goes over it, and its two ends.

/** Everything of the railway: to draw, and what stops a car (x, z each). */
export interface Railway {
  group: THREE.Group;
  posts: number[];
}

/** Triangles with a color and, if they have a picture, where on it. */
class Mesher {
  readonly position: number[] = [];
  readonly uv: number[] = [];
  readonly color: number[] = [];

  quad(a: number[], b: number[], c: number[], d: number[], color: THREE.Color, uv?: number[][]) {
    [a, b, c, b, d, c].forEach((p, i) => {
      this.position.push(...p);
      this.color.push(color.r, color.g, color.b);
      if (uv) this.uv.push(...uv[[0, 1, 2, 1, 3, 2][i]]);
    });
  }

  mesh(material: THREE.Material): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    if (this.uv.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeVertexNormals();
    return new THREE.Mesh(g, material);
  }
}

/** `surface` is what a wheel stands on (the line is part of it); `land`, the ground's own height; `taken`, where no mast may stand; and `river`, where the ground is cut away. */
export function createRailway(city: Pick<CityData, 'roads' | 'rails' | 'railCross' | 'tracks'>, surface: Ground, land: (x: number, z: number) => number, taken: (x: number, z: number) => boolean, river: (x: number, z: number) => boolean): Railway {
  const group = new THREE.Group();
  const posts: number[] = [];
  const lines = city.rails ?? [];
  if (!lines.length) return { group, posts };
  const add = (mesh: THREE.Mesh | THREE.LineSegments, far?: number) => {
    farCull.add(mesh, far);
    group.add(mesh);
  };
  const { bed, rail } = RAILWAY;
  const both = THREE.DoubleSide;
  const white = new THREE.Color(1, 1, 1);
  const steel = new THREE.Color(rail.color);
  const side = steel.clone().multiplyScalar(0.25);

  const beds = new Map<string, Mesher>();
  const rails = new Map<string, Mesher>();
  const of = (map: Map<string, Mesher>, key: string) => map.get(key) ?? map.set(key, new Mesher()).get(key)!;
  const signs: THREE.BufferGeometry[] = [];

  for (const line of lines) {
    const all = stations(line, bed.step);
    // over a river it goes on a bridge, a little past the banks
    const over = all.map((p) => [-1, -0.5, 0, 0.5, 1].some((k) => river(p.x + p.ux * k * bed.step, p.z + p.uz * k * bed.step)));
    // the bed: level under the sleepers, then falling to the ground
    const row = (p: Station, bridge: boolean) =>
      bed.across.map(([d, shoulder]) => {
        const [x, z] = [p.x - p.uz * d, p.z + p.ux * d];
        const top = p.y + bed.height;
        return [x, shoulder && !bridge ? Math.min(top, land(x, z) - 0.05) : top, z];
      });
    const wide = bed.across[bed.across.length - 1][0] * 2;
    const uvs = (p: Station) => bed.across.map(([d]) => [d / wide + 0.5, p.s / bed.tile]);
    for (let i = 0; i + 1 < all.length; i++) {
      const [p, q] = [all[i], all[i + 1]];
      const bridge = over[i] && over[i + 1];
      if (bridge) signs.push(span(p, q));
      const [a, b, ua, ub] = [row(p, bridge), row(q, bridge), uvs(p), uvs(q)];
      const m = of(beds, tileOf(p.x, p.z));
      for (let k = 0; k + 1 < a.length; k++) m.quad(a[k], a[k + 1], b[k], b[k + 1], white, [ua[k], ua[k + 1], ub[k], ub[k + 1]]);
      // the rails, near only: farther the picture on the bed has them
      const r = of(rails, tileOf(p.x, p.z, rail.tileSize));
      for (const s of [-1, 1]) {
        const at = (t: Station, d: number, y: number) => {
          const [x, z] = [t.x - t.uz * d, t.z + t.ux * d];
          return [x, surface.height(x, z) + y, z];
        };
        const [l, h] = [s * rail.gauge - rail.width / 2, s * rail.gauge + rail.width / 2];
        r.quad(at(p, l, rail.top), at(p, h, rail.top), at(q, l, rail.top), at(q, h, rail.top), steel);
        for (const d of [l, h]) r.quad(at(p, d, rail.top), at(p, d, bed.height), at(q, d, rail.top), at(q, d, bed.height), side);
      }
    }
    // its ends: a beam on two posts, with a red lamp
    for (const [p, k] of [[all[0], 1], [all[all.length - 1], -1]] as const) {
      signs.push(buffer().rotateY(Math.atan2(p.ux * k, p.uz * k)).translate(p.x + p.ux * k * 0.6, p.y, p.z + p.uz * k * 0.6));
      for (const d of [-1, 0, 1]) posts.push(p.x + p.ux * k * 0.6 - p.uz * d, p.z + p.uz * k * 0.6 + p.ux * d);
    }
    // the masts and their wires
    const row2 = masts(all, taken);
    for (const m of row2) posts.push(m.x, m.z);
    for (const mesh of mastMeshes(row2)) add(mesh);
    for (const wire of wires(row2)) add(wire);
  }
  const map = bedTexture();
  const stones = toned(new THREE.MeshLambertMaterial({ map, side: both, emissive: bed.moon, emissiveMap: map }), RAILWAY.relief);
  for (const m of beds.values()) add(m.mesh(stones));
  // (worn bright by the wheels, they mirror the sky whatever light falls on them)
  const metal = new THREE.MeshBasicMaterial({ vertexColors: true, side: both });
  for (const m of rails.values()) add(m.mesh(metal), rail.far);

  // where a street or a track goes over: panels up to the rails, with the grooves beside them
  const panels = new Mesher();
  for (const at of levels(city)) {
    const look = at.street !== null ? RAILWAY.panel.street : RAILWAY.panel.track;
    const spot = (aside: number, s: number) => {
      const [x, z] = [at.x + at.ux * s - at.uz * aside, at.z + at.uz * s + at.ux * aside];
      return [x, surface.height(x, z) + RAILWAY.panel.height, z];
    };
    look.strips.forEach(([a, b, color]) => {
      const c = new THREE.Color(color);
      const [n0, n1] = [reach(at, a, look.more), reach(at, b, look.more)];
      const n = Math.ceil((n0[1] - n0[0]) / 1.5);
      for (let i = 0; i < n; i++) {
        const s = ([from, to]: [number, number], t: number) => from + ((to - from) * t) / n;
        panels.quad(spot(a, s(n0, i)), spot(b, s(n1, i)), spot(a, s(n0, i + 1)), spot(b, s(n1, i + 1)), c);
      }
    });
    for (const { x, z, nx, nz } of warnings(at)) {
      signs.push(warning().rotateY(Math.atan2(nx, nz)).translate(x, land(x, z), z));
      posts.push(x, z);
    }
  }
  if (panels.position.length) {
    const byTile = new Map<string, Mesher>();
    for (let i = 0; i < panels.position.length; i += 9) {
      const m = of(byTile, tileOf(panels.position[i], panels.position[i + 2]));
      m.position.push(...panels.position.slice(i, i + 9));
      m.color.push(...panels.color.slice(i, i + 9));
    }
    const material = toned(new THREE.MeshLambertMaterial({ vertexColors: true, side: both }), RAILWAY.relief);
    for (const m of byTile.values()) add(m.mesh(material));
  }
  const painted = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: RAILWAY.warning.glow });
  const near = new Map<string, THREE.BufferGeometry[]>();
  for (const g of signs) {
    g.computeBoundingSphere();
    const { x, z } = g.boundingSphere!.center;
    near.set(tileOf(x, z), [...(near.get(tileOf(x, z)) ?? []), g]);
  }
  for (const list of near.values()) {
    const g = mergeGeometries(list);
    add(new THREE.Mesh(g, painted));
  }
  return { group, posts };
}

/** A geometry all of one color, without indices, to merge with others. */
function painted(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, gain = 1): THREE.BufferGeometry {
  const part = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(color).multiplyScalar(gain);
  const n = part.getAttribute('position').count;
  part.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
  part.deleteAttribute('uv');
  return part;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** The crossed boards on their post, looking along +z. */
function warning(): THREE.BufferGeometry {
  const { height, size, pale, red, post } = RAILWAY.warning;
  const parts = [painted(box(0.08, height + 0.7, 0.08, 0, height / 2 - 0.25, 0), post)];
  for (const k of [-1, 1]) {
    const turn = (g: THREE.BufferGeometry) => g.rotateZ(k * 0.75).translate(0, height, 0.05 + k * 0.012);
    parts.push(painted(turn(box(size * 0.66, 0.17, 0.02, 0, 0, 0)), pale, 1.5));
    for (const e of [-1, 1]) parts.push(painted(turn(box(size * 0.17, 0.17, 0.02, e * size * 0.415, 0, 0)), red, 1.8));
  }
  return mergeGeometries(parts);
}

/** A bridge from one point of the line to the next: a steel girder on each side, with its ribs, and the deck between them seen from below. */
function span(p: Station, q: Station): THREE.BufferGeometry {
  const { aside, over, under, thick, color, rib } = RAILWAY.bridge;
  const l = Math.hypot(q.x - p.x, q.z - p.z);
  const parts = [painted(box(aside * 2, 0.3, l, 0, -0.5, l / 2), color)];
  for (const s of [-1, 1]) {
    parts.push(painted(box(thick, over + under, l, s * aside, (over - under) / 2, l / 2), color));
    for (const y of [over, -under]) parts.push(painted(box(thick * 3, 0.08, l, s * aside, y, l / 2), rib));
    for (const k of [0.25, 0.75]) parts.push(painted(box(thick * 2.6, over + under, 0.07, s * aside, (over - under) / 2, l * k), rib));
  }
  return mergeGeometries(parts).rotateX(-Math.atan2(q.y - p.y, l)).rotateY(Math.atan2(q.x - p.x, q.z - p.z)).translate(p.x, p.y, p.z);
}

/** The end of the line, across it, looking along +z. */
function buffer(): THREE.BufferGeometry {
  const { pale, red, post } = RAILWAY.warning;
  const parts = [-0.75, 0.75].flatMap((x) => [painted(box(0.16, 1.15, 0.16, x, 0.55, 0), post), painted(box(0.12, 0.12, 1.5, x, 0.2, -0.7), post)]);
  for (let i = 0; i < 6; i++) parts.push(painted(box(0.4, 0.3, 0.14, -1 + i * 0.4, 1, 0.1), i % 2 ? pale : red));
  parts.push(painted(box(0.16, 0.16, 0.1, 0, 1.32, 0.1), 0xff2030, 6));
  return mergeGeometries(parts);
}

/** The masts, one mesh for each tile: a post, an arm over the track held by a stay, and the rod that holds the wire. */
function mastMeshes(list: Mast[]): THREE.InstancedMesh[] {
  const { height, thick, off, color, glow } = RAILWAY.mast;
  const { contact, carrier } = RAILWAY.wire;
  // (x goes from the mast to the track)
  const rod = (x0: number, y0: number, x1: number, y1: number, t: number) => {
    const l = Math.hypot(x1 - x0, y1 - y0);
    return new THREE.BoxGeometry(l, t, t).rotateZ(Math.atan2(y1 - y0, x1 - x0)).translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
  };
  const geometry = mergeGeometries(
    [
      new THREE.BoxGeometry(thick, height + 0.8, thick).translate(0, height / 2 - 0.4, 0),
      rod(0, carrier - 0.75, off, carrier, 0.06),
      rod(0, carrier + 0.1, off, carrier, 0.05),
      rod(off * 0.35, carrier - 0.5, off * 0.55, contact + 0.28, 0.04),
      rod(off * 0.55, contact + 0.28, off, contact + 0.02, 0.04),
    ].map((g) => g.toNonIndexed()),
  );
  const material = new THREE.MeshLambertMaterial({ color, emissive: glow });
  const tiles = new Map<string, Mast[]>();
  for (const m of list) tiles.set(tileOf(m.x, m.z), [...(tiles.get(tileOf(m.x, m.z)) ?? []), m]);
  const [up, one] = [new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 1, 1)];
  return [...tiles.values()].map((tile) => {
    const mesh = new THREE.InstancedMesh(geometry, material, tile.length);
    tile.forEach((m, i) => mesh.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(m.x, m.y, m.z), new THREE.Quaternion().setFromAxisAngle(up, -Math.atan2(m.tz, m.tx)), one)));
    mesh.computeBoundingSphere();
    return mesh;
  });
}

/** The wires from mast to mast: one the train takes its current from, level, and the one it hangs from, which sags. */
function wires(list: Mast[]): THREE.LineSegments[] {
  const { contact, carrier, sag, hang, color } = RAILWAY.wire;
  const tiles = new Map<string, number[]>();
  const over = (m: Mast, y: number): [number, number, number] => [m.x + m.tx * RAILWAY.mast.off, m.y + y, m.z + m.tz * RAILWAY.mast.off];
  for (let i = 0; i + 1 < list.length; i++) {
    const [a, b] = [list[i], list[i + 1]];
    const key = tileOf(a.x, a.z);
    const out = tiles.get(key) ?? tiles.set(key, []).get(key)!;
    const [low0, low1, high0, high1] = [over(a, contact), over(b, contact), over(a, carrier), over(b, carrier)];
    out.push(...low0, ...low1);
    const n = Math.max(2, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / hang));
    const at = (t: number, p: number[], q: number[], down: number) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t - down * 4 * t * (1 - t), p[2] + (q[2] - p[2]) * t];
    for (let k = 0; k < n; k++) {
      out.push(...at(k / n, high0, high1, sag), ...at((k + 1) / n, high0, high1, sag));
      if (k) out.push(...at(k / n, high0, high1, sag), ...at(k / n, low0, low1, 0));
    }
  }
  const material = new THREE.LineBasicMaterial({ color });
  return [...tiles.values()].map((position) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    return new THREE.LineSegments(g, material);
  });
}

/** The bed from above: stones, a sleeper every so often, and the rails with the rust beside them. */
function bedTexture(): THREE.CanvasTexture {
  const { bed, rail } = RAILWAY;
  const canvas = Object.assign(document.createElement('canvas'), { width: 1024, height: 512 });
  const [w, h] = [canvas.width, canvas.height];
  const c = canvas.getContext('2d')!;
  const wide = bed.across[bed.across.length - 1][0] * 2;
  const px = w / wide;
  const random = seeded(41);
  c.fillStyle = bed.stones[0];
  c.fillRect(0, 0, w, h);
  const stones = (n: number, from: number, to: number) => {
    for (let i = 0; i < n; i++) {
      const [x, y, r] = [from + random() * (to - from), random() * h, 3 + random() * 6];
      c.fillStyle = bed.stones[Math.floor(random() * bed.stones.length)];
      // (drawn again over the top and bottom edges, for the picture to go on without a seam)
      for (const dy of [-h, 0, h]) {
        c.beginPath();
        c.ellipse(x, y + dy, r, r * (0.6 + 0.4 * random()), random() * 3, 0, 7);
        c.fill();
      }
    }
  };
  stones(5200, 0, w);
  const n = Math.round(bed.tile / bed.sleeper.every);
  for (let i = 0; i < n; i++) {
    const y = ((i + 0.5) * h) / n;
    const [sw, sh] = [bed.sleeper.length * px, (bed.sleeper.width * h) / bed.tile];
    c.fillStyle = 'rgba(0, 0, 0, 0.45)';
    c.fillRect((w - sw) / 2 - 4, y - sh / 2 - 5, sw + 8, sh + 10);
    c.fillStyle = bed.sleeper.colors[i % bed.sleeper.colors.length];
    c.fillRect((w - sw) / 2, y - sh / 2, sw, sh);
    for (let k = 0; k < 26; k++) {
      c.fillStyle = random() < 0.5 ? 'rgba(0, 0, 0, 0.16)' : 'rgba(255, 225, 230, 0.05)';
      c.fillRect((w - sw) / 2 + random() * sw * 0.7, y - sh / 2 + random() * sh, sw * 0.3 * random(), 2);
    }
  }
  stones(260, w * 0.2, w * 0.8);
  for (const s of [-1, 1]) {
    const x = w / 2 + s * rail.gauge * px;
    c.fillStyle = 'rgba(58, 26, 26, 0.45)';
    c.fillRect(x - 0.16 * px, 0, 0.32 * px, h);
    c.fillStyle = `#${new THREE.Color(rail.color).getHexString()}`;
    c.fillRect(x - (rail.width * px) / 2, 0, rail.width * px, h);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
