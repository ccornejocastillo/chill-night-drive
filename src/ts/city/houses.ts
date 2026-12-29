import * as THREE from 'three';
import { HOUSES, RELIEF } from '../config';
import { seeded } from '../props/random';
import { radialTexture } from '../props/textures';
import { SOFT_CLIP } from '../scene/softClip';
import type { Building } from '../types';
import { type Cell, CELLS, centerOf, type Face, house, SPAN } from './house';
import { toned } from './relief';
import type { Terrain } from './terrain';
import { farCull, tileOf } from './tiles';

// Draws the houses (docs/design.md §5.2) with one atlas painted at load, and the light of their doors.

/** The atlas: four materials across the top, and eight pictures under them. */
const [WIDTH, HEIGHT] = [2048, 1024];
const cellAt = (cell: Cell) => {
  const i = CELLS.indexOf(cell);
  return i < 4 ? { x: i * 512, y: 0, size: 512 } : { x: (i - 4) * 256, y: 512, size: 256 };
};

/** Paints the atlas, and what of it shines: the lit panes, and a hint of everything else, so a dark house still reads against the night. */
function paintAtlas(): { map: THREE.CanvasTexture; glow: THREE.CanvasTexture } {
  const canvas = () => Object.assign(document.createElement('canvas'), { width: WIDTH, height: HEIGHT });
  const [base, light] = [canvas(), canvas()];
  const [g, e] = [base.getContext('2d')!, light.getContext('2d')!];
  const random = seeded(41);
  const within = (cell: Cell, paint: (n: number) => void) => {
    const { x, y, size } = cellAt(cell);
    for (const c of [g, e]) {
      c.save();
      c.translate(x, y);
    }
    paint(size);
    for (const c of [g, e]) c.restore();
  };
  const gray = (l: number, r = 1, gr = 1, b = 1) => `rgb(${[r, gr, b].map((k) => Math.round(Math.max(0, Math.min(255, l * k)))).join(' ')})`;
  const m = 512 / SPAN;

  within('boards', (n) => {
    // boards 24 cm high, each a little different, a shadow under each
    for (let y = 0; y < n; y += 0.24 * m) {
      g.fillStyle = gray(96 + random() * 26, 1.02, 0.92, 0.82);
      g.fillRect(0, y, n, 0.24 * m);
      g.fillStyle = 'rgb(0 0 0 / 0.5)';
      g.fillRect(0, y + 0.24 * m - 2, n, 2);
    }
    for (let k = 0; k < 500; k++) {
      g.fillStyle = `rgb(0 0 0 / ${0.05 + random() * 0.12})`;
      g.fillRect(random() * n, random() * n, 10 + random() * 50, 1);
    }
  });
  within('plaster', (n) => {
    g.fillStyle = gray(150, 1, 0.97, 0.9);
    g.fillRect(0, 0, n, n);
    for (let k = 0; k < 900; k++) {
      g.fillStyle = random() < 0.5 ? `rgb(255 250 235 / ${random() * 0.06})` : `rgb(20 20 30 / ${random() * 0.08})`;
      g.beginPath();
      g.arc(random() * n, random() * n, 2 + random() * 16, 0, Math.PI * 2);
      g.fill();
    }
  });
  within('roof', (n) => {
    // rows of tiles 34 cm high, half a tile off from one to the next
    const [w, h] = [0.3 * m, 0.34 * m];
    for (let j = 0; j * h < n; j++)
      for (let i = -1; i * w < n; i++) {
        g.fillStyle = gray(58 + random() * 24, 0.95, 0.9, 1);
        g.fillRect((i + (j % 2) / 2) * w, j * h, w - 1, h - 1.5);
      }
  });
  within('stone', (n) => {
    g.fillStyle = gray(40);
    g.fillRect(0, 0, n, n);
    const h = 0.3 * m;
    for (let j = 0; j * h < n; j++)
      for (let x = -random() * 20; x < n; ) {
        const w = (0.3 + random() * 0.35) * m;
        g.fillStyle = gray(84 + random() * 40, 1, 0.98, 0.94);
        g.beginPath();
        g.roundRect(x + 1, j * h + 1, w - 2, h - 2, 3);
        g.fill();
        x += w;
      }
  });

  /** A window with its shutters open: two sashes of `rows` panes, and what is behind them. */
  const windowCell = (cell: Cell, lit: string | null, curtain: boolean, shutters = true) =>
    within(cell, (n) => {
      const [x0, x1] = shutters ? [n * 0.24, n * 0.76] : [0, n];
      if (shutters)
        for (const x of [0, x1]) {
          g.fillStyle = gray(66, 0.8, 0.95, 1);
          g.fillRect(x, 0, n * 0.24, n);
          for (let y = n * 0.06; y < n * 0.95; y += n * 0.055) {
            g.fillStyle = 'rgb(0 0 0 / 0.4)';
            g.fillRect(x + n * 0.03, y, n * 0.18, n * 0.018);
          }
        }
      g.fillStyle = gray(170, 1, 0.97, 0.9);
      g.fillRect(x0, 0, x1 - x0, n);
      const f = n * 0.05;
      const w = (x1 - x0 - 3 * f) / 2;
      const h = (n - 3 * f) / 2;
      for (const i of [0, 1])
        for (const j of [0, 1]) {
          const [x, y] = [x0 + f + i * (w + f), f + j * (h + f)];
          g.fillStyle = lit ?? '#141c2a';
          g.fillRect(x, y, w, h);
          if (!lit) continue;
          // the lamp inside is low: brighter towards the bottom
          const room = e.createLinearGradient(0, 0, 0, n);
          room.addColorStop(0, 'rgb(0 0 0 / 0.55)');
          room.addColorStop(1, 'rgb(0 0 0 / 0.05)');
          e.fillStyle = lit;
          e.fillRect(x, y, w, h);
          e.fillStyle = room;
          e.fillRect(x, y, w, h);
          if (curtain) {
            // drawn half open, on the outer half of each sash
            e.fillStyle = 'rgb(40 16 6 / 0.5)';
            e.fillRect(i ? x + w * 0.5 : x, y, w * 0.5, h);
          }
        }
    });
  e.fillStyle = '#000';
  e.fillRect(0, 0, WIDTH, HEIGHT);
  windowCell('litA', '#ffb45e', true);
  windowCell('litB', '#ffd9a0', false);
  windowCell('litC', '#ff9c4a', true);
  windowCell('dark', null, false);
  windowCell('attic', '#ffb45e', false, false);
  within('door', (n) => {
    g.fillStyle = gray(150, 1, 0.97, 0.9);
    g.fillRect(0, 0, n, n);
    g.fillStyle = gray(70, 1.15, 0.5, 0.45);
    g.fillRect(n * 0.1, n * 0.05, n * 0.8, n * 0.95);
    g.fillStyle = 'rgb(0 0 0 / 0.35)';
    for (const [y, h] of [[0.42, 0.22], [0.7, 0.22]]) for (const x of [0.18, 0.54]) g.fillRect(n * x, n * y, n * 0.28, n * h);
    // a small pane over the panels, with the hall's light behind it
    for (const c of [g, e]) {
      c.fillStyle = '#ffb45e';
      c.fillRect(n * 0.24, n * 0.12, n * 0.52, n * 0.2);
    }
    g.fillStyle = gray(220);
    g.fillRect(n * 0.8, n * 0.58, n * 0.05, n * 0.04);
  });
  within('lantern', (n) => {
    for (const c of [g, e]) {
      c.fillStyle = '#ffc98a';
      c.fillRect(0, 0, n, n);
    }
  });
  within('wood', (n) => {
    g.fillStyle = gray(74, 1.05, 0.92, 0.8);
    g.fillRect(0, 0, n, n);
  });
  // the rest, in the night's color
  const dim = canvas();
  const d = dim.getContext('2d')!;
  d.drawImage(base, 0, 0);
  d.globalCompositeOperation = 'multiply';
  d.fillStyle = HOUSES.night;
  d.fillRect(0, 0, WIDTH, HEIGHT);
  e.globalCompositeOperation = 'lighter';
  e.globalAlpha = HOUSES.hint;
  e.drawImage(dim, 0, 0);
  const texture = (c: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  return { map: texture(base), glow: texture(light) };
}

let painted: ReturnType<typeof paintAtlas> | null = null;
/** The atlas, painted the first time it is asked for. */
export const houseAtlas = () => (painted ??= paintAtlas());

/** Texture coordinates of a face's four corners. */
export function uvs({ cell, uv }: Pick<Face, 'cell' | 'uv'>): [number, number][] {
  const { x, y, size } = cellAt(cell);
  // in from the edge, so the picture next to it does not bleed in from far away (the materials run on past it)
  const pad = cell === 'lantern' || cell === 'wood' ? size * 0.3 : size === 512 ? 24 : 3;
  const at = (u: number, v: number): [number, number] => [(x + pad + u * (size - 2 * pad)) / WIDTH, 1 - (y + size - pad - v * (size - 2 * pad)) / HEIGHT];
  if (uv && size === 512) return uv.map(([u, v]) => at(Math.min(1, u / SPAN), Math.min(1, v / SPAN)));
  return [at(0, 0), at(1, 0), at(1, 1), at(0, 1)];
}

/** Quads of the houses of a tile, packed small: there are some two hundred thousand of them. */
export class Quads {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly color: number[] = [];

  add(f: Face) {
    const [a, b, c, d] = f.at;
    // by the diagonals, which also works for a gable, whose two upper corners are one
    const [u, v] = [c.map((k, i) => k - a[i]), d.map((k, i) => k - b[i])];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    const at = uvs(f);
    for (let i = 0; i < 4; i++) {
      this.position.push(...f.at[i]);
      this.normal.push(...n.map((k) => Math.round((k / l) * 127)));
      this.uv.push(...at[i].map((k) => Math.round(k * 65535)));
      // (half of what they are: a light coat is over 1)
      this.color.push(...f.tint.map((k) => Math.min(255, Math.round(k * 127))));
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Int8BufferAttribute(this.normal, 3, true));
    g.setAttribute('uv', new THREE.Uint16BufferAttribute(this.uv, 2, true));
    g.setAttribute('color', new THREE.Uint8BufferAttribute(this.color, 3, true));
    g.setIndex(Array.from({ length: this.position.length / 12 }, (_, i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k)).flat());
    return g;
  }
}

/** What the houses are made of: the atlas, lit by the night, with the panes that shine. */
export function houseMaterial(): THREE.MeshLambertMaterial {
  const { map, glow } = houseAtlas();
  const material = new THREE.MeshLambertMaterial({ map, color: new THREE.Color(2, 2, 2), vertexColors: true, emissive: 0xffffff, emissiveMap: glow, emissiveIntensity: HOUSES.emissive });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${SOFT_CLIP}`)
      // the walls' coat of paint is on what they show by themselves too (the panes have none: they are at 1)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb * 2.0;')
      .replace('#include <opaque_fragment>', 'outgoingLight = softClip(outgoingLight);\n#include <opaque_fragment>');
  };
  return material;
}

/** Triangles of light, with where each corner is on the picture of a glow. */
interface Sheet {
  position: number[];
  uv: number[];
}

/** What of a map is under a key, made the first time. */
function under<T>(map: Map<string, T>, key: string, make: () => T): T {
  let it = map.get(key);
  if (!it) map.set(key, (it = make()));
  return it;
}

/**
 * The `houses`, some of them of the `country`: per tile, one mesh of what shows from afar and, in smaller
 * tiles, one of the rest; and the light of their doors. `toStreet`: how far a point is from the nearest street.
 */
export function createHouses(houses: Building[], country: (b: Building) => boolean, terrain: Terrain, toStreet: (x: number, z: number) => number): THREE.Group {
  const group = new THREE.Group();
  const { pool, far, tile: small } = HOUSES;
  const material = houseMaterial();
  const whole = new Map<string, Quads>();
  const fine = new Map<string, Quads>();
  const lawns = new Map<string, Sheet>();
  const walls = new Map<string, Sheet>();
  const sheet = (): Sheet => ({ position: [], uv: [] });
  const ground = (x: number, z: number) => terrain.height(x, z);
  for (const b of houses) {
    const [x, z] = centerOf(b[1]);
    const rural = country(b);
    const { faces, light } = house(b, rural, ground, toStreet, seeded((Math.imul(Math.round(x * 10), 73856093) ^ Math.imul(Math.round(z * 10), 19349663)) >>> 0));
    const [big, near] = [under(whole, tileOf(x, z), () => new Quads()), under(fine, tileOf(x, z, small), () => new Quads())];
    for (const f of faces) (f.fine ? near : big).add(f);
    if (!light) continue;
    const wall = under(walls, tileOf(x, z), sheet);
    for (const i of [0, 1, 2, 0, 2, 3]) {
      wall.position.push(...light.wall[i]);
      wall.uv.push(...light.from[i].map((d) => 0.5 + d / pool.wall));
    }
    // in town the street's own lights take over at the step
    if (!rural) continue;
    // on the ground, following it
    const lawn = under(lawns, tileOf(x, z), sheet);
    const N = 4;
    const at = (i: number, j: number): [number, number, number] => {
      const [px, pz] = [light.x + (i / N - 0.5) * pool.size, light.z + (j / N - 0.5) * pool.size];
      return [px, ground(px, pz) + 0.1, pz];
    };
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++)
        for (const [p, q] of [[i, j], [i, j + 1], [i + 1, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]]) {
          lawn.position.push(...at(p, q));
          lawn.uv.push(p / N, q / N);
        }
  }
  const add = (g: THREE.BufferGeometry, m: THREE.Material, reach?: number) => {
    const mesh = new THREE.Mesh(g, m);
    farCull.add(mesh, reach);
    group.add(mesh);
  };
  for (const q of whole.values()) add(q.geometry(), material);
  for (const q of fine.values()) add(q.geometry(), material, far);
  // (a hair nearer than what it lies on, however far away)
  const shine = (inner: string) => new THREE.MeshBasicMaterial({ map: radialTexture([[0, inner], [1, pool.outer]]), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  for (const [sheets, m] of [[lawns, toned(shine(pool.inner), RELIEF.pools)], [walls, shine(pool.innerWall)]] as const)
    for (const { position, uv } of sheets.values()) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      add(g, m);
    }
  return group;
}
