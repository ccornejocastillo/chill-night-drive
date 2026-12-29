import * as THREE from 'three';
import { BUILDINGS, MIRROR, SHOPHOUSES, WET } from '../config';
import { AROUND, mirrorUniforms, NIGHT_SKY } from '../scene/nightMirror';
import { SOFT_CLIP } from '../scene/softClip';
import type { Building, BuildingKind, Flat, NeonSign } from '../types';
import type { Roof } from '../props/rooftops';
import { type Bay, bayLights, streetBays } from './bays';
import { mergeGeometries } from './geometry';
import { type Tier, tiers, underSigns } from './massing';
import { ShophouseFacades, type ShopWindow, shophouseGeometry, shophouseTexture, shopWindows } from './shophouse';
import { Terrain } from './terrain';
import { farCull, tileOf } from './tiles';

/** Facades at least this rough are matte; the others are glass, and mirror the night. */
const MATTE = 0.8;

/** A bay of a tower or an office by a street, with the light of its lobby and of the floors over it. */
export type LitBay = Bay & { lobby: THREE.Color; floors: THREE.Color };

const GLASS_VARYINGS = /* glsl */ `
#ifdef GLASS
  varying vec3 vWall;
  varying vec3 vOut;
#endif`;

// (buildings stand unturned in the world, so their normals are the world's)
const GLASS_VERTEX = /* glsl */ `
#ifdef GLASS
  vWall = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vOut = normal;
#endif`;

/** GLSL: `glassMirror()`, what a glass wall shows of the night: the sky, and a street of towers opposite. */
const GLASS_MIRROR = /* glsl */ `
#ifdef GLASS
  uniform sampler2D towers;
  ${NIGHT_SKY}
  ${AROUND}
  // pane is the facade's own color there: the panes are a little lighter than the frames, which mirror nothing
  vec3 glassMirror(float pane) {
    if (vOut.y > 0.5) return vec3(0.0);
    vec3 look = normalize(vWall - cameraPosition);
    float front = abs(dot(look, vOut));
    float shine = mix(${MIRROR.glass.front.toFixed(3)}, ${MIRROR.glass.glance.toFixed(3)}, pow(1.0 - front, 2.0));
    vec3 back = reflect(look, vOut);
    // each pane, some 1.6 m wide and a floor high, hangs a little askew, so the picture breaks from one to the next
    vec2 at = floor(vec2(vWall.x + vWall.z, vWall.y * 0.5) * 0.62);
    float askew = (fract(sin(dot(at, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * ${(2 * MIRROR.glass.tilt).toFixed(3)};
    float up = clamp(back.y + askew, 0.0, 1.0);
    vec4 opposite = texture2D(towers, vec2(around(back) + askew * 0.3 + (vWall.x + vWall.z) * 0.002, up));
    // looking down on it, the glass shows the dark street
    return shine * smoothstep(0.008, 0.015, pane) * smoothstep(-0.15, 0.05, back.y) * (nightSky(up) * opposite.a + opposite.rgb * opposite.rgb * ${MIRROR.glass.towers.toFixed(3)});
  }
#endif`;

type Rgba = (alpha: number) => string;

/**
 * Which of `n` bays of a ground floor are lit: about two in three, and never two dark ones side by side
 * (nor the last and the first, as the texture repeats), so no building stands on a dark street front.
 */
export function litBays(n: number, R: () => number): boolean[] {
  const lit = Array.from({ length: n }, () => R() < 0.6);
  for (let i = 0; i < n; i++) if (!lit[i] && !lit[(i + n - 1) % n]) lit[i] = true;
  return lit;
}

/**
 * The ground floor of the towers and offices, in the bottom `floor` pixels of the texture: glass bays
 * `bay` pixels wide, the lit ones softly, as lobbies are at night. Every building of a kind shares its
 * texture, so when chance alone lit this floor whole streets of downtown came out dark on some loads.
 */
function lobby(g: CanvasRenderingContext2D, bay: number, floor: number, R: () => number) {
  const { width, height } = g.canvas;
  const panes = 4;
  const [top, tall] = [height - floor * 0.86, floor * 0.76];
  litBays(width / bay, R).forEach((lit, i) => {
    const light = R() < 0.6 ? '255,214,160' : '205,230,255';
    const strength = 0.24 + R() * 0.14;
    const glow = g.createLinearGradient(0, top, 0, top + tall);
    glow.addColorStop(0, `rgba(${light},${strength * 1.4})`);
    glow.addColorStop(1, `rgba(${light},${strength * 0.7})`);
    for (let p = 0; p < panes; p++) {
      const w = bay / panes;
      g.fillStyle = lit ? glow : '#0a1222';
      g.fillRect(i * bay + p * w + w * 0.08, top, w * 0.84, tall);
    }
  });
}

/**
 * Procedural facade texture for a building kind: a dark wall with a few lit windows. (The shophouses
 * have facades of their own, see shophouse.ts.)
 * The same texture is used as color and emissive map, so lit windows glow (and bloom) at night.
 */
function facadeTexture(kind: BuildingKind | 'tower'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = kind === 'tower' ? 512 : 256;
  c.height = kind === 'tower' ? 1024 : 512;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D canvas not available');
  const R = Math.random;
  const warm: Rgba = (a) =>
    R() < 0.55
      ? `rgba(255,${165 + ((R() * 30) | 0)},${80 + ((R() * 30) | 0)},${a})` // amber
      : `rgba(255,${215 + ((R() * 20) | 0)},${165 + ((R() * 30) | 0)},${a})`; // warm white
  const cool: Rgba = (a) => `rgba(${200 + ((R() * 30) | 0)},${225 + ((R() * 20) | 0)},255,${a})`;
  const vivid: Rgba = (a) => `rgba(${['190,110,255', '80,255,170', '255,80,200', '120,140,255'][(R() * 4) | 0]},${a})`;

  if (kind === 'tower') {
    // towers: many small windows, about 1.6 m apart on floors 3.3 m high, lit in long runs on
    // the floors still in use, mostly cool white
    g.fillStyle = '#05080f';
    g.fillRect(0, 0, 512, 1024);
    // the bottom row is the lobby; one of the three floors over it is always in use
    const inUse = 29 + ((R() * 3) | 0);
    for (let y = 0; y < 32; y++) {
      const busy = R() < 0.55 || y === inUse;
      const coolFloor = R() < 0.7;
      let on = R() < 0.5 || y === inUse;
      for (let x = 0; x < 32; x++) {
        // runs: a lit window tends to have lit neighbours
        if (R() < 0.18) on = R() < (busy ? 0.75 : 0.15);
        const lit = on && R() < 0.92;
        g.fillStyle = lit ? (coolFloor ? cool(0.55 + R() * 0.45) : warm(0.55 + R() * 0.45)) : '#0a1222';
        g.fillRect(x * 16 + 3, y * 31 + 7, 10, 17);
      }
    }
    lobby(g, c.width / BUILDINGS.facade.bays, 31, R);
  } else if (kind === 0) {
    // houses: few, large, warm windows
    g.fillStyle = '#0c0a10';
    g.fillRect(0, 0, 256, 512);
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 16; x++)
        if (R() < 0.14) {
          g.fillStyle = warm(0.7 + R() * 0.3);
          g.fillRect(x * 16 + 3, y * 16 + 4, 10, 9);
        }
  } else if (kind === 1) {
    // apartments: medium windows and balcony bands
    g.fillStyle = '#070a12';
    g.fillRect(0, 0, 256, 512);
    for (let y = 0; y < 32; y++) {
      g.fillStyle = '#0d111c';
      g.fillRect(0, y * 16 + 13, 256, 3);
      for (let x = 0; x < 16; x++)
        if (R() < 0.24) {
          const q = R();
          g.fillStyle = q < 0.05 ? vivid(0.8) : q < 0.82 ? warm(0.55 + R() * 0.45) : cool(0.5 + R() * 0.4);
          g.fillRect(x * 16 + 2, y * 16 + 3, 12, 9);
        }
    }
  } else if (kind === 2) {
    // offices: glass curtain wall, whole floors lit at once
    g.fillStyle = '#050b16';
    g.fillRect(0, 0, 256, 512);
    const inUse = 28 + ((R() * 3) | 0);
    for (let y = 0; y < 31; y++) {
      const floorOn = R() < 0.28 || y === inUse;
      const warmFloor = R() < 0.35;
      for (let x = 0; x < 32; x++) {
        const on = floorOn ? R() < 0.75 : R() < 0.04;
        g.fillStyle = on ? (warmFloor ? warm(0.6 + R() * 0.4) : cool(0.55 + R() * 0.4)) : '#08142a';
        g.fillRect(x * 8 + 1, y * 16 + 2, 6, 12);
      }
    }
    g.fillStyle = 'rgba(120,180,255,0.08)';
    for (let x = 0; x < 256; x += 8) g.fillRect(x, 0, 1, 512);
    lobby(g, c.width / BUILDINGS.facade.bays, 16, R);
  } else {
    // civic (universities, churches, public buildings): facade lit from below
    const gr = g.createLinearGradient(0, 512, 0, 0);
    gr.addColorStop(0, '#24191a');
    gr.addColorStop(1, '#0b090e');
    g.fillStyle = gr;
    g.fillRect(0, 0, 256, 512);
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 16; x++)
        if (R() < 0.18) {
          g.fillStyle = warm(0.6 + R() * 0.4);
          g.fillRect(x * 16 + 5, y * 16 + 2, 6, 12);
        }
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  // extrude UVs are in meters: one texture tile covers ~51 m wide and ~100 m tall
  t.repeat.set(1 / BUILDINGS.facade.width, kind === 0 ? 1 / 100 : 1 / 109);
  // small windows far away: mipmaps alone would blur them into a gray wall
  t.anisotropy = 8;
  return t;
}

/** The middle of a footprint's corners. */
function middle(flat: Flat): [number, number] {
  let [x, z] = [0, 0];
  const n = flat.length / 2;
  for (let i = 0; i + 1 < flat.length; i += 2) {
    x += flat[i] / n;
    z += flat[i + 1] / n;
  }
  return [x, z];
}

/** A footprint extruded `depth` m (still lying in shape space, x and -z), or null if it is degenerate. */
function extrude(flat: Flat, depth: number): THREE.ExtrudeGeometry | null {
  const shape = new THREE.Shape();
  for (let i = 0; i + 1 < flat.length; i += 2) {
    // shape space is (x, -z); rotating by -90° around X maps it back onto the ground
    if (i === 0) shape.moveTo(flat[i], -flat[i + 1]);
    else shape.lineTo(flat[i], -flat[i + 1]);
  }
  try {
    return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  } catch {
    return null;
  }
}

/**
 * Fits an extruded part's texture (before it is stood up). On its walls the texture runs up from the
 * ground, which is its bottom edge: the part starts `from` m over the foot of the walls, and the foot
 * `sunk` m under the ground, so a shop front stands on the sidewalk and the parts over a setback go on
 * with the floors below. Its roof takes one dark point of the wall between windows instead of lit
 * windows lying flat on it.
 */
export function wallUvs(geo: THREE.ExtrudeGeometry, from: number, sunk: number) {
  const uv = geo.getAttribute('uv');
  const caps = geo.groups[0];
  for (let i = 0; i < uv.count; i++) {
    if (i >= caps.start && i < caps.start + caps.count) uv.setXY(i, 0.1, 0.1);
    // three.js gives walls 1 − height: read as it is, the texture hangs upside down
    else uv.setY(i, from - sunk + 1 - uv.getY(i));
  }
}

/**
 * Buildings extruded from their OSM footprints, merged into one mesh per kind and tile (so only the
 * tiles near and in front of the camera are drawn, see tiles.ts). Apartment and office
 * buildings from `BUILDINGS.tower.minHeight` up are towers, with many small windows. Office towers
 * over 35 m get a cyan light crown. Tall buildings step back on their way up (massing.ts), except those
 * with one of the city's roof `signs` on their edge. The neon district's shophouses open onto the
 * streets: `onStreet` tells which points are within `reach` m of one. Returns the roofs too, for what stands
 * on them, and, for their reflections on the street, the windows of the open shops and the bays of the towers
 * and offices, with their light.
 */
export function createBuildings(
  blds: Building[],
  terrain = Terrain.flat,
  signs: NeonSign[] = [],
  onStreet: (x: number, z: number, reach: number) => boolean = () => true,
): { group: THREE.Group; roofs: Roof[]; windows: (ShopWindow & { light: THREE.Color })[]; bays: LitBay[] } {
  const group = new THREE.Group();
  // one bucket per kind (towers last), each split by tile
  const buckets: Map<string, THREE.BufferGeometry[]>[] = [0, 1, 2, 3, 4, 5].map(() => new Map());
  const TOWER = 5;
  const add = (kind: number, tile: string, geo: THREE.BufferGeometry) => {
    const list = buckets[kind].get(tile);
    if (list) list.push(geo);
    else buckets[kind].set(tile, [geo]);
  };
  const crowns: THREE.BufferGeometry[] = [];
  const roofs: Roof[] = [];
  const open: ShopWindow[] = [];
  const bays: LitBay[] = [];
  /** The bays by a street, by bucket, until their facade is drawn. */
  const byStreet = new Map<number, Bay[]>();
  const { map: shopMap, lights } = shophouseTexture();
  const signed = underSigns(blds, signs);
  const shophouses = new ShophouseFacades((x, z) => onStreet(x, z, SHOPHOUSES.street), (x, z) => terrain.height(x, z));

  blds.forEach(([h, flat, kind], b) => {
    const [cx, cz] = middle(flat);
    // on a slope a building stands on the lowest ground under it, its walls starting a little below
    // (so the uphill side is buried, not floating), and its height counts from the highest corner
    let low = 0;
    let rise = 0;
    if (!terrain.isFlat) {
      let high = -Infinity;
      low = Infinity;
      for (let i = 0; i + 1 < flat.length; i += 2) {
        const g = terrain.height(flat[i], flat[i + 1]);
        low = Math.min(low, g);
        high = Math.max(high, g);
      }
      low -= BUILDINGS.sink;
      rise = high - low;
    }
    const top = low + rise + h;
    const parts: Tier[] = signed.has(b) ? [{ flat, from: 0, to: h }] : tiers(h, flat);
    const bucket = (kind === 1 || kind === 2) && h >= BUILDINGS.tower.minHeight ? TOWER : kind;
    const tile = tileOf(cx, cz);
    if (bucket === TOWER || bucket === 2) {
      const here = streetBays(flat, (x, z) => onStreet(x, z, WET.lobbies.street));
      byStreet.set(bucket, [...(byStreet.get(bucket) ?? []), ...here]);
    }
    if (kind === 4) {
      const panels = shophouses.layout(parts, low, low + rise);
      open.push(...shopWindows(panels));
      add(4, tile, shophouseGeometry(panels, parts, low + rise));
    } else parts.forEach((part, k) => {
      // the first part starts at the foot of the walls, the ones over it on the roof below
      const from = k === 0 ? 0 : rise + part.from;
      const geo = extrude(part.flat, rise + part.to - from);
      if (!geo) return; // degenerate footprint
      wallUvs(geo, from, terrain.isFlat ? 0 : BUILDINGS.sink);
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, low + from, 0);
      add(bucket, tile, geo);
    });
    const last = parts[parts.length - 1].flat;
    roofs.push({ flat: last, y: top, h, kind, signed: signed.has(b), tile });

    if (kind === 2 && h > BUILDINGS.crownMinHeight) {
      const crown = extrude(last, 0.7);
      if (crown) {
        // round the middle of the part it crowns
        const [mx, mz] = middle(last);
        crown.rotateX(-Math.PI / 2);
        crown.translate(-mx, 0, -mz);
        crown.scale(1.02, 1, 1.02);
        crown.translate(mx, top - 1.6, mz);
        crowns.push(crown);
      }
    }
  });

  buckets.forEach((tiles, kind) => {
    if (!tiles.size) return;
    const style = kind === TOWER ? BUILDINGS.tower : BUILDINGS.kinds[kind];
    const tex = kind === 4 ? shopMap : facadeTexture(kind === TOWER ? 'tower' : (kind as BuildingKind));
    const walls = byStreet.get(kind);
    if (walls) {
      // (a floor is one of 32 or so in the texture: the lobby, then the three over it)
      const [lobbies, floors] = [bayLights(tex.image, 0, 1 / 32), bayLights(tex.image, 1 / 32, 4 / 32)].map((lights) => lights.map((c) => c.multiplyScalar(style.emissive)));
      for (const b of walls) bays.push({ ...b, lobby: lobbies[b.bay], floors: floors[b.bay] });
    }
    const look = { color: style.color, map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: style.emissive };
    // every facade gets the cheap Lambert shading; the glass of offices and towers mirrors the night over it
    const glass = style.roughness < MATTE;
    const material = new THREE.MeshLambertMaterial(look);
    if (glass) material.defines = { GLASS: '' };
    material.onBeforeCompile = (shader) => {
      if (glass) shader.uniforms.towers = mirrorUniforms().towers;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${GLASS_VARYINGS}`).replace('#include <project_vertex>', `#include <project_vertex>\n${GLASS_VERTEX}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${SOFT_CLIP}\n${GLASS_VARYINGS}\n${GLASS_MIRROR}`)
        // the lit windows are far brighter than the screen can show: they keep their color
        .replace('#include <opaque_fragment>', '#ifdef GLASS\n  outgoingLight += glassMirror(sampledDiffuseColor.b);\n#endif\noutgoingLight = softClip(outgoingLight);\n#include <opaque_fragment>');
    };
    for (const list of tiles.values()) {
      const mesh = new THREE.Mesh(mergeGeometries(list), material);
      farCull.add(mesh);
      group.add(mesh);
    }
  });

  if (crowns.length) group.add(new THREE.Mesh(mergeGeometries(crowns), new THREE.MeshBasicMaterial({ color: BUILDINGS.crownColor })));

  return { group, roofs, windows: open.map((w) => ({ ...w, light: lights[w.front] })), bays };
}
