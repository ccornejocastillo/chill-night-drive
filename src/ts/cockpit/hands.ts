import * as THREE from 'three';
import { place, Shape, type V3 } from './shape';

// Gloved hands and their sleeves (docs/design.md §5.5), always the right one: the left mirrors it. On the
// motorcycle's grip it closes round a bar at the origin that runs along z: +x ahead, +y up, the thumb at -z.

const GLOVE = 0x3e2620;
const GLOVE_DARK = 0x271715;
const JACKET = 0x23262d;

/** Where the wrist is, of the hand on a grip. */
export const WRIST: V3 = [-0.115, -0.004, 0.012];

/** The hand on a grip, up to its wrist, moved by `m`. */
export function glove(s: Shape, m: THREE.Matrix4) {
  const add = (g: THREE.BufferGeometry, at: V3, turn: V3 = [0, 0, 0], size: V3 = [1, 1, 1]) => s.add(g, GLOVE, m.clone().multiply(place(at, turn, size)));
  // the fingers wrap the grip from above and ahead
  for (let i = 0; i < 4; i++) add(new THREE.TorusGeometry(0.0295, [0.0128, 0.0136, 0.0133, 0.012][i], 9, 16, Math.PI * 1.3), [0, 0, (i - 1.5) * 0.0235], [0, 0, -0.75]);
  // the back of the hand, and the thumb
  add(new THREE.SphereGeometry(0.5, 20, 14), [-0.06, 0.012, 0.002], [0, 0, 0.42], [0.1, 0.052, 0.094]);
  add(new THREE.CapsuleGeometry(0.0135, 0.045, 6, 12), [-0.006, -0.016, -0.062], [1.25, 0, 0.5]);
}

/**
 * The hand on a steering wheel, on the wheel's axes (x right, y up, z towards the driver): it holds the rim
 * `angle` up from three o'clock. Its back faces the driver, the thumb lies along the rim, and the fingers go
 * over it and behind. Returns where its wrist is.
 */
export function gloveOnWheel(s: Shape, rim: number, angle: number): THREE.Vector3 {
  const [c, n] = [Math.cos(angle), Math.sin(angle)];
  /** A point by the rim: `out` from it, `up` along it and `near` the driver. */
  const by = (out: number, up: number, near: number) => new THREE.Vector3(c * (rim + out) - n * up, n * (rim + out) + c * up, near);
  // the hand's own axes: from the wrist to the knuckles, out of its back, and across to the little finger
  const x = new THREE.Vector3(-0.16, 0.84, -0.52).normalize();
  const z = x.clone().cross(new THREE.Vector3(0.5, 0.4, 0.77)).normalize();
  const palm = new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z).setPosition(by(0.034, -0.016, 0.022));
  const on = (a: number, b: number, d: number) => new THREE.Vector3(a, b, d).applyMatrix4(palm);
  const back = new Shape();
  back.loft([[-0.07, 0.0235, 0.02, -0.02, 2], [-0.05, 0.0275, 0.0205, -0.019, 2.2], [-0.02, 0.036, 0.02, -0.018, 2.4], [0.015, 0.041, 0.019, -0.016, 2.5], [0.04, 0.041, 0.015, -0.014, 2.5], [0.053, 0.036, 0.008, -0.012, 2.2], [0.058, 0.02, 0.001, -0.006, 2]], GLOVE, undefined, 28);
  back.copyInto(s, palm);
  const finger = (points: THREE.Vector3[], r: number) => {
    s.pipe(points.map((p) => p.toArray()), r, GLOVE, 16, 10);
    for (const p of [points[0], points[points.length - 1]]) s.egg(p.toArray(), [r * 2, r * 2, r * 2], GLOVE);
  };
  for (let i = 0; i < 4; i++) {
    const d = (i - 1.5) * 0.0205;
    const long = [0.95, 1, 0.96, 0.82][i];
    finger([on(0.036, 0.003, d), on(0.036 + 0.026 * long, -0.006, d), on(0.036 + 0.031 * long, -0.024, d + 0.005), on(0.036 + 0.022 * long, -0.037, d + 0.012)], [0.0108, 0.0114, 0.011, 0.0098][i]);
  }
  // the thumb: out of the side of the hand, across the rim and bent up along it, thinner to its tip
  const thumb: [THREE.Vector3, number][] = [[on(-0.03, -0.004, -0.018), 0.0165], [by(0.006, -0.012, 0.03), 0.0138], [by(-0.014, 0.008, 0.0275), 0.0116], [by(-0.022, 0.03, 0.021), 0.0092]];
  thumb.forEach(([p, r], i) => {
    s.egg(p.toArray(), [r * 2, r * 2, r * 2], GLOVE);
    if (i) s.rod(thumb[i - 1][0].toArray(), p.toArray(), thumb[i - 1][1], r, GLOVE, 16);
  });
  // the wrist: a ball, so the arm may bend there
  const wrist = on(-0.07, 0, 0);
  s.egg(wrist.toArray(), [0.042, 0.042, 0.042], GLOVE);
  return wrist;
}

/** The glove's cuff and the sleeve, from the wrist at the origin up along y towards the elbow, `long` in all, moved by `m`. The cuff starts at `from`, inside the hand. */
export function sleeve(s: Shape, m = new THREE.Matrix4(), long = 0.4, from = -0.035) {
  const limb = (from: number, to: number, ra: number, rb: number, color: number) => s.add(new THREE.CylinderGeometry(rb, ra, to - from, 18), color, m.clone().multiply(place([0, (from + to) / 2, 0])));
  limb(from, 0.035, 0.034, 0.041, GLOVE);
  limb(-0.004, 0.014, 0.0405, 0.0425, GLOVE_DARK);
  limb(0.028, 0.055, 0.052, 0.053, JACKET);
  limb(0.05, long, 0.049, 0.066, JACKET);
}
