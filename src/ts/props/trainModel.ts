import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TRAINS } from '../config';
import { painted } from './paint';
import { seeded } from './random';

// The Coast Line's train (docs/design.md §5.7), of our own design: three cars with rounded shoulders, three pairs of
// doors a side, and a cab at each end. A car goes along x, on the rails at y 0, its middle at the origin. Its sides
// and fronts are pictures, one of the paint and one of what is lit inside; the rest is colored geometry.

const PIXELS = { w: 2048, h: 512, side: 256 };

/** A car's two parts: the ones with a picture, and the rest. */
export interface CarModel {
  skin: THREE.BufferGeometry;
  rest: THREE.BufferGeometry;
}

/** `cab`: whether its front (+x) is a cab. */
export function carModel(cab: boolean): CarModel {
  const { car, width, floor, eaves, roof, rake } = TRAINS.body;
  const [l, w] = [car / 2, width / 2];
  const position: number[] = [];
  const uv: number[] = [];
  /** A four-sided face (corners: bottom left, bottom right, top left, top right, as seen) with part of the picture. */
  const face = (c: number[][], u0: number, u1: number, v0: number, v1: number) => {
    const at = [[u0, v0], [u1, v0], [u0, v1], [u1, v1]];
    for (const i of [0, 1, 2, 1, 3, 2]) {
      position.push(...c[i]);
      uv.push(...at[i]);
    }
  };
  const nose = cab ? l - 0.02 : l;
  const lean = cab ? rake : 0;
  // the sides are the picture's top half, the front a piece of its bottom half
  face([[-l, floor, w], [nose, floor, w], [-l, eaves, w], [nose - lean, eaves, w]], 0, 1, 0.5, 1);
  face([[nose, floor, -w], [-l, floor, -w], [nose - lean, eaves, -w], [-l, eaves, -w]], 0, 1, 0.5, 1);
  if (cab) {
    const [u, v] = [PIXELS.side / PIXELS.w, 0.5];
    face([[l, floor, w], [l, floor, -w], [l - lean, eaves, w], [l - lean, eaves, -w]], 0, u, 0, v);
  }
  const skin = new THREE.BufferGeometry();
  skin.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  skin.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  skin.computeVertexNormals();

  const { shell, under, dark, metal } = TRAINS.colors;
  const parts: THREE.BufferGeometry[] = [];
  const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number, color: number) => parts.push(painted(new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z), color));
  // the roof: rounded shoulders, a little lower at a cab's front
  const n = 8;
  const arc = Array.from({ length: n + 1 }, (_, i) => {
    const a = (i / n) * Math.PI;
    return [Math.cos(a) * w, eaves + Math.sin(a) ** 0.7 * (roof - eaves)];
  });
  const top: number[] = [];
  const front = l - lean;
  for (let i = 0; i < n; i++) {
    const [[z0, y0], [z1, y1]] = [arc[i], arc[i + 1]];
    top.push(-l, y0, z0, front, y0, z0, -l, y1, z1, -l, y1, z1, front, y0, z0, front, y1, z1);
    for (const [x, k] of [[-l, 1], [front, -1]]) top.push(x, eaves, 0, ...(k > 0 ? [x, y0, z0, x, y1, z1] : [x, y1, z1, x, y0, z0]));
  }
  const cover = new THREE.BufferGeometry();
  cover.setAttribute('position', new THREE.Float32BufferAttribute(top, 3));
  cover.computeVertexNormals();
  parts.push(painted(cover, shell));
  // the ends without a cab, the floor, and the way through to the next car
  for (const s of cab ? [-1] : [-1, 1]) {
    box(0.06, eaves - floor, width, s * (l - 0.03), (floor + eaves) / 2, 0, dark);
    box(0.5, 2.1, 1.3, s * (l + 0.2), floor + 1.1, 0, dark);
  }
  box(car - 0.1, 0.12, width - 0.06, 0, floor, 0, under);
  // what hangs under it, and the air conditioning on its roof
  for (const [x, s] of [[-2.6, 3.2], [1.9, 2.4]]) box(s, 0.55, width - 0.5, x, floor - 0.3, 0, dark);
  for (const x of [-4.6, 3.6]) box(3.1, 0.26, 1.7, x, roof + 0.1, 0, under);
  // the bogies
  for (const b of [-1, 1]) {
    const x = b * TRAINS.body.bogie;
    box(3, 0.28, 2, x, 0.56, 0, dark);
    for (const a of [-1.05, 1.05])
      for (const z of [-0.75, 0.75]) parts.push(painted(new THREE.CylinderGeometry(0.43, 0.43, 0.13, 14).rotateX(Math.PI / 2).translate(x + a, 0.43, z), metal));
  }
  if (cab) {
    // the bumper, and the lamps' housings
    box(0.3, 0.42, width - 0.3, l - 0.02, floor - 0.12, 0, dark);
    for (const s of [-1, 1]) box(0.1, 0.24, 0.5, l + 0.01, floor + 0.5, s * TRAINS.lamps.aside, dark);
  } else {
    // the arm that takes the current from the wire
    const reach = TRAINS.body.wire - roof;
    const arm = (x0: number, y0: number, x1: number, y1: number) => {
      const d = Math.hypot(x1 - x0, y1 - y0);
      for (const z of [-0.3, 0.3]) parts.push(painted(new THREE.BoxGeometry(d, 0.05, 0.05).rotateZ(Math.atan2(y1 - y0, x1 - x0)).translate((x0 + x1) / 2, (y0 + y1) / 2, z), metal));
    };
    box(1.5, 0.14, 1.2, 0, roof + 0.1, 0, dark);
    arm(0.7, roof + 0.15, -0.5, roof + reach * 0.55);
    arm(-0.5, roof + reach * 0.55, 0.45, roof + reach - 0.04);
    box(0.24, 0.05, 1.5, 0.45, TRAINS.body.wire - 0.02, 0, metal);
  }
  return { skin, rest: mergeGeometries(parts) };
}

/** The pictures: the paint, and the light from inside. */
export function trainPictures(): { paint: THREE.CanvasTexture; light: THREE.CanvasTexture } {
  const { car, width, floor, eaves } = TRAINS.body;
  const { base, band, stripe, skirt, seam, glass, inside, seat, people, sign, night } = TRAINS.picture;
  const { w, h, side } = PIXELS;
  const make = () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const c = canvas.getContext('2d')!;
    c.fillStyle = '#000';
    c.fillRect(0, 0, w, h);
    return { canvas, c };
  };
  const [paint, light] = [make(), make()];
  const [px, py] = [w / car, side / (eaves - floor)];
  const random = seeded(17);
  /** A piece of a side, in meters from its left end and up from the floor. */
  const rect = (c: CanvasRenderingContext2D, x: number, y: number, sx: number, sy: number, color: string) => {
    c.fillStyle = color;
    c.fillRect(x * px, side - (y + sy) * py, sx * px, sy * py);
  };
  const p = paint.c;
  rect(p, 0, 0, car, eaves - floor, base);
  rect(p, 0, 0, car, 0.3, skirt);
  rect(p, 0, 0.52, car, 0.2, stripe);
  rect(p, 0, 0.76, car, 0.05, band);
  rect(p, 0, 2.3, car, 0.09, stripe);
  /** A window, and what shows through it. */
  const pane = (x: number, y: number, sx: number, sy: number, door: boolean) => {
    rect(p, x - 0.05, y - 0.05, sx + 0.1, sy + 0.1, seam);
    rect(p, x, y, sx, sy, glass);
    const c = light.c;
    c.save();
    c.beginPath();
    c.rect(x * px, side - (y + sy) * py, sx * px, sy * py);
    c.clip();
    // brighter up by the ceiling's lamps
    const g = c.createLinearGradient(0, side - (y + sy) * py, 0, side - y * py);
    inside.forEach((color, i) => g.addColorStop(i / (inside.length - 1), color));
    c.fillStyle = g;
    c.fillRect(x * px, side - (y + sy) * py, sx * px, sy * py);
    if (!door) {
      // the windows across the car, the straps, the backs of the seats and a few people going home
      for (let k = 0; k < 2; k++) rect(c, x + 0.15 + k * (sx / 2), y + 0.28, sx / 2 - 0.3, sy * 0.5, 'rgba(14, 26, 48, 0.42)');
      for (let k = 0.2; k < sx; k += 0.42) rect(c, x + k, y + sy - 0.3, 0.035, 0.3, 'rgba(20, 28, 44, 0.6)');
      rect(c, x, y, sx, 0.2, seat);
      for (let k = 0.25; k < sx - 0.2; k += 0.5) {
        if (random() > 0.34) continue;
        c.fillStyle = people[Math.floor(random() * people.length)];
        const [cx, cy] = [(x + k) * px, side - (y + 0.44) * py];
        c.beginPath();
        c.ellipse(cx, cy, 0.1 * px, 0.13 * py, 0, 0, 7);
        c.fill();
        c.beginPath();
        c.ellipse(cx, cy + 0.36 * py, 0.21 * px, 0.25 * py, 0, 0, 7);
        c.fill();
      }
    }
    c.restore();
  };
  // three pairs of doors, and the windows between them
  const doors = [3.3, car / 2, car - 3.3];
  for (const d of doors) {
    for (const x of [d - 0.72, d, d + 0.72]) rect(p, x - 0.015, 0.02, 0.03, 2.2, seam);
    for (const x of [d - 0.6, d + 0.12]) pane(x, 0.95, 0.48, 1.05, true);
  }
  const between = [[0.55, 2.25], [4.4, 8.9], [11.1, 15.6], [17.75, 19.45]];
  for (const [a, b] of between) {
    const n = Math.max(1, Math.round((b - a) / 2.2));
    for (let i = 0; i < n; i++) pane(a + ((b - a) * i) / n + 0.06, 1.0, (b - a) / n - 0.12, 1.0, false);
  }

  // the front: a wide window over a dark mask, the line's name over it, the stripes going round
  const fx = side / width;
  const front = (c: CanvasRenderingContext2D, x: number, y: number, sx: number, sy: number, color: string) => {
    c.fillStyle = color;
    c.fillRect(x * fx, h - (y + sy) * py, sx * fx, sy * py);
  };
  front(p, 0, 0, width, eaves - floor, base);
  front(p, 0, 0, width, 0.3, skirt);
  front(p, 0, 0.52, width, 0.2, stripe);
  front(p, 0, 0.76, width, 0.05, band);
  front(p, 0.12, 0.92, width - 0.24, 1.44, seam);
  front(p, 0.22, 1.02, width - 0.44, 0.94, glass);
  const c = light.c;
  // a dim cab, the driver in it, and the lit sign
  front(c, 0.22, 1.02, width - 0.44, 0.94, 'rgb(17, 25, 38)');
  c.fillStyle = 'rgb(5, 8, 13)';
  c.beginPath();
  c.ellipse(0.85 * fx, h - 1.38 * py, 0.13 * fx, 0.16 * py, 0, 0, 7);
  c.ellipse(0.85 * fx, h - 1.02 * py, 0.28 * fx, 0.22 * py, 0, 0, 7);
  c.fill();
  front(c, 0.62, 2.03, width - 1.24, 0.27, 'rgb(6, 10, 14)');
  c.fillStyle = sign;
  c.font = `600 ${Math.round(0.22 * py)}px "Space Grotesk", sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('COAST LINE', (width / 2) * fx, h - 2.16 * py, (width - 1.4) * fx);
  // the night's own light on the paint, so it shows where no lamp does
  c.globalCompositeOperation = 'lighter';
  c.globalAlpha = night;
  c.drawImage(paint.canvas, 0, 0);

  const texture = (canvas: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  return { paint: texture(paint.canvas), light: texture(light.canvas) };
}
