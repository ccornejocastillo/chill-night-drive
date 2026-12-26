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

/**
 * Procedural facade texture for a building kind: a dark wall with a few lit windows.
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
    for (let y = 0; y < 33; y++) {
      const busy = R() < 0.55;
      const coolFloor = R() < 0.7;
      let on = R() < 0.5;
      for (let x = 0; x < 32; x++) {
        // runs: a lit window tends to have lit neighbours
        if (R() < 0.18) on = R() < (busy ? 0.75 : 0.15);
        const lit = on && R() < 0.92;
        g.fillStyle = lit ? (coolFloor ? cool(0.55 + R() * 0.45) : warm(0.55 + R() * 0.45)) : '#0a1222';
        g.fillRect(x * 16 + 3, y * 31 + 7, 10, 17);
      }
    }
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
    for (let y = 0; y < 32; y++) {
      const floorOn = R() < 0.28;
      const warmFloor = R() < 0.35;
      for (let x = 0; x < 32; x++) {
        const on = floorOn ? R() < 0.75 : R() < 0.04;
        g.fillStyle = on ? (warmFloor ? warm(0.6 + R() * 0.4) : cool(0.55 + R() * 0.4)) : '#08142a';
        g.fillRect(x * 8 + 1, y * 16 + 2, 6, 12);
      }
    }
    g.fillStyle = 'rgba(120,180,255,0.08)';
    for (let x = 0; x < 256; x += 8) g.fillRect(x, 0, 1, 512);
  } else if (kind === 4) {
    // shophouses (the neon district): a lit shop front at street level, half of them shuttered,
    // and only a few small windows above. Texture v runs up from the ground at ~4.7 px per meter,
    // so the shop front is the bottom 3.2 m of the canvas.
    g.fillStyle = '#0a0810';
    g.fillRect(0, 0, 256, 512);
    for (let x = 0; x < 256; x += 32) {
      if (R() < 0.45) continue;
      g.fillStyle = R() < 0.75 ? warm(0.75 + R() * 0.25) : vivid(0.7);
      g.fillRect(x + 2, 512 - 13, 28, 10);
    }
    for (let y = 0; y < 30; y++)
      for (let x = 0; x < 16; x++)
        if (R() < 0.07) {
          g.fillStyle = R() < 0.8 ? warm(0.35 + R() * 0.3) : vivid(0.5);
          g.fillRect(x * 16 + 4, y * 16 + 4, 7, 6);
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
 * Fits an extruded part's texture: its walls go on with the floors of the part below (it starts
 * `from` m over the building's foot), and its roof takes one dark point of the wall between windows
 * instead of lit windows lying flat on it.
 */
function wallUvs(geo: THREE.ExtrudeGeometry, from: number) {
  const uv = geo.getAttribute('uv');
  const caps = geo.groups[0];
  for (let i = 0; i < uv.count; i++) {
    if (i >= caps.start && i < caps.start + caps.count) uv.setXY(i, 0.1, 0.1);
    else if (from) uv.setY(i, uv.getY(i) - from);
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
      wallUvs(geo, from);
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
