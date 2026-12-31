import * as THREE from 'three';
import { COUNTRY, LAMPS, RELIEF, ROADS } from '../config';
import { mergeGeometries } from '../city/geometry';
import { toned } from '../city/relief';
import type { Ground } from '../city/surface';
import type { Terrain } from '../city/terrain';
import { farCull, tiledTriangles, tileOf } from '../city/tiles';
import type { Flat, Road } from '../types';
import { type CountrySites, fieldPlants, type Plant, roadsideGrass, stationsByTile, type Stretch } from './countrySites';
import { streetSites } from './lamps';
import { seeded } from './random';

// The countryside along its roads (docs/design.md §5.3): dirt over the worn edge of the asphalt, grass,
// bushes, and wooden poles with cables. The plants are upright pictures that face the camera, one
// instanced draw per tile, drawn only near it.

/** The atlas of plants, painted at load: this many pictures side by side, grass in the top row, bushes under it. */
const PICTURES = 4;
const CELL = 256;

const VERTEX = /* glsl */ `
attribute vec3 aOffset;
attribute vec4 aPlant; // width, height, picture (the bushes after the grass), light of the lamps
uniform float far;
uniform vec3 night;
uniform vec3 lamp;
uniform float head;
uniform float reach;
varying vec2 vUv;
varying vec3 vLight;
#include <fog_pars_vertex>
void main() {
  vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
  vec2 rel = aOffset.xz - cameraPosition.xz;
  // they grow out of the ground as they come near, so none pops in
  // (and lie down under the vehicle)
  float grown = (1.0 - smoothstep(far * 0.7, far, length(rel))) * smoothstep(1.3, 2.2, length(rel));
  vec3 world = aOffset + right * (position.x * aPlant.x * (0.4 + 0.6 * grown)) + vec3(0.0, position.y * aPlant.y * grown, 0.0);
  float flip = step(0.5, fract(aPlant.z));
  float picture = floor(aPlant.z);
  float bush = step(${PICTURES.toFixed(1)}, picture);
  vUv = vec2((picture - bush * ${PICTURES.toFixed(1)} + mix(uv.x, 1.0 - uv.x, flip)) / ${PICTURES.toFixed(1)}, (1.0 - bush + uv.y) * 0.5);
  // the headlights: a beam that opens ahead of the vehicle and stays low
  vec2 ahead = -normalize(vec2(viewMatrix[0][2], viewMatrix[2][2]));
  float along = dot(rel, ahead);
  float aside = abs(rel.x * ahead.y - rel.y * ahead.x) / (1.6 + 0.3 * max(along, 0.0));
  float beam = smoothstep(1.0, 6.0, along) * exp(-along * along / (reach * reach)) * exp(-aside * aside * 0.7);
  // the feet of a clump are in its own shade
  vLight = (night + lamp * aPlant.w + vec3(1.0, 0.97, 0.9) * head * beam) * mix(0.35, 1.1, uv.y);
  vec4 mvPosition = viewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D map;
varying vec2 vUv;
varying vec3 vLight;
#include <fog_pars_fragment>
void main() {
  vec4 c = texture2D(map, vUv);
  if (c.a < 0.42) discard;
  gl_FragColor = vec4(c.rgb * vLight, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/** Clumps of grass (one dry, one in flower) and round bushes, painted leaf by leaf. */
function paintAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = PICTURES * CELL;
  canvas.height = 2 * CELL;
  const g = canvas.getContext('2d')!;
  const random = seeded(77);
  const hsl = (h: number, s: number, l: number) => `hsl(${h.toFixed(0)} ${s.toFixed(0)}% ${l.toFixed(0)}%)`;
  for (let k = 0; k < PICTURES; k++) {
    // grass: blades from a narrow foot, the dark ones behind
    const blades = 84;
    for (let i = 0; i < blades; i++) {
      const near = i / blades;
      const x = CELL * (k + 0.5) + (random() - 0.5) * CELL * 0.86;
      const lean = (x - CELL * (k + 0.5)) * 0.22 + (random() - 0.5) * 56;
      const tall = CELL * (0.38 + 0.36 * random());
      const w = 3.5 + random() * 3.5;
      // a clump stands on a round patch of ground, seen from a little above: its feet follow the near side
      // of an oval, lowest in the middle, and the blades behind start higher (in a row they cut it straight)
      const across = Math.min(1, Math.abs(x - CELL * (k + 0.5)) / (CELL * 0.44));
      const foot = CELL - 2 - 62 * (1 - Math.sqrt(1 - across * across)) - 44 * (1 - near) - 12 * random();
      g.fillStyle = k === 2 ? hsl(84 + random() * 14, 26, 28 + near * 32) : hsl(100 + random() * 40, 22, 20 + near * 36);
      const tip = Math.max(CELL * k + 4, Math.min(CELL * (k + 1) - 4, x + lean));
      g.beginPath();
      g.moveTo(x - w, foot);
      g.quadraticCurveTo(x - w * 0.5 + lean * 0.2, foot - tall * 0.6, tip, foot - tall);
      g.quadraticCurveTo(x + w + lean * 0.2, foot - tall * 0.55, x + w, foot);
      g.fill();
      if (k === 3 && i % 6 === 0) {
        g.fillStyle = i % 12 ? hsl(350, 60, 62) : hsl(48, 70, 72);
        g.beginPath();
        g.arc(tip, foot - tall, 6, 0, Math.PI * 2);
        g.fill();
      }
    }
    // a bush: a few round masses, each a cloud of leaves lighter towards the top
    const cx = CELL * (k + 0.5);
    const masses = Array.from({ length: 5 }, (_, i) => ({ x: cx + (i - 2) * 34 + (random() - 0.5) * 16, y: CELL * 2 - 44 - (2 - Math.abs(i - 2)) * (24 + random() * 16), r: 46 + random() * 14 }));
    const hue = [132, 116, 146, 104][k];
    // its foot is round too, as the grass's
    g.save();
    g.beginPath();
    g.rect(cx - CELL / 2, CELL, CELL, CELL - 48);
    g.ellipse(cx, CELL * 2 - 48, CELL * 0.45, 44, 0, 0, Math.PI * 2);
    g.clip();
    for (const m of masses) {
      g.fillStyle = hsl(hue, 22, 13);
      g.beginPath();
      g.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      g.fill();
    }
    for (let i = 0; i < 620; i++) {
      const m = masses[Math.floor(random() * masses.length)];
      const [a, r] = [random() * Math.PI * 2, Math.sqrt(random()) * m.r * 1.06];
      const [x, y] = [m.x + Math.cos(a) * r, Math.min(CELL * 2 - 5, m.y + Math.sin(a) * r)];
      const up = 0.5 - (y - m.y) / (2.2 * m.r);
      g.fillStyle = hsl(hue + (random() - 0.5) * 22, 22, 13 + up * 36 + random() * 9);
      g.beginPath();
      g.ellipse(x, y, 4 + random() * 4, 2.4 + random() * 2, random() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/** How much light of the street lamps reaches (x, z), 0…1. The lamps' places are fixed on their streets. */
function lampLight(roads: Road[]): (x: number, z: number) => number {
  const cell = COUNTRY.light.lampRadius * 3;
  const grid = new Map<string, [number, number][]>();
  for (const { x, z, h, side, road } of streetSites(roads, LAMPS.spacing)) {
    // under the bulb: the arm reaches back over the edge of the road
    const d = side * (roads[road][0] / 2);
    const p: [number, number] = [x - Math.sin(h) * d, z + Math.cos(h) * d];
    const k = tileOf(p[0], p[1], cell);
    const list = grid.get(k);
    if (list) list.push(p);
    else grid.set(k, [p]);
  }
  return (x, z) => {
    let sum = 0;
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const [a, b] of grid.get(tileOf(x + i * cell, z + j * cell, cell)) ?? []) sum += Math.exp(-((a - x) ** 2 + (b - z) ** 2) / COUNTRY.light.lampRadius ** 2);
    return Math.min(1, sum);
  };
}

/** What every plant is drawn with, up to `far` m away. */
function plantMaterial(far: number, map: THREE.Texture): THREE.ShaderMaterial {
  const { night, head, reach, lamp } = COUNTRY.light;
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      { map: { value: null }, far: { value: far }, night: { value: new THREE.Vector3(...night) }, lamp: { value: new THREE.Vector3(...lamp) }, head: { value: head }, reach: { value: reach } },
    ]),
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    fog: true,
    side: THREE.DoubleSide,
    // drawn after the lights that lie on the ground (whole, with depth): their sheets, a hand high, would
    // otherwise shine over the plants' feet in a straight band
    transparent: true,
    depthWrite: true,
  });
  material.uniforms.map.value = map;
  return material;
}

const QUAD = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);

/** Some grass and bushes near each other, as one instanced draw. */
function plantMesh(grass: Plant[], bushes: Plant[], material: THREE.ShaderMaterial, terrain: Ground, lamps: (x: number, z: number) => number): THREE.Mesh {
  const n = grass.length + bushes.length;
  const offset = new Float32Array(n * 3);
  const plant = new Float32Array(n * 4);
  const box = new THREE.Box3();
  const at = new THREE.Vector3();
  const add = (p: Plant, i: number, aspect: number, first: number) => {
    // a hand's breadth into the ground, so none floats on a slope
    const y = terrain.height(p.x, p.z) - 0.06;
    offset.set([p.x, y, p.z], i * 3);
    // the picture, and in its fraction whether it is mirrored
    plant.set([p.h * aspect, p.h, first + Math.min(PICTURES - 0.01, p.pick * PICTURES), lamps(p.x, p.z)], i * 4);
    box.expandByPoint(at.set(p.x, y, p.z));
  };
  grass.forEach((p, i) => add(p, i, COUNTRY.grass.aspect, 0));
  bushes.forEach((p, i) => add(p, grass.length + i, COUNTRY.bushes.aspect, PICTURES));
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = QUAD.index;
  geometry.setAttribute('position', QUAD.getAttribute('position'));
  geometry.setAttribute('uv', QUAD.getAttribute('uv'));
  geometry.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offset, 3));
  geometry.setAttribute('aPlant', new THREE.InstancedBufferAttribute(plant, 4));
  geometry.instanceCount = n;
  geometry.boundingSphere = box.expandByScalar(3).getBoundingSphere(new THREE.Sphere());
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 2;
  return mesh;
}

/** Bushes (or, if `grass`, clumps of it) that stay where they are, an instanced draw per tile. */
function planted(list: Plant[], map: THREE.Texture, terrain: Ground, lamps: (x: number, z: number) => number, grass = false): THREE.Group {
  const { far, tile: size } = COUNTRY.bushes;
  const material = plantMaterial(far, map);
  const tiles = new Map<string, Plant[]>();
  for (const p of list) {
    const k = tileOf(p.x, p.z, size);
    const tile = tiles.get(k);
    if (tile) tile.push(p);
    else tiles.set(k, [p]);
  }
  const group = new THREE.Group();
  for (const tile of tiles.values()) {
    const mesh = plantMesh(grass ? tile : [], grass ? [] : tile, material, terrain, lamps);
    farCull.add(mesh, far);
    group.add(mesh);
  }
  return group;
}

/**
 * The grass of all the open country, thicker along its roads, planted around the camera as it goes: the island has room for
 * millions of clumps, and only a few thousand are ever near. The same tile always gets the same plants.
 */
export class Fields {
  readonly group = new THREE.Group();
  /** The tiles planted so far; null where nothing grows. */
  private readonly tiles = new Map<string, THREE.Mesh | null>();
  private readonly material: THREE.ShaderMaterial;
  /** The country roads' stations in each tile. */
  private readonly roadside: ReturnType<typeof stationsByTile>;
  /** The tile being planted. */
  private planting: Generator<void> | null = null;
  private last: [number, number] | null = null;

  constructor(
    map: THREE.Texture,
    stretches: Stretch[],
    private readonly terrain: Ground,
    private readonly lamps: (x: number, z: number) => number,
    private readonly open: (x: number, z: number) => number,
    private readonly blocked: (x: number, z: number) => boolean,
  ) {
    this.material = plantMaterial(COUNTRY.field.far, map);
    this.roadside = stationsByTile(stretches);
  }

  /** Plants the tile (i, j), in steps that take about the same. */
  private *plant(i: number, j: number): Generator<void> {
    const { grass, bushes } = fieldPlants(i, j, this.open, this.blocked);
    yield;
    const stations = this.roadside.get(`${i},${j}`) ?? [];
    for (let n = 0; n < stations.length; n += 16) {
      grass.push(...roadsideGrass(i, j, stations.slice(n, n + 16), this.blocked, n));
      yield;
    }
    const mesh = grass.length + bushes.length ? plantMesh(grass, bushes, this.material, this.terrain, this.lamps) : null;
    if (mesh) this.group.add(mesh);
    this.tiles.set(`${i},${j}`, mesh);
  }

  /** Plants what is missing around (x, z), the nearest tile first: little by little, or all of it at once at the start and after a trip. */
  update(x: number, z: number) {
    const { tile, far } = COUNTRY.field;
    const jumped = !this.last || Math.hypot(x - this.last[0], z - this.last[1]) > tile;
    this.last = [x, z];
    /** From (x, z) to the nearest point of a tile. */
    const away = (i: number, j: number) => Math.hypot(Math.max(i * tile - x, 0, x - (i + 1) * tile), Math.max(j * tile - z, 0, z - (j + 1) * tile));
    const missing: { i: number; j: number; d: number }[] = [];
    for (let i = Math.floor((x - far) / tile); i <= Math.floor((x + far) / tile); i++)
      for (let j = Math.floor((z - far) / tile); j <= Math.floor((z + far) / tile); j++) {
        const d = away(i, j);
        if (d < far && !this.tiles.has(`${i},${j}`)) missing.push({ i, j, d });
      }
    missing.sort((a, b) => a.d - b.d);
    if (jumped) {
      // a tile left halfway is planted again whole
      this.planting = null;
      for (const { i, j } of missing) for (const step of this.plant(i, j)) void step;
    } else {
      // while driving, a tile takes a few frames: a step of it in each
      if (!this.planting && missing.length) this.planting = this.plant(missing[0].i, missing[0].j);
      if (this.planting?.next().done) this.planting = null;
    }
    // the ones left well behind are taken away
    for (const [k, mesh] of this.tiles) {
      const [i, j] = k.split(',').map(Number);
      if (away(i, j) < far + tile) continue;
      if (mesh) {
        this.group.remove(mesh);
        mesh.geometry.dispose();
      }
      this.tiles.delete(k);
    }
  }
}

/** Dirt along both edges: ragged over the asphalt, wider and narrower past it, down to the ground. */
function verge(stretches: Stretch[], road: Ground, terrain: Ground): THREE.Group {
  const { worn, wide, color } = COUNTRY.verge;
  const out: number[] = [];
  const random = seeded(5);
  for (const { width, at } of stretches)
    for (const side of [-1, 1]) {
      // a row every two meters: there are some twenty kilometers of it
      const rows = at.filter((_, i) => i % 2 === 0 || i === at.length - 1).map((p) => {
        const wave = 0.5 + 0.5 * Math.sin(p.s * 0.23 + side) * Math.sin(p.s * 0.071 + 2 * side);
        const inner = width / 2 - worn * (0.15 + 0.5 * wave + 0.35 * random());
        const outer = width / 2 + wide[0] + (wide[1] - wide[0]) * (0.7 * wave + 0.3 * random());
        const point = (d: number, on: Ground, up: number) => {
          const [x, z] = [p.x + p.rx * side * d, p.z + p.rz * side * d];
          return [x, on.height(x, z) + up, z];
        };
        // over the lane paint's height at the edge, then down past the asphalt's side
        return [point(inner, road, ROADS.height + 0.015), point(width / 2 - 0.02, road, ROADS.height + 0.025), point(width / 2 + 0.45, terrain, 0.05), point(outer, terrain, 0.015)];
      });
      for (let i = 0; i + 1 < rows.length; i++)
        for (let k = 0; k < 3; k++) {
          const [a, b, c, d] = [rows[i][k], rows[i][k + 1], rows[i + 1][k], rows[i + 1][k + 1]];
          out.push(...a, ...b, ...c, ...b, ...d, ...c);
        }
    }
  return tiledTriangles(out, toned(new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }), RELIEF.sidewalk));
}

/** The wooden poles, each with a crossarm, and their cables. */
function poles(sites: CountrySites['poles'], terrain: Ground): THREE.Group {
  const { height, thick, arm, sag, wood, glow, cable } = COUNTRY.poles;
  const group = new THREE.Group();
  if (!sites.length) return group;
  const post = new THREE.CylinderGeometry(thick * 0.75, thick, height + 0.4, 6).translate(0, height / 2 - 0.2, 0);
  const beam = new THREE.BoxGeometry(arm, 0.13, 0.11).translate(0, height - 0.45, thick);
  const pins = [-1, 0, 1].map((k) => new THREE.CylinderGeometry(0.035, 0.05, 0.16, 5).translate(k * (arm / 2 - 0.12), k ? height - 0.3 : height + 0.06, k ? thick : 0));
  const geometry = mergeGeometries([post, beam, ...pins].map((p) => p.toNonIndexed()));
  const material = new THREE.MeshLambertMaterial({ color: wood, emissive: glow });
  const m = new THREE.Matrix4();
  const y = new THREE.Vector3(0, 1, 0);
  const turn = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const tiles = new Map<string, CountrySites['poles']>();
  for (const p of sites) tiles.set(tileOf(p.x, p.z), [...(tiles.get(tileOf(p.x, p.z)) ?? []), p]);
  for (const tile of tiles.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, tile.length);
    tile.forEach((p, i) => mesh.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, terrain.height(p.x, p.z), p.z), turn.setFromAxisAngle(y, -Math.atan2(p.rz, p.rx)), one)));
    mesh.computeBoundingSphere();
    farCull.add(mesh);
    group.add(mesh);
  }
  // where each cable is tied on a pole: both ends of the crossarm and the top
  const ties = (p: CountrySites['poles'][number]) =>
    [-1, 0, 1].map((k) => {
      const d = k * (arm / 2 - 0.12);
      return new THREE.Vector3(p.x + p.rx * d, terrain.height(p.x, p.z) + (k ? height - 0.22 : height + 0.14), p.z + p.rz * d);
    });
  const lines: number[] = [];
  const PIECES = 8;
  for (let i = 1; i < sites.length; i++) {
    if (!sites[i].joined) continue;
    const [from, to] = [ties(sites[i - 1]), ties(sites[i])];
    from.forEach((a, k) => {
      const at = (t: number) => {
        const p = a.clone().lerp(to[k], t);
        p.y -= sag * 4 * t * (1 - t);
        return p;
      };
      for (let n = 0; n < PIECES; n++) lines.push(...at(n / PIECES).toArray(), ...at((n + 1) / PIECES).toArray());
    });
  }
  const cables = new THREE.BufferGeometry();
  cables.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
  group.add(new THREE.LineSegments(cables, new THREE.LineBasicMaterial({ color: cable })));
  return group;
}

/**
 * The countryside: that of `sites` along its roads, and the grass of all the open land (`fields`, to be
 * updated every frame). `posts` are the poles' places, for collisions; `road` is the roads' surface, and
 * `reeds` those along the river, with the ground they stand on.
 */
export function createCountry(
  sites: CountrySites,
  roads: Road[],
  road: Ground,
  terrain: Terrain,
  open: (x: number, z: number) => number,
  blocked: (x: number, z: number) => boolean,
  reeds: { plants: Plant[]; ground: Ground },
): { group: THREE.Group; posts: Flat; fields: Fields } {
  const map = paintAtlas();
  const lamps = lampLight(roads);
  const { steep } = COUNTRY.field;
  const fields = new Fields(map, sites.stretches, terrain, lamps, open, (x, z) => blocked(x, z) || terrain.slope(x, z) > steep);
  const group = new THREE.Group();
  group.add(verge(sites.stretches, road, terrain), planted(sites.bushes, map, terrain, lamps), planted(reeds.plants, map, reeds.ground, lamps, true), poles(sites.poles, terrain), fields.group);
  return { group, posts: sites.poles.flatMap((p) => [p.x, p.z]), fields };
}
