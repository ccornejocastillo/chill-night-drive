import * as THREE from 'three';
import { HANDLEBARS } from '../config';
import { needleAngle } from './handlebars';
import { outlineMaterial, place, rideLight, Shape, solidMaterial, type V3 } from './shape';

// The motorcycle as the rider sees it, in simple solids (docs/design.md §5.5): a café racer of our own.
// Meters, from the middle of the bike on the road: +x ahead, +y up, +z right; the eyes are at (0, 1.45, 0).

const STEEL = 0x7b8594;
const DARK = 0x1d222b;
const BLACK = 0x12151b;
const NAVY = 0x17212f;
const RED = 0x86242d;
const GLOVE = 0x4a2a22;
const GLOVE_DARK = 0x2e1a17;
const JACKET = 0x23262d;
const RUBBER = 0x15171c;

/** Where the handlebars turn. */
const HEAD: V3 = [0.86, 0.97, 0];
/** The middle of each grip (the right one; the left mirrors it). */
const GRIP: V3 = [0.7, 1.065, 0.35];

const mirrored = new THREE.Matrix4().makeScale(1, 1, -1);

/** What does not turn: the tank with its cap, and the frame's head in front of it. */
function body(): Shape {
  const s = new Shape();
  s.loft(
    [
      [0.83, 0.03, 0.915, 0.85, 2],
      [0.815, 0.085, 0.945, 0.8, 2.2],
      [0.77, 0.148, 0.968, 0.77, 2.4],
      [0.68, 0.182, 0.982, 0.75, 2.5],
      [0.56, 0.19, 0.98, 0.75, 2.5],
      [0.44, 0.165, 0.965, 0.75, 2.4],
      [0.3, 0.105, 0.94, 0.76, 2.2],
      [0.18, 0.085, 0.915, 0.78, 2],
    ],
    NAVY,
    (a) => (Math.abs(a) < 0.066 ? RED : null),
    60,
  );
  // the filler cap and its ring
  s.rod([0.665, 0.975, 0], [0.665, 0.99, 0], 0.048, 0.046, DARK, 28);
  s.rod([0.665, 0.985, 0], [0.665, 1.0, 0], 0.04, 0.037, STEEL, 28);
  s.rod([0.665, 0.995, 0], [0.665, 1.004, 0], 0.012, 0.01, DARK, 12);
  // the frame's head and what is behind it, dark between the fork's legs
  s.box([0.92, 0.8, 0], [0.1, 0.32, 0.18], BLACK, [0, 0, 0.32]);
  return s;
}

/** A gloved hand round the right grip, its cuff and the sleeve towards the elbow. */
function hand(s: Shape, m: THREE.Matrix4) {
  const [gx, gy, gz] = GRIP;
  const add = (g: THREE.BufferGeometry, color: number, at: V3, turn: V3 = [0, 0, 0], size: V3 = [1, 1, 1]) => s.add(g, color, m.clone().multiply(place(at, turn, size)));
  // the fingers wrap the grip from above and ahead
  for (let i = 0; i < 4; i++) {
    const z = gz + (i - 1.5) * 0.0235;
    const thick = [0.0118, 0.0128, 0.0125, 0.0112][i];
    add(new THREE.TorusGeometry(0.0275, thick, 10, 18, Math.PI * 1.25), GLOVE, [gx, gy, z], [0, 0, -0.7]);
    // a padded knuckle on each
    add(new THREE.SphereGeometry(0.5, 14, 10), GLOVE_DARK, [gx - 0.004, gy + 0.039, z], [0, 0, 0.25], [0.05, 0.02, 0.0225]);
  }
  // the back of the hand, the thumb under the grip, the cuff
  add(new THREE.SphereGeometry(0.5, 20, 14), GLOVE, [gx - 0.045, gy + 0.018, gz], [0, 0, 0.35], [0.105, 0.05, 0.1]);
  // ribs across the back, and the padded plate over it
  for (const [dx, dy] of [[-0.028, 0.0405], [-0.044, 0.038], [-0.06, 0.0325]]) add(new THREE.CapsuleGeometry(0.0055, 0.052, 5, 10), GLOVE_DARK, [gx + dx, gy + dy, gz], [Math.PI / 2, 0, 0]);
  add(new THREE.CapsuleGeometry(0.0135, 0.045, 6, 12), GLOVE, [gx - 0.006, gy - 0.016, gz - 0.062], [1.25, 0, 0.5]);
  const wrist = new THREE.Vector3(gx - 0.115, gy - 0.004, gz + 0.012);
  const elbow = new THREE.Vector3(gx - 0.42, gy - 0.2, gz + 0.13);
  const along = elbow.clone().sub(wrist).normalize();
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along);
  const limb = (from: number, to: number, ra: number, rb: number, color: number) =>
    s.add(new THREE.CylinderGeometry(rb, ra, to - from, 18), color, m.clone().multiply(new THREE.Matrix4().compose(wrist.clone().addScaledVector(along, (from + to) / 2), turn, new THREE.Vector3(1, 1, 1))));
  limb(-0.035, 0.035, 0.034, 0.041, GLOVE);
  limb(-0.004, 0.014, 0.0405, 0.0425, GLOVE_DARK);
  limb(0.028, 0.055, 0.052, 0.053, JACKET);
  limb(0.05, 0.4, 0.049, 0.066, JACKET);
}

/** What turns with the front wheel, all but the hands' mirrored side: drawn for the right and mirrored. */
function bars(): Shape {
  const s = new Shape();
  // the upper yoke: a plate between the fork's legs, its nut in the middle
  const plate = new THREE.Shape();
  plate.moveTo(-0.05, -0.02);
  plate.lineTo(-0.125, -0.012);
  plate.absarc(-0.115, 0.022, 0.036, -Math.PI / 2 - 0.4, Math.PI / 2, true);
  plate.lineTo(0.115, 0.058);
  plate.absarc(0.115, 0.022, 0.036, Math.PI / 2, -Math.PI / 2 + 0.4, true);
  plate.lineTo(0.05, -0.02);
  plate.quadraticCurveTo(0, -0.05, -0.05, -0.02);
  const yoke = new THREE.ExtrudeGeometry(plate, { depth: 0.02, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2, curveSegments: 14 });
  // the plate's own plane (its x across the bike, its y ahead) laid flat
  s.add(yoke, STEEL, new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)).setPosition(HEAD[0], HEAD[1], 0));
  s.rod([0.852, 0.99, 0], [0.852, 1.004, 0], 0.03, 0.03, DARK, 24);
  s.rod([0.852, 0.998, 0], [0.852, 1.018, 0], 0.022, 0.02, STEEL, 6);
  // the bar: low, straight in the middle, swept back to the grips
  const [gx, gy, gz] = GRIP;
  s.pipe([[gx - 0.012, gy, -gz - 0.07], [gx + 0.012, gy, -gz + 0.09], [0.835, 1.052, -0.15], [0.865, 1.045, -0.07], [0.865, 1.045, 0.07], [0.835, 1.052, 0.15], [gx + 0.012, gy, gz - 0.09], [gx - 0.012, gy, gz + 0.07]], 0.0125, DARK, 60, 14);
  for (const m of [new THREE.Matrix4(), mirrored]) {
    const one = new Shape();
    // a leg of the fork and its cap, a riser and its clamp
    one.rod([0.882, 0.975, 0.115], [1.06, 0.45, 0.115], 0.024, 0.024, STEEL, 20);
    one.rod([0.882, 0.985, 0.115], [0.878, 1.004, 0.115], 0.027, 0.025, STEEL, 24);
    one.rod([0.88, 1.0, 0.115], [0.877, 1.012, 0.115], 0.015, 0.014, DARK, 6);
    one.rod([0.866, 0.985, 0.046], [0.865, 1.035, 0.046], 0.019, 0.016, STEEL, 18);
    one.rod([0.865, 1.045, 0.031], [0.865, 1.045, 0.061], 0.0215, 0.0215, STEEL, 22);
    one.rod([0.852, 1.064, 0.046], [0.85, 1.07, 0.046], 0.0055, 0.0055, DARK, 10);
    // grip and end, switches, lever and its perch
    one.rod([gx + 0.004, gy, gz - 0.07], [gx - 0.01, gy, gz + 0.07], 0.0175, 0.0175, RUBBER, 16);
    one.rod([gx - 0.01, gy, gz + 0.068], [gx - 0.012, gy, gz + 0.09], 0.016, 0.013, DARK, 16);
    one.box([gx + 0.02, gy + 0.002, gz - 0.1], [0.045, 0.04, 0.042], BLACK, [0, 0.12, 0]);
    one.box([gx - 0.006, gy + 0.01, gz - 0.1], [0.008, 0.014, 0.018], RED, [0, 0.12, 0]);
    one.rod([gx + 0.03, gy + 0.004, gz - 0.135], [gx + 0.032, gy + 0.004, gz - 0.16], 0.018, 0.018, BLACK, 16);
    one.pipe([[gx + 0.05, gy + 0.004, gz - 0.14], [gx + 0.075, gy, gz - 0.09], [gx + 0.08, gy - 0.004, gz], [gx + 0.066, gy - 0.006, gz + 0.085]], 0.0055, STEEL, 24, 8);
    one.egg([gx + 0.065, gy - 0.006, gz + 0.09], [0.017, 0.017, 0.017], STEEL);
    // the mirror's stem and shell
    one.pipe([[gx - 0.012, gy, gz + 0.085], [gx + 0.0, gy + 0.01, gz + 0.118], [gx + 0.02, gy + 0.045, gz + 0.13]], 0.006, DARK, 16, 8);
    const glass = new THREE.Vector3(gx + 0.0145, gy + 0.0985, gz + 0.1268);
    one.rod(glass.clone().addScaledVector(FACING, -0.018).toArray(), glass.clone().addScaledVector(FACING, -0.002).toArray(), 0.048, 0.059, BLACK, 36);
    // a cable to behind the clock
    one.pipe([[gx + 0.05, gy + 0.005, gz - 0.16], [0.85, 1.09, 0.15], [0.95, 1.05, 0.07], [0.97, 0.95, 0.03]], 0.0045, BLACK, 26, 7);
    hand(one, new THREE.Matrix4());
    one.copyInto(s, m);
  }
  // the brake's reservoir, on the right only
  s.box([gx + 0.055, gy + 0.045, gz - 0.12], [0.05, 0.034, 0.066], BLACK, [0, 0.15, 0]);
  s.box([gx + 0.055, gy + 0.065, gz - 0.12], [0.055, 0.007, 0.071], DARK, [0, 0.15, 0]);
  // the clock's housing on its bracket; the headlight, ahead and lower
  const [c, n] = [new THREE.Vector3(...CLOCK), FACING];
  const back = c.clone().addScaledVector(n, -0.05);
  s.rod([0.93, 0.99, 0], back.clone().addScaledVector(n, 0.01).toArray(), 0.022, 0.022, BLACK);
  s.rod(back.toArray(), c.clone().addScaledVector(n, -0.002).toArray(), 0.066, CLOCK_R + 0.004, BLACK, 40);
  s.add(new THREE.TorusGeometry(CLOCK_R + 0.002, 0.0055, 10, 48), STEEL, new THREE.Matrix4().compose(c, AT_RIDER, new THREE.Vector3(1, 1, 1)));
  s.egg([1.17, 0.95, 0], [0.17, 0.19, 0.19], BLACK);
  return s;
}

const CLOCK: V3 = [0.99, 1.105, 0];
const CLOCK_R = 0.084;
/** From the clock towards the rider's eyes, and the turn that lays a flat face that way. */
const FACING = new THREE.Vector3(-0.86, 0.5, 0).normalize();
const AT_RIDER = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), FACING.clone().cross(new THREE.Vector3(0, 0, 1)), FACING));

/** The clock's face, as in the drawing: green marks and numbers on black. */
function dialTexture(): THREE.CanvasTexture {
  const n = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#0d141a';
  g.fillRect(0, 0, n, n);
  g.translate(n / 2, n / 2);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = "600 50px 'Space Grotesk', system-ui, sans-serif";
  for (let v = 0; v <= HANDLEBARS.speedo.maxKmh; v += 10) {
    const a = (needleAngle(v) * Math.PI) / 180;
    const [sin, cos] = [Math.sin(a), Math.cos(a)];
    const long = v % 20 === 0;
    g.strokeStyle = long ? '#49c894' : '#2c7a5c';
    g.lineWidth = long ? 10 : 6;
    g.beginPath();
    g.moveTo(sin * (long ? 194 : 208), -cos * (long ? 194 : 208));
    g.lineTo(sin * 234, -cos * 234);
    g.stroke();
    if (v % 40 === 0) {
      g.fillStyle = '#9fe8d0';
      g.fillText(String(v), sin * 146, -cos * 146);
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/** A night street going away, for the mirrors. */
function mirrorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, 66);
  sky.addColorStop(0, '#0a1024');
  sky.addColorStop(1, '#2c3d6a');
  g.fillStyle = sky;
  g.fillRect(0, 0, 128, 66);
  g.fillStyle = '#0a0f1a';
  g.fillRect(0, 64, 128, 64);
  for (const [x, y, r, color] of [[40, 50, 2.4, '#ffd99a'], [52, 58, 1.5, '#ffd99a'], [88, 46, 2.8, '#ffd99a'], [76, 57, 1.6, '#ffd99a'], [100, 60, 1.6, '#3df0ff'], [28, 60, 1.6, '#ff5a7a']] as const) {
    g.fillStyle = color;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = '#7f93ad';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(64, 66);
  g.lineTo(60, 128);
  g.stroke();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

/** The motorcycle under the rider, placed in the world every frame. */
export class MotorcycleModel {
  readonly group = new THREE.Group();
  private readonly steering = new THREE.Group();
  private readonly needle: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly euler = new THREE.Euler(0, 0, 0, 'YZX');

  constructor() {
    const [solid, line] = [solidMaterial(), outlineMaterial()];
    this.group.add(body().build(solid, line));
    // what turns is built around the steering head
    this.steering.position.set(...HEAD);
    const turning = bars().build(solid, line);
    turning.position.set(...HEAD).negate();
    this.steering.add(turning);

    const at = new THREE.Vector3(...CLOCK);
    const dial = new THREE.Mesh(new THREE.CircleGeometry(CLOCK_R, 48), new THREE.MeshBasicMaterial({ map: dialTexture(), side: THREE.DoubleSide, fog: false }));
    dial.quaternion.copy(AT_RIDER);
    dial.position.copy(at).addScaledVector(FACING, 0.001);
    this.needle = new THREE.Mesh(new THREE.PlaneGeometry(0.0048, 0.062).translate(0, 0.022, 0), new THREE.MeshBasicMaterial({ color: 0xff3420, side: THREE.DoubleSide, fog: false }));
    this.needle.position.copy(at).addScaledVector(FACING, 0.004);
    turning.add(dial, this.needle);

    const glass = new THREE.MeshBasicMaterial({ map: mirrorTexture(), side: THREE.DoubleSide, fog: false });
    for (const side of [-1, 1]) {
      const mirror = new THREE.Mesh(new THREE.CircleGeometry(0.052, 36), glass);
      mirror.position.set(GRIP[0] + 0.0145, GRIP[1] + 0.0985, side * (GRIP[2] + 0.1268));
      mirror.quaternion.copy(AT_RIDER);
      turning.add(mirror);
    }
    this.group.add(this.steering);
    this.group.traverse((o) => (o.frustumCulled = false));
  }

  /**
   * @param floor the road's height under the bike and how it climbs ahead
   * @param turn the front wheel's angle, and `lean` the bike's, radians, positive = right
   * @param bulbs the street lamps' bulbs around, x, y and z of each: the nearest two light the bike
   */
  update(at: { x: number; z: number; heading: number }, floor: { y: number; climb: number }, turn: number, lean: number, kmh: number, limitKmh: number, bulbs: ArrayLike<number>) {
    this.euler.set(lean, -at.heading, Math.atan(floor.climb));
    this.group.quaternion.setFromEuler(this.euler);
    // a touch nearer the eyes than it would be, so its clock can be read
    this.group.position.set(-0.08, 0.05, 0).applyQuaternion(this.group.quaternion).add(FLOOR.set(at.x, floor.y, at.z));
    this.steering.rotation.y = -turn;
    this.needle.quaternion.copy(AT_RIDER).multiply(SPIN.setFromAxisAngle(AXIS, (-needleAngle(kmh) * Math.PI) / 180));
    this.needle.material.color.setHex(kmh > limitKmh + 1 ? 0xffb03a : 0xff3420);
    const near: { d: number; i: number }[] = [];
    for (let i = 0; i + 2 < bulbs.length; i += 3) near.push({ d: Math.hypot(bulbs[i] - at.x, bulbs[i + 2] - at.z), i });
    near.sort((a, b) => a.d - b.d);
    rideLight.lamps.value.forEach((lamp, k) => {
      const n = near[k];
      if (n) lamp.set(bulbs[n.i], bulbs[n.i + 1], bulbs[n.i + 2], Math.exp(-((n.d / 11) ** 2)));
      else lamp.set(0, 0, 0, 0);
    });
  }
}

const FLOOR = new THREE.Vector3();
const SPIN = new THREE.Quaternion();
const AXIS = new THREE.Vector3(0, 0, 1);
