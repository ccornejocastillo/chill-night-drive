import * as THREE from 'three';
import { ROOFTOPS } from '../config';
import { buildingSeed, inQuad, quadSize } from '../city/massing';
import { farCull, tileOf } from '../city/tiles';
import type { BuildingKind, Flat } from '../types';
import { seeded } from './random';

// What stands on the roofs (docs/design.md §5.2): stair heads, air conditioning, water tanks,
// aerials, masts with a blinking red beacon, and a few lit signs of invented brands. All of it is
// worked out from each building's own place, so a roof always looks the same.

/** The top of a building: its (last) footprint, the height of the roof, and the building it belongs to. */
export interface Roof {
  flat: Flat;
  y: number;
  /** The building's height over the ground, meters. */
  h: number;
  kind: BuildingKind;
  /** Whether a sign of `city.json` stands on its edge already. */
  signed: boolean;
  /** The tile of its building (tiles.ts), by the middle of the whole footprint: what is on a roof is drawn with the building. */
  tile: string;
}

/** A box or a cylinder: center of its foot, size (width, height, depth) and the angle of its width on the ground. */
export interface Part {
  x: number;
  y: number;
  z: number;
  size: [w: number, h: number, d: number];
  angle: number;
}

/** What one roof carries. */
export interface Fittings {
  boxes: Part[];
  cylinders: Part[];
  /** Foot of the beacon's light, if it has a mast. */
  beacon: [x: number, y: number, z: number] | null;
}

/** The equipment of one roof; nothing on houses, civic buildings, very small roofs and footprints that are not four-cornered. */
export function fit({ flat, y, h, kind }: Roof): Fittings {
  const out: Fittings = { boxes: [], cylinders: [], beacon: null };
  if (kind === 0 || kind === 3 || flat.length !== 8 || h < ROOFTOPS.minHeight) return out;
  const [w, d] = quadSize(flat);
  if (Math.min(w, d) < ROOFTOPS.minSide) return out;
  const random = seeded(buildingSeed(flat, 1));
  const angle = Math.atan2(flat[3] - flat[1], flat[2] - flat[0]);
  const between = (a: number, b: number) => a + (b - a) * random();
  /** A box standing `up` over the roof at (a, b) meters from the first corner, kept `size` inside the edges. */
  const place = (list: Part[], a: number, b: number, size: Part['size'], up = 0) => {
    const m = 0.3;
    const u = Math.min(w - size[0] / 2 - m, Math.max(size[0] / 2 + m, a));
    const v = Math.min(d - size[2] / 2 - m, Math.max(size[2] / 2 + m, b));
    const [x, z] = inQuad(flat, u / w, v / d);
    list.push({ x, y: y + up, z, size, angle });
    return [x, z] as const;
  };

  // the head of the stairs and the lifts; a big office has a machine room
  const big = kind === 2;
  const head: Part['size'] = big ? [w * between(0.3, 0.5), between(2.6, 4), d * between(0.3, 0.5)] : [Math.min(4, w * 0.4), between(2.4, 3), Math.min(3.2, d * 0.4)];
  const [hu, hv] = [w * between(0.35, 0.65), d * between(0.35, 0.65)];
  const headed = big || random() < 0.8;
  if (headed) place(out.boxes, hu, hv, head);

  // air conditioning: a row of units along one side, where the street sees it
  const units = Math.min(big ? 6 : 4, Math.floor(w / 2.6), 1 + Math.floor(random() * (big ? 6 : 4)));
  const back = random() < 0.5;
  const first = between(1, Math.max(1, w - units * 2.2 - 1));
  for (let i = 0; i < units; i++) place(out.boxes, first + i * 2.2 + 0.8, back ? d - 1.1 : 1.1, [1.5, big ? 1.7 : 1.2, 1.1]);

  // a water tank on legs, on the middling buildings
  if (h >= ROOFTOPS.tank.from && h <= ROOFTOPS.tank.to && random() < ROOFTOPS.tank.share) {
    const [r, th, leg] = [between(1, 1.5), between(2, 2.8), between(1.4, 2.4)];
    const [a, b] = [random() < 0.5 ? r + 0.8 : w - r - 0.8, back ? r + 0.8 : d - r - 0.8];
    for (const [i, k] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) place(out.boxes, a + i * r * 0.65, b + k * r * 0.65, [0.16, leg, 0.16]);
    place(out.cylinders, a, b, [2 * r, th, 2 * r], leg);
    place(out.cylinders, a, b, [1.2 * r, 0.35, 1.2 * r], leg + th);
  }

  const { mast, aerial } = ROOFTOPS;
  if (h >= mast.minHeight && (h >= mast.always || random() < mast.share)) {
    // a mast in two lengths, with cross arms, and the beacon on its tip
    const tall = between(...mast.height);
    const foot = headed ? head[1] : 0;
    const [x, z] = place(out.boxes, hu, hv, [0.55, tall * 0.55, 0.55], foot);
    place(out.boxes, hu, hv, [0.26, tall * 0.45, 0.26], foot + tall * 0.55);
    for (const [k, arm] of [[0.5, 2.6], [0.66, 2], [0.8, 1.4]]) place(out.boxes, hu, hv, [arm, 0.16, 0.16], foot + tall * k);
    out.beacon = [x, y + foot + tall + 0.3, z];
  } else if (random() < aerial.share) {
    // a television aerial
    const tall = between(...aerial.height);
    const [a, b] = [w * between(0.2, 0.8), d * between(0.2, 0.8)];
    place(out.boxes, a, b, [0.12, tall, 0.12]);
    for (const [k, arm] of [[0.75, 1.5], [0.86, 1.2], [0.97, 0.9]]) place(out.boxes, a, b, [arm, 0.08, 0.08], tall * k);
  }
  return out;
}

/** A lit sign on a roof's edge: its middle, the way its width runs (the word reads from the outside), its size and brand. */
export interface RoofSign {
  x: number;
  y: number;
  z: number;
  angle: number;
  width: number;
  height: number;
  brand: number;
  /** The tile of its building. */
  tile: string;
}

/**
 * The brand signs: a few tall roofs, `ROOFTOPS.sign.apart` m from each other and `clear` m from the roof
 * signs of the city (`taken`: x, z). Each building's own number decides who goes first, so the choice does
 * not depend on the order of the data; offices go before the rest, so most are downtown. A sign takes two neighbouring sides of the roof, so it reads
 * from two streets.
 */
export function brandSigns(roofs: Roof[], taken: [number, number][]): RoofSign[] {
  const { minHeight, maxHeight, minSide, apart, clear, max, height, aspect } = ROOFTOPS.sign;
  const spots: [number, number][] = [];
  const out: RoofSign[] = [];
  const able = roofs
    .filter((r) => !r.signed && r.kind !== 0 && r.kind !== 3 && r.flat.length === 8 && r.h >= minHeight && r.h <= maxHeight && Math.min(...quadSize(r.flat)) >= minSide)
    .map((roof) => ({ roof, order: seeded(buildingSeed(roof.flat, 2))() }))
    .sort((a, b) => Number(b.roof.kind === 2) - Number(a.roof.kind === 2) || a.order - b.order || a.roof.flat[0] - b.roof.flat[0]);
  let count = 0;
  for (const { roof } of able) {
    if (count >= max) break;
    const f = roof.flat;
    const [cx, cz] = inQuad(f, 0.5, 0.5);
    const near = (list: [number, number][], m: number) => list.some(([x, z]) => Math.hypot(x - cx, z - cz) < m);
    if (near(spots, apart) || near(taken, clear)) continue;
    spots.push([cx, cz]);
    // brands take turns, so near signs differ
    const brand = count++ % ROOFTOPS.sign.brands.length;
    const side = Math.floor(seeded(buildingSeed(f, 3))() * 4);
    for (const k of [side, (side + 1) % 4]) {
      let [ax, az, bx, bz] = [f[2 * k], f[2 * k + 1], f[(2 * k + 2) % 8], f[(2 * k + 3) % 8]];
      // the plane's front is on the left-hand side of (-sin, cos): turn the side round if that is the roof
      const inward = -(bz - az) * (cx - ax) + (bx - ax) * (cz - az);
      if (inward > 0) [ax, az, bx, bz] = [bx, bz, ax, az];
      const len = Math.hypot(bx - ax, bz - az);
      const h = Math.min(height, (len * 1.05) / aspect);
      const angle = Math.atan2(bz - az, bx - ax);
      const [x, z] = [(ax + bx) / 2 + Math.sin(angle) * 0.4, (az + bz) / 2 - Math.cos(angle) * 0.4];
      out.push({ x, y: roof.y + ROOFTOPS.sign.lift + h / 2, z, angle, width: h * aspect, height: h, brand, tile: roof.tile });
    }
  }
  return out;
}

/** The brands' signs, one row each: a simple emblem and the name in glowing tubes, on nothing (the frame shows behind). */
function brandAtlas(): THREE.CanvasTexture {
  const { brands, aspect } = ROOFTOPS.sign;
  const ch = 128;
  const cw = ch * aspect;
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch * brands.length;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('rooftops: no 2D context');
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  brands.forEach(({ name, colors, emblem }, i) => {
    const mid = (i + 0.5) * ch;
    const [main, accent] = colors;
    const r = ch * 0.3;
    let size = ch * 0.62;
    const font = () => (g.font = `bold ${Math.floor(size)}px "Space Grotesk", sans-serif`);
    font();
    const room = cw - 2 * r - ch * 0.45;
    const measured = g.measureText(name).width;
    if (measured > room) size *= room / measured;
    font();
    const text = Math.min(room, measured);
    const left = (cw - (2 * r + ch * 0.18 + text)) / 2;
    g.shadowBlur = 12;
    g.lineWidth = 9;
    g.strokeStyle = g.fillStyle = g.shadowColor = accent;
    const cx = left + r;
    g.beginPath();
    if (emblem === 'ring') g.arc(cx, mid, r * 0.8, 0, Math.PI * 2);
    else if (emblem === 'peak') {
      g.moveTo(cx - r, mid + r * 0.75);
      g.lineTo(cx, mid - r * 0.85);
      g.lineTo(cx + r, mid + r * 0.75);
      g.closePath();
    } else if (emblem === 'bars') for (const [k, t] of [[-0.7, 0.35], [0, 0.65], [0.7, 0.95]]) {
      g.moveTo(cx + k * r, mid + r * 0.8);
      g.lineTo(cx + k * r, mid + r * 0.8 - t * 1.7 * r);
    } else for (const k of [-0.45, 0.45]) {
      // waves
      g.moveTo(cx - r, mid + k * r);
      g.bezierCurveTo(cx - r / 3, mid + (k - 0.8) * r, cx + r / 3, mid + (k + 0.8) * r, cx + r, mid + k * r);
    }
    g.stroke();
    g.fillStyle = g.shadowColor = main;
    g.fillText(name, left + 2 * r + ch * 0.18, mid + 4);
    // the tubes' hot core
    g.shadowBlur = 0;
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(255,255,255,0.55)';
    g.stroke();
    g.strokeText(name, left + 2 * r + ch * 0.18, mid + 4);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Everything on the roofs: the equipment (instanced, by tile), the beacons and the brand signs. */
export class Rooftops {
  readonly group = new THREE.Group();
  private readonly time = { value: 0 };

  constructor(roofs: Roof[], taken: [number, number][] = []) {
    const metal = new THREE.MeshLambertMaterial({ color: ROOFTOPS.color });
    const tiles = new Map<string, { boxes: Part[]; cylinders: Part[] }>();
    const tile = (key: string) => tiles.get(key) ?? tiles.set(key, { boxes: [], cylinders: [] }).get(key)!;
    const lights = new Map<string, { beacons: [number, number, number][]; signs: RoofSign[] }>();
    const lightTile = (x: number, z: number) => {
      const key = tileOf(x, z, ROOFTOPS.lightTile);
      return lights.get(key) ?? lights.set(key, { beacons: [], signs: [] }).get(key)!;
    };
    for (const roof of roofs) {
      const { boxes, cylinders, beacon } = fit(roof);
      if (!boxes.length && !cylinders.length) continue;
      const t = tile(roof.tile);
      t.boxes.push(...boxes);
      t.cylinders.push(...cylinders);
      if (beacon) lightTile(beacon[0], beacon[2]).beacons.push(beacon);
    }
    for (const s of brandSigns(roofs, taken)) {
      tile(s.tile).boxes.push(...frame(s));
      lightTile(s.x, s.z).signs.push(s);
    }

    // foot at y = 0, so a part's height grows upwards
    const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const cylinder = new THREE.CylinderGeometry(0.5, 0.5, 1, 10).translate(0, 0.5, 0);
    for (const { boxes, cylinders } of tiles.values())
      for (const [geometry, parts] of [[box, boxes], [cylinder, cylinders]] as [THREE.BufferGeometry, Part[]][])
        if (parts.length) this.group.add(instances(geometry, metal, parts));
    // the lights are culled too, but drawn as far as the buildings are (`TILES.far`), not just as far
    // as the equipment: they show through the fog long after the metal under them is gone
    const red = this.beaconMaterial();
    const letters = signMaterial();
    for (const { beacons, signs } of lights.values()) {
      if (beacons.length) this.group.add(beaconMesh(beacons, red));
      if (signs.length) this.group.add(signMesh(signs, letters));
    }
  }

  /** Advances the beacons (seconds). */
  update(seconds: number) {
    this.time.value = seconds;
  }

  /** The red lights on the masts: each one swells and fades on its own beat. */
  private beaconMaterial(): THREE.Material {
    const { color, period, low } = ROOFTOPS.beacon;
    const material = new THREE.MeshBasicMaterial({ color });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.time = this.time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aPhase;\nuniform float time;\nvarying float vOn;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
  float beat = fract(time / (${period.toFixed(2)} * (0.9 + 0.2 * aPhase)) + aPhase);
  vOn = mix(${low.toFixed(2)}, 1.0, smoothstep(0.0, 0.12, beat) * (1.0 - smoothstep(0.38, 0.6, beat)));`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vOn;')
        .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= vOn;');
    };
    return material;
  }
}

/** The beacons of one (larger) tile, drawn only near the camera. */
function beaconMesh(at: [number, number, number][], material: THREE.Material): THREE.InstancedMesh {
  const geometry = new THREE.SphereGeometry(ROOFTOPS.beacon.size, 8, 6);
  geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(Float32Array.from(at, ([x, , z]) => seeded(buildingSeed([x, z]))()), 1));
  const mesh = new THREE.InstancedMesh(geometry, material, at.length);
  const m = new THREE.Matrix4();
  at.forEach((p, i) => mesh.setMatrixAt(i, m.makeTranslation(...p)));
  mesh.computeBoundingSphere();
  farCull.add(mesh);
  return mesh;
}

/** The steel frame behind a sign: two rails and a post every few meters, down to the roof. */
function frame({ x, y, z, angle, width, height }: RoofSign): Part[] {
  const parts: Part[] = [];
  const foot = y - height / 2 - ROOFTOPS.sign.lift;
  // just behind the letters (their front is towards (-sin, cos))
  const [bx, bz] = [x + Math.sin(angle) * 0.2, z - Math.cos(angle) * 0.2];
  const posts = Math.max(2, Math.round(width / 4));
  for (let i = 0; i < posts; i++) {
    const o = (i / (posts - 1) - 0.5) * width * 0.94;
    parts.push({ x: bx + Math.cos(angle) * o, y: foot, z: bz + Math.sin(angle) * o, size: [0.18, height + ROOFTOPS.sign.lift, 0.18], angle });
  }
  for (const k of [0.1, 0.9]) parts.push({ x: bx, y: foot + ROOFTOPS.sign.lift + height * k, z: bz, size: [width, 0.14, 0.14], angle });
  return parts;
}

/** One instanced mesh of parts that share a geometry, drawn only near the camera. */
function instances(geometry: THREE.BufferGeometry, material: THREE.Material, parts: Part[]): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, parts.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  parts.forEach(({ x, y, z, size, angle }, i) => mesh.setMatrixAt(i, m.compose(p.set(x, y, z), q.setFromAxisAngle(up, -angle), s.set(...size))));
  mesh.computeBoundingSphere();
  farCull.add(mesh, ROOFTOPS.far);
  return mesh;
}

/** The brand signs' letters: each sign shows its own row of the atlas. */
function signMaterial(): THREE.Material {
  const n = ROOFTOPS.sign.brands.length;
  const material = new THREE.MeshBasicMaterial({ map: brandAtlas(), transparent: true, depthWrite: false });
  material.color.setScalar(ROOFTOPS.sign.brightness);
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aBrand;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>\n  vMapUv = vec2(uv.x, 1.0 - (aBrand + 1.0 - uv.y) / ${n.toFixed(1)});`);
  };
  return material;
}

/** The brand signs of one (larger) tile, drawn only near the camera. */
function signMesh(signs: RoofSign[], material: THREE.Material): THREE.InstancedMesh {
  const geometry = new THREE.PlaneGeometry(1, 1);
  geometry.setAttribute('aBrand', new THREE.InstancedBufferAttribute(Float32Array.from(signs, (s) => s.brand), 1));
  const mesh = new THREE.InstancedMesh(geometry, material, signs.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  signs.forEach((s, i) =>
    mesh.setMatrixAt(i, m.compose(new THREE.Vector3(s.x, s.y, s.z), q.setFromAxisAngle(up, -s.angle), new THREE.Vector3(s.width, s.height, 1))),
  );
  mesh.computeBoundingSphere();
  farCull.add(mesh);
  return mesh;
}
