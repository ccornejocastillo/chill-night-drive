import * as THREE from 'three';
import { CAMERA, COCKPIT, FRAME } from '../config';
import { type Dial, dialAngle, dialTexture } from './dials';
import { gloveOnWheel, sleeve } from './hands';
import { MirrorPicture } from './mirrors';
import { lightRide, outlineMaterial, Shape, solidMaterial, type V3 } from './shape';

// The car's cabin as the driver sees it, in simple solids (docs/design.md §5.5): a 1980s sedan, its parts
// traced from the drawing the game had before (`cabin9.webp`, in git's history), each at its own distance. Axes from the
// driver's eyes: +x ahead, +y up, +z right, meters.

const CASE = 0x343b41;
const SOFT = 0x272c31;
const DARK = 0x181d22;
const INK = 0x0c0e11;
const TRIM = 0x565c64;
const DOOR = 0x1e2327;
const LAMP = 0x3e1216;
const WHEEL = 0x14181d;

/** Pixels of the drawing's frame to a meter, at a meter ahead. */
const FOCAL = FRAME.height / 2 / Math.tan((CAMERA.fov * Math.PI) / 360);

/** The point `d` m ahead that shows at (px, py) of the drawing's 1376×768 frame. */
const at = (px: number, py: number, d: number): V3 => [d, ((FRAME.height / 2 - py) / FOCAL) * d, ((px - FRAME.width / 2) / FOCAL) * d];

type Outline = [number, number][];

/** A box of the drawing with rounded corners, as an outline. */
function box(x0: number, y0: number, x1: number, y1: number, r = 6): Outline {
  const out: Outline = [];
  // small corners are bent once, large ones three times
  const bends = r > 6 ? 3 : 1;
  for (const [cx, cy, a] of [[x1 - r, y0 + r, -90], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, 90], [x0 + r, y0 + r, 180]])
    for (let k = 0; k <= bends; k++) {
      const t = ((a + (k * 90) / bends) * Math.PI) / 180;
      out.push([cx + Math.cos(t) * r, cy + Math.sin(t) * r]);
    }
  return out;
}

/** A panel traced from the drawing, `d` m ahead and facing the driver, `thick` m deep, with softened edges. */
function panel(s: Shape, outline: Outline, d: number, thick: number, color: number, hole?: Outline, bevel = 0.003) {
  const flat = (o: Outline) => o.map(([x, y]) => at(x, y, d)).map((p) => new THREE.Vector2(p[2], p[1]));
  const shape = new THREE.Shape(flat(outline));
  if (hole) shape.holes.push(new THREE.Path(flat(hole)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 1, curveSegments: 1 });
  // the outline's own plane: its x to the right, its y up, and its depth away from the driver
  s.add(g, color, new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)).setPosition(d + bevel, 0, 0));
}

/** An air vent: a frame, the dark inside and its slats. */
function vent(s: Shape, x0: number, y0: number, x1: number, y1: number, d: number) {
  panel(s, box(x0, y0, x1, y1, 4), d, 0.004, INK, undefined, 0);
  for (let k = 1; k < 5; k++) {
    const y = y0 + ((y1 - y0) * k) / 5;
    panel(s, box(x0 + 4, y - 2, x1 - 4, y + 2, 1), d - 0.004, 0.006, DARK, undefined, 0);
  }
}

const knob = (s: Shape, px: number, py: number, r: number, d: number) => {
  const p = at(px, py, d);
  const size = (r / FOCAL) * d;
  s.rod(p, [p[0] - 0.012, p[1], p[2]], size, size * 0.86, DARK, 20);
  s.rod([p[0] - 0.011, p[1], p[2]], [p[0] - 0.0135, p[1], p[2]], size * 0.6, size * 0.6, SOFT, 16);
};

function cabin(): Shape {
  const s = new Shape();
  // the dashboard: one section all across the car, from the foot of the windshield to the knees
  const section = [[404, 1.04], [452, 0.74], [470, 0.69], [482, 0.672], [553, 0.665], [560, 0.7], [700, 0.75], [900, 0.8]].map(([y, d]) => at(688, y, d));
  const profile = new THREE.Shape([...section.map((p) => new THREE.Vector2(p[0], p[1])), new THREE.Vector2(1.04, section[section.length - 1][1])]);
  const [left, right] = [at(285, 500, 0.665)[2], 1.25];
  s.add(new THREE.ExtrudeGeometry(profile, { depth: right - left, bevelEnabled: false }), CASE, new THREE.Matrix4().makeTranslation(0, 0, left));
  // the wipers, at rest
  s.rod(at(690, 389, 1.05), at(915, 402, 1.05), 0.006, 0.004, INK, 6);
  s.rod(at(968, 402, 1.05), at(1376, 412, 1.05), 0.006, 0.004, INK, 6);

  // the hood over the gauges, and their panel behind it
  panel(s, [[384, 632], [384, 482], [432, 402], [444, 393], [738, 391], [750, 398], [802, 456], [806, 632], [798, 640], [392, 640]], 0.5, 0.15, CASE, [[406, 622], [406, 490], [450, 414], [730, 411], [782, 464], [785, 622]], 0.006);
  panel(s, [[380, 650], [380, 470], [440, 395], [742, 393], [808, 450], [812, 650]], 0.645, 0.012, INK, undefined, 0);
  for (const [x, y, w] of [[459, 495, 30], [456, 513, 38], [456, 529, 38], [733, 495, 28], [734, 513, 36], [734, 529, 36]]) panel(s, box(x - w / 2, y - 5, x + w / 2, y + 5, 2), 0.641, 0.003, LAMP, undefined, 0);
  for (const y of [464, 476, 489, 501, 513]) panel(s, box(588, y - 4, 605, y + 4, 1), 0.641, 0.003, LAMP, undefined, 0);
  // the switches under them
  panel(s, box(408, 543, 784, 622, 6), 0.632, 0.012, DARK);
  for (const x of [438, 475, 709]) panel(s, box(x - 13, 551, x + 13, 569, 3), 0.627, 0.008, LAMP);
  knob(s, 430, 602, 12, 0.63);

  // left of the wheel: a vent, and the mirrors' switches
  panel(s, box(290, 481, 376, 547, 8), 0.65, 0.03, SOFT);
  vent(s, 310, 490, 366, 539, 0.646);
  panel(s, box(292, 568, 380, 626, 6), 0.68, 0.03, DARK);
  for (const x of [315, 340, 360]) panel(s, box(x - 9, 582, x + 9, 616, 3), 0.676, 0.008, INK);

  // the middle: the clock on top, the vents, the radio and the heater
  panel(s, box(832, 415, 972, 442, 5), 0.8, 0.06, DARK);
  panel(s, box(840, 420, 930, 437, 3), 0.796, 0.006, INK, undefined, 0);
  panel(s, box(823, 483, 1066, 551, 8), 0.655, 0.03, SOFT);
  vent(s, 843, 491, 935, 541, 0.651);
  vent(s, 950, 491, 1042, 541, 0.651);
  panel(s, [[808, 850], [808, 582], [816, 570], [1060, 566], [1070, 576], [1058, 700], [1040, 850]], 0.61, 0.12, CASE);
  panel(s, [[826, 850], [826, 588], [1052, 586], [1042, 700], [1024, 850]], 0.606, 0.02, INK, undefined, 0);
  panel(s, box(830, 592, 1042, 646, 4), 0.603, 0.01, DARK);
  panel(s, box(888, 600, 956, 617, 2), 0.6, 0.006, INK, undefined, 0);
  panel(s, box(966, 598, 1027, 625, 2), 0.6, 0.006, 0x1b1c3c, undefined, 0);
  for (let k = 0; k < 5; k++) panel(s, box(877 + k * 16.5, 627, 891 + k * 16.5, 640, 2), 0.599, 0.006, SOFT, undefined, 0);
  for (let k = 0; k < 4; k++) panel(s, box(966 + k * 16, 630, 979 + k * 16, 639, 2), 0.599, 0.006, SOFT, undefined, 0);
  knob(s, 854, 626, 12, 0.6);
  panel(s, box(830, 653, 1048, 706, 4), 0.603, 0.01, DARK);
  panel(s, box(884, 660, 988, 698, 3), 0.6, 0.006, INK, undefined, 0);
  knob(s, 854, 680, 17, 0.6);
  knob(s, 1018, 680, 16, 0.6);
  panel(s, box(848, 713, 1040, 800, 4), 0.603, 0.01, DARK);
  panel(s, box(862, 738, 897, 743, 1), 0.6, 0.004, 0x24466e, undefined, 0);
  panel(s, box(897, 738, 933, 743, 1), 0.6, 0.004, 0x7a2430, undefined, 0);
  for (const [x, y] of [[867, 724], [962, 752], [867, 754]]) panel(s, box(x - 6, y - 8, x + 6, y + 8, 2), 0.598, 0.008, SOFT, undefined, 0);
  for (let k = 0; k < 3; k++) panel(s, box(948 + k * 20, 726, 964 + k * 20, 740, 2), 0.599, 0.006, SOFT, undefined, 0);

  // the glove box, and the dark under the dashboard
  panel(s, [[1098, 688], [1078, 680], [1100, 566], [1800, 560], [1800, 686]], 0.69, 0.03, SOFT);
  panel(s, box(1212, 580, 1288, 606, 6), 0.686, 0.01, DARK);
  panel(s, [[300, 1000], [300, 700], [1900, 700], [1900, 1000]], 0.8, 0.02, INK, undefined, 0);
  // and between it and the door, or the street shows through
  panel(s, [[262, 1000], [262, 530], [380, 530], [380, 1000]], 0.78, 0.01, INK, undefined, 0);

  // the steering column and its stalks
  panel(s, box(500, 545, 668, 688, 34), 0.52, 0.16, DARK, undefined, 0.008);
  for (const [x0, y0, x1, y1] of [[505, 588, 374, 560], [663, 588, 786, 550]]) {
    const [a, b] = [new THREE.Vector3(...at(x0, y0, 0.55)), new THREE.Vector3(...at(x1, y1, 0.54))];
    s.rod(a.toArray(), a.clone().lerp(b, 0.5).toArray(), 0.0055, 0.007, INK, 10);
    s.rod(a.clone().lerp(b, 0.48).toArray(), b.toArray(), 0.011, 0.0125, DARK, 12);
  }

  // the left door: its sill, a chrome line, the handle, the window's crank and the pull
  const z = -0.47;
  const sill = -0.143;
  s.box([0.3, sill - 0.5, z - 0.05], [0.84, 1, 0.1], DOOR, [0, 0, 0.142]);
  s.box([0.3, sill - 0.01, z - 0.012], [0.85, 0.02, 0.03], DARK, [0, 0, 0.142]);
  const door = (px: number, py: number): V3 => at(px, py, z / ((px - FRAME.width / 2) / FOCAL));
  s.rod(door(-60, 770), door(205, 606), 0.0025, 0.0025, TRIM, 6);
  const [hx, hy] = door(168, 622);
  s.box([hx, hy, z + 0.004], [0.066, 0.076, 0.016], INK, [0, 0, 0.142]);
  s.box([hx, hy, z + 0.011], [0.02, 0.05, 0.012], TRIM, [0, 0, 0.142]);
  s.rod([...door(228, 706).slice(0, 2), z + 0.012] as V3, [...door(258, 655).slice(0, 2), z + 0.022] as V3, 0.008, 0.007, DARK, 10);
  s.rod([...door(258, 655).slice(0, 2), z + 0.016] as V3, [...door(258, 655).slice(0, 2), z + 0.046] as V3, 0.009, 0.01, DARK, 12);
  s.pipe([[...door(165, 800).slice(0, 2), z + 0.004] as V3, [...door(170, 740).slice(0, 2), z + 0.034] as V3, [...door(178, 690).slice(0, 2), z + 0.03] as V3, [...door(196, 680).slice(0, 2), z - 0.004] as V3], 0.012, DARK, 20, 10);

  // the pillar, the roof's edge, the visors and the lamp between them
  panel(s, [[40, -220], [165, 74], [190, 130], [216, 250], [234, 372], [226, 440], [212, 482], [212, 530], [284, 530], [284, 492], [348, 424], [322, 340], [300, 220], [288, 130], [286, 104], [298, 88], [330, 60], [330, -220]], 0.64, 0.05, CASE, undefined, 0.006);
  panel(s, [[165, 74], [176, 72], [202, 130], [229, 250], [246, 372], [240, 440], [228, 486], [222, 530], [208, 530], [212, 484], [224, 440], [232, 372], [214, 250], [188, 130]], 0.632, 0.02, INK, undefined, 0);
  panel(s, [[250, -260], [2100, -260], [2100, 96], [1376, 78], [1000, 70], [700, 69], [330, 78], [286, 96], [240, 60]], 0.6, 0.06, CASE, undefined, 0.006);
  panel(s, [[262, -200], [886, -200], [892, 40], [872, 54], [640, 56], [340, 68], [290, 48], [262, 10]], 0.56, 0.018, SOFT, undefined, 0.005);
  panel(s, [[1018, 50], [1022, 34], [1060, -200], [2100, -200], [2100, 70], [1376, 64], [1040, 58]], 0.56, 0.018, SOFT, undefined, 0.005);
  panel(s, box(850, -120, 1102, 16, 10), 0.54, 0.05, DARK);

  // the mirrors' shells
  s.rod(at(955, 40, 0.57), at(946, 118, 0.52), 0.02, 0.012, DARK, 12);
  panel(s, box(910, 24, 996, 70, 8), 0.555, 0.03, DARK);
  panel(s, box(...REAR, 14), 0.5, 0.03, DARK, undefined, 0.005);
  panel(s, [[214, 476], [226, 386], [196, 364], [186, 362], [180, 474]], 0.78, 0.06, DARK);
  panel(s, box(...SIDE, 16), 0.76, 0.07, DARK, undefined, 0.006);
  return s;
}

/** The mirrors in the drawing. */
const REAR: [number, number, number, number] = [808, 107, 1088, 187];
const SIDE: [number, number, number, number] = [29, 364, 198, 470];

/** The steering wheel's radius, meters. */
const RIM = 0.183;

/** The steering wheel, face on: x right, y up, z towards the driver, its middle at 0. */
function wheel(): Shape {
  const s = new Shape();
  const R = RIM;
  s.add(new THREE.TorusGeometry(R, 0.0135, 10, 48), WHEEL);
  for (const [a, w] of [[8, 0.04], [172, 0.04], [-52, 0.036], [-128, 0.036]]) {
    const t = (a * Math.PI) / 180;
    s.add(new THREE.BoxGeometry(R - 0.04, w, 0.014), WHEEL, new THREE.Matrix4().makeRotationZ(t).multiply(new THREE.Matrix4().makeTranslation(0.02 + R / 2, 0, -0.008)));
    s.add(new THREE.BoxGeometry(0.045, w * 0.5, 0.004), INK, new THREE.Matrix4().makeRotationZ(t).multiply(new THREE.Matrix4().makeTranslation(0.124, 0, 0.001)));
  }
  const pad = new THREE.Shape();
  pad.moveTo(-0.058, 0.043);
  pad.lineTo(0.058, 0.043);
  pad.quadraticCurveTo(0.071, 0.043, 0.073, 0.03);
  pad.lineTo(0.079, -0.024);
  pad.quadraticCurveTo(0.08, -0.036, 0.07, -0.042);
  pad.quadraticCurveTo(0.055, -0.052, 0.04, -0.052);
  pad.lineTo(-0.04, -0.052);
  pad.quadraticCurveTo(-0.055, -0.052, -0.07, -0.042);
  pad.quadraticCurveTo(-0.08, -0.036, -0.079, -0.024);
  pad.lineTo(-0.073, 0.03);
  pad.quadraticCurveTo(-0.071, 0.043, -0.058, 0.043);
  s.add(new THREE.ExtrudeGeometry(pad, { depth: 0.02, bevelEnabled: true, bevelSize: 0.007, bevelThickness: 0.007, bevelSegments: 3, curveSegments: 5 }), DARK, new THREE.Matrix4().makeTranslation(0, 0, -0.014));
  s.add(new THREE.BoxGeometry(0.158, 0.0025, 0.002), INK, new THREE.Matrix4().makeTranslation(0, -0.024, 0.0135));
  return s;
}

/**
 * The hands on the wheel: `angle` up the rim from three (and nine) o'clock. They go with the wheel by
 * `follow` of its turn, and the rim slides through them for the rest, so they never come up in front of
 * the road. `sleeve`: how thick the arms are, of the motorcycle's.
 */
const HOLD = { angle: 0.2, sleeve: 0.64, follow: 0.5 };
/** The right elbow, on the cabin's axes; the left mirrors it about the wheel's middle. */
const ELBOW: V3 = [0.24, -0.55, 0.36];

/** How far ahead the gauges are, meters. */
const GAUGES = 0.642;

const SPEEDO: Dial = { max: COCKPIT.speedo.maxKmh, from: COCKPIT.speedo.from, to: COCKPIT.speedo.to, tick: 10, long: 20, label: 20, size: 44 };
const TACHO: Dial = { max: 8, from: COCKPIT.tacho.from, to: COCKPIT.tacho.to, tick: 0.5, long: 1, label: 1, red: 7, size: 54 };

/** Dark glass with a pale band across it, as in the drawing. */
const darkGlass = (x0: number, y0: number, x1: number, y1: number) => (g: CanvasRenderingContext2D) => {
  g.fillStyle = '#263341';
  g.fillRect(x0, y0, x1 - x0, y1 - y0);
  const [w, h] = [x1 - x0, y1 - y0];
  g.fillStyle = 'rgba(207, 232, 255, 0.06)';
  g.beginPath();
  g.moveTo(x0 + w * 0.3, y0);
  g.lineTo(x0 + w * 0.3 + h * 0.55, y0);
  g.lineTo(x0 + w * 0.3 - h * 0.1, y1);
  g.lineTo(x0 + w * 0.3 - h * 0.65, y1);
  g.fill();
};

/** A flat pane with rounded corners, its picture across all of it. */
function roundedGlass(w: number, h: number, r: number): THREE.ShapeGeometry {
  const pane = new THREE.Shape();
  pane.absarc(w / 2 - r, h / 2 - r, r, 0, Math.PI / 2, false);
  pane.absarc(r - w / 2, h / 2 - r, r, Math.PI / 2, Math.PI, false);
  pane.absarc(r - w / 2, r - h / 2, r, Math.PI, Math.PI * 1.5, false);
  pane.absarc(w / 2 - r, r - h / 2, r, Math.PI * 1.5, Math.PI * 2, false);
  const g = new THREE.ShapeGeometry(pane, 6);
  const uv = g.attributes.uv;
  for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) / w + 0.5, uv.getY(k) / h + 0.5);
  return g;
}

/** From the cabin's axes (+x ahead, +z right) to the camera's (-z ahead, +x right). */
const TO_CAMERA = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
/** A flat face (x right, y up, z towards the driver) in the cabin's axes. */
const FACE = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0)));

/** The car's cabin around the driver: it goes with the camera, as the head in it does. */
export class CabinModel {
  readonly group = new THREE.Group();
  private readonly wheel = new THREE.Group();
  private readonly hands = new THREE.Group();
  private readonly speedo: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly tacho: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly mirrors: MirrorPicture[] = [];
  /** The arms, from each wrist (on the hands' axes) to its elbow. */
  private readonly arms: { sleeve: THREE.Group; wrist: THREE.Vector3; elbow: THREE.Vector3 }[] = [];
  private readonly column = new THREE.Group();
  private steer = 0;

  constructor() {
    const [solid, line] = [solidMaterial(0.5), outlineMaterial(0.0018)];
    this.group.add(cabin().build(solid, line));
    // the wheel lies back a little, and turns on its own axis
    const { column } = this;
    column.position.set(...at(581, 601, 0.42));
    column.quaternion.copy(FACE).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.36));
    this.wheel.add(wheel().build(solid, line));
    const gloves = new Shape();
    const hand = new Shape();
    const wrist = gloveOnWheel(hand, RIM, HOLD.angle);
    for (const side of [1, -1]) hand.copyInto(gloves, new THREE.Matrix4().makeScale(side, 1, 1));
    this.hands.add(gloves.build(solid, line));
    column.add(this.wheel, this.hands);
    this.group.add(column);
    for (const side of [1, -1]) {
      const arm = new Shape();
      sleeve(arm, new THREE.Matrix4().makeScale(HOLD.sleeve, 1, HOLD.sleeve), 0.7, 0.004);
      const it = { sleeve: arm.build(solid, line), wrist: new THREE.Vector3(side * wrist.x, wrist.y, wrist.z), elbow: new THREE.Vector3(ELBOW[0], ELBOW[1], column.position.z + side * ELBOW[2]) };
      this.arms.push(it);
      this.group.add(it.sleeve);
    }
    const gauge = (px: number, py: number, dial: Dial) => {
      const r = (48 / FOCAL) * GAUGES;
      const face = new THREE.Mesh(new THREE.CircleGeometry(r, 40), new THREE.MeshBasicMaterial({ map: dialTexture(dial), fog: false }));
      face.position.set(...at(px, py, GAUGES));
      face.quaternion.copy(FACE);
      const needle = new THREE.Mesh(new THREE.PlaneGeometry(0.0026, r * 0.85).translate(0, r * 0.32, 0), new THREE.MeshBasicMaterial({ color: 0xff3420, side: THREE.DoubleSide, fog: false }));
      needle.position.set(...at(px, py, GAUGES - 0.003));
      this.group.add(face, needle);
      return needle;
    };
    this.speedo = gauge(530, 495, SPEEDO);
    this.tacho = gauge(661, 495, TACHO);
    for (const [[x0, y0, x1, y1], d, inset] of [[REAR, 0.498, 9], [SIDE, 0.757, 10]] as const) {
      const picture = new MirrorPicture(x0 === REAR[0] ? { ...COCKPIT.rearMirror, side: false } : { ...COCKPIT.sideMirror, side: true }, [x0 + inset, y0 + inset, x1 - inset, y1 - inset], darkGlass(x0 + inset, y0 + inset, x1 - inset, y1 - inset));
      this.mirrors.push(picture);
      const [w, h] = [((x1 - x0 - inset * 2) / FOCAL) * d, ((y1 - y0 - inset * 2) / FOCAL) * d];
      const glass = new THREE.Mesh(roundedGlass(w, h, h * 0.16), new THREE.MeshBasicMaterial({ map: picture.map, fog: false }));
      glass.position.set(...at((x0 + x1) / 2, (y0 + y1) / 2, d));
      glass.quaternion.copy(FACE);
      this.group.add(glass);
    }
    this.group.traverse((o) => (o.frustumCulled = false));
  }

  /** @param turn the front wheels' angle, radians, positive = right; `bulbs`: the street lamps' around */
  update(dt: number, camera: THREE.Camera, turn: number, kmh: number, limitKmh: number, bulbs: ArrayLike<number>) {
    this.group.position.copy(camera.position);
    this.group.quaternion.copy(camera.quaternion).multiply(TO_CAMERA);
    const { steerGain, maxSteer, steerSmoothing } = COCKPIT;
    this.steer += (Math.max(-maxSteer, Math.min(maxSteer, turn * steerGain)) - this.steer) * Math.min(1, dt * steerSmoothing);
    this.wheel.rotation.z = -this.steer;
    this.hands.rotation.z = -this.steer * HOLD.follow;
    // the arms follow the hands from the elbows
    for (const { sleeve, wrist, elbow } of this.arms) {
      sleeve.position.copy(wrist).applyQuaternion(this.hands.quaternion).applyQuaternion(this.column.quaternion).add(this.column.position);
      sleeve.quaternion.setFromUnitVectors(UP, ALONG.copy(elbow).sub(sleeve.position).normalize());
    }
    const point = (needle: THREE.Mesh, dial: Dial, v: number) => needle.quaternion.copy(FACE).multiply(SPIN.setFromAxisAngle(AXIS, (-dialAngle(dial, v) * Math.PI) / 180));
    point(this.speedo, SPEEDO, kmh);
    this.speedo.material.color.setHex(kmh > limitKmh + 1 ? 0xff7a6a : 0xff3420);
    // it climbs through a gear every 20 km/h
    const gear = Math.min(5, 1 + Math.floor(kmh / 20));
    point(this.tacho, TACHO, 8 * (kmh < 2 ? 0.12 : 0.22 + Math.min(1, (kmh - (gear - 1) * 20) / 20) * 0.55));
    for (const m of this.mirrors) m.update(dt, kmh / 3.6);
    lightRide(camera.position.x, camera.position.z, bulbs);
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const ALONG = new THREE.Vector3();
const SPIN = new THREE.Quaternion();
const AXIS = new THREE.Vector3(0, 0, 1);
