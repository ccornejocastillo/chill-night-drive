import * as THREE from 'three';
import { BUILDINGS } from '../config';
import type { Building, BuildingKind, Flat, NeonSign } from '../types';
import type { Roof } from '../props/rooftops';
import { mergeGeometries } from './geometry';
import { type Tier, tiers, underSigns } from './massing';
import { Terrain } from './terrain';
import { farCull, tileOf } from './tiles';

/** Facades at least this rough are matte: Lambert shading looks the same at night and costs less than Standard. */
const MATTE = 0.8;

type Rgba = (alpha: number) => string;

/** A shop front's width on the shophouses' texture, pixels (6.4 m): 8 of them side by side. */
const SHOP_BAY = 128;

/** Light inside the shops, RGB: mostly warm white (cyan in the retro look), with a few colored ones. */
const SHOP_LIGHTS = ['255,214,160', '255,214,160', '255,190,120', '255,80,130', '150,110,255', '90,216,255'];

/**
 * One shop front at the foot of the shophouses' texture (about 20 pixels per meter, the ground at the
 * bottom edge), from pixel `x0`: a window lit from its ceiling, with its frames, a door and the goods
 * dark against the light, under an awning; or a rolled-down shutter. Dim enough that the glass keeps
 * its detail up close and the signs still carry the light.
 */
function shopFront(g: CanvasRenderingContext2D, x0: number, R: () => number) {
  const ground = g.canvas.height;
  const [left, width] = [x0 + 6, SHOP_BAY - 12];
  // a window from 0.5 to 2.7 m, the awning over it
  const [top, height] = [ground - 51, 42];
  if (R() < 0.4) {
    g.fillStyle = '#11131c';
    g.fillRect(left, top, width, ground - top);
    g.fillStyle = '#1b1f2c';
    for (let y = top; y < ground - 2; y += 4) g.fillRect(left, y, width, 1);
    return;
  }
  const light = SHOP_LIGHTS[(R() * SHOP_LIGHTS.length) | 0];
  const inside = g.createLinearGradient(0, top, 0, top + height);
  inside.addColorStop(0, `rgba(${light},0.85)`);
  inside.addColorStop(0.35, `rgba(${light},0.52)`);
  inside.addColorStop(1, `rgba(${light},0.26)`);
  g.fillStyle = inside;
  g.fillRect(left, top, width, height);
  // goods on two shelves: dark shapes against the light
  const door = left + 6 + R() * (width - 36);
  g.fillStyle = 'rgba(8,8,16,0.72)';
  for (const shelf of [top + 25, top + height]) {
    g.fillRect(left, shelf - 1, width, 1);
    for (let x = left + 2; x < left + width - 6; ) {
      const w = 3 + R() * 7;
      const h = 4 + R() * 9;
      if (R() < 0.7) g.fillRect(x, shelf - h, w, h);
      x += w + 1 + R() * 4;
    }
  }
  // the door: clear glass down to the ground
  g.fillStyle = '#0a0810';
  g.fillRect(door - 2, top, 24, ground - top);
  g.fillStyle = `rgba(${light},0.5)`;
  g.fillRect(door, top + 2, 20, ground - top - 6);
  // window frames
  g.fillStyle = '#0a0810';
  for (let x = left + 28; x < left + width - 8; x += 29) if (x < door - 4 || x > door + 24) g.fillRect(x, top, 2, height);
  // the awning, with a thin line of light along its edge
  g.fillStyle = '#1a1826';
  g.fillRect(left - 3, top - 9, width + 6, 9);
  g.fillStyle = `rgba(${light},0.75)`;
  g.fillRect(left - 3, top - 1, width + 6, 1.5);
}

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
 * Procedural facade texture for a building kind: a dark wall with a few lit windows.
 * The same texture is used as color and emissive map, so lit windows glow (and bloom) at night.
 */
function facadeTexture(kind: BuildingKind | 'tower'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  // the shophouses' is finer: their shop fronts are seen from the sidewalk
  c.width = kind === 4 ? 1024 : kind === 'tower' ? 512 : 256;
  c.height = kind === 4 ? 2048 : kind === 'tower' ? 1024 : 512;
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
    lobby(g, 64, 31, R);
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
    lobby(g, 32, 16, R);
  } else if (kind === 4) {
    // shophouses (the neon district): shop fronts at street level, some of them shuttered, and
    // only a few small, dim windows above
    g.fillStyle = '#0a0810';
    g.fillRect(0, 0, c.width, c.height);
    for (let x = 0; x < c.width; x += SHOP_BAY) shopFront(g, x, R);
    for (let y = 0; y < 30; y++)
      for (let x = 0; x < 16; x++)
        if (R() < 0.07) {
          g.fillStyle = R() < 0.8 ? warm(0.35 + R() * 0.3) : vivid(0.5);
          g.fillRect(x * 64 + 16, y * 64 + 16, 28, 24);
        }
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
  t.repeat.set(1 / 51, kind === 0 ? 1 / 100 : 1 / 109);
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
 * with one of the city's roof `signs` on their edge. Returns the roofs too, for what stands on them.
 */
export function createBuildings(blds: Building[], terrain = Terrain.flat, signs: NeonSign[] = []): { group: THREE.Group; roofs: Roof[] } {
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
  const signed = underSigns(blds, signs);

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
    parts.forEach((part, k) => {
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
    const tex = facadeTexture(kind === TOWER ? 'tower' : (kind as BuildingKind));
    const look = { color: style.color, map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: style.emissive };
    // matte facades get the cheaper Lambert shading; glass offices and towers keep their sheen
    const material =
      style.roughness >= MATTE
        ? new THREE.MeshLambertMaterial(look)
        : new THREE.MeshStandardMaterial({ ...look, roughness: style.roughness, metalness: style.roughness < 0.5 ? 0.4 : 0 });
    for (const list of tiles.values()) {
      const mesh = new THREE.Mesh(mergeGeometries(list), material);
      farCull.add(mesh);
      group.add(mesh);
    }
  });

  if (crowns.length) group.add(new THREE.Mesh(mergeGeometries(crowns), new THREE.MeshBasicMaterial({ color: BUILDINGS.crownColor })));

  return { group, roofs };
}
