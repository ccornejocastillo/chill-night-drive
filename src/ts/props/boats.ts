import * as THREE from 'three';
import { BOATS } from '../config';
import { footHeight } from '../city/drape';
import { Terrain } from '../city/terrain';
import type { Boat, Foot } from '../types';
import { radialTexture } from './textures';
import { Streaks } from './wet';

// Boats in the coves and lanterns along the piers (Phase C.5): small fishing boats, dark against the
// water, each with a warm light at the top of its mast, rocking a little on the swell.

/** One boat, 1 m long along +x (bow at +x), on the water at y = 0: a hull, a cabin and a mast. */
export function boatGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const hull = new THREE.Color(BOATS.hull);
  const deck = new THREE.Color(BOATS.cabin);
  const quad = (a: number[], b: number[], c: number[], d: number[], color: THREE.Color) => {
    pos.push(...a, ...c, ...b, ...a, ...d, ...c);
    for (let i = 0; i < 6; i++) col.push(color.r, color.g, color.b);
  };
  // hull: a box tapered to a point at the bow, beam 0.34, from 0.05 under the water to 0.12 above
  const [y0, y1, w] = [-0.05, 0.12, 0.17];
  const stern = [-0.5, 0.5 - 0.18];
  const L: number[][] = [
    [stern[0], y0, -w * 0.8],
    [stern[1], y0, -w * 0.8],
    [0.5, y0, 0],
    [stern[1], y0, w * 0.8],
    [stern[0], y0, w * 0.8],
  ];
  const U: number[][] = [
    [stern[0], y1, -w],
    [stern[1], y1, -w],
    [0.5, y1 + 0.03, 0],
    [stern[1], y1, w],
    [stern[0], y1, w],
  ];
  for (let i = 0; i < 5; i++) {
    const j = (i + 1) % 5;
    quad(L[i], L[j], U[j], U[i], hull);
  }
  // deck
  pos.push(...U[0], ...U[3], ...U[1], ...U[0], ...U[4], ...U[3], ...U[1], ...U[3], ...U[2]);
  for (let i = 0; i < 9; i++) col.push(deck.r * 0.6, deck.g * 0.6, deck.b * 0.6);
  // cabin: a box toward the stern
  const box = (x0: number, x1: number, z: number, ya: number, yb: number, color: THREE.Color) => {
    const c = [
      [x0, ya, -z],
      [x1, ya, -z],
      [x1, ya, z],
      [x0, ya, z],
      [x0, yb, -z],
      [x1, yb, -z],
      [x1, yb, z],
      [x0, yb, z],
    ];
    quad(c[0], c[1], c[5], c[4], color);
    quad(c[1], c[2], c[6], c[5], color);
    quad(c[2], c[3], c[7], c[6], color);
    quad(c[3], c[0], c[4], c[7], color);
    quad(c[4], c[5], c[6], c[7], color);
  };
  box(-0.32, -0.02, 0.1, y1, y1 + 0.16, deck);
  // mast
  box(0.06, 0.08, 0.01, y1, BOATS.mast, hull);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** The cabin's lit windows: a band on each side and at the back, just off the cabin's walls. */
function windowGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const [ya, yb] = [0.12 + 0.07, 0.12 + 0.12];
  const band = (a: number[], b: number[]) => pos.push(a[0], ya, a[1], b[0], ya, b[1], b[0], yb, b[1], a[0], ya, a[1], b[0], yb, b[1], a[0], yb, a[1]);
  band([-0.29, 0.101], [-0.05, 0.101]);
  band([-0.05, -0.101], [-0.29, -0.101]);
  band([-0.321, -0.07], [-0.321, 0.07]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

/**
 * The boats (one instanced mesh, rocking in the vertex shader on `time`), a warm light at the top of
 * each mast, and lanterns along the piers that are footbridges over the sea.
 */
export class Boats {
  readonly group = new THREE.Group();
  private readonly time = { value: 0 };

  constructor(boats: Boat[], piers: Foot[], terrain = Terrain.flat) {
    if (boats.length) {
      const material = new THREE.MeshLambertMaterial({ vertexColors: true });
      const time = this.time;
      material.onBeforeCompile = (shader) => {
        shader.uniforms.time = time;
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float time;').replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
  // rocking on the swell: a slow roll and pitch, out of step from boat to boat
  float phase = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
  float roll = sin(time * 0.9 + phase) * 0.06;
  float pitch = sin(time * 0.6 + phase * 1.7) * 0.03;
  transformed.y += transformed.z * roll + transformed.x * pitch;`,
        );
      };
      const mesh = new THREE.InstancedMesh(boatGeometry(), material, boats.length);
      const windows = new THREE.InstancedMesh(windowGeometry(), new THREE.MeshBasicMaterial({ color: BOATS.window, side: THREE.DoubleSide }), boats.length);
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const up = new THREE.Vector3(0, 1, 0);
      const lights: number[] = [];
      boats.forEach(([x, z, a, len], i) => {
        m.compose(new THREE.Vector3(x, BOATS.waterline, z), q.setFromAxisAngle(up, -a), new THREE.Vector3(len, len, len));
        mesh.setMatrixAt(i, m);
        windows.setMatrixAt(i, m);
        // the masthead light: the mast stands 0.57 of the length from the stern
        const mx = 0.07 * len;
        lights.push(x + Math.cos(a) * mx, BOATS.waterline + BOATS.mast * len, z + Math.sin(a) * mx);
      });
      this.group.add(mesh, windows, this.points(lights, BOATS.light));
      this.streak(lights, BOATS.light);
    }
    // lanterns on both railings of each pier over the water, every `lantern.spacing` meters
    const lanterns: number[] = [];
    for (const [w, flat, bridge] of piers) {
      if (!bridge) continue;
      // on a city with relief a pier is level with the shore it starts from
      const deck = footHeight(flat, bridge, terrain)?.(flat[0], flat[1]) ?? 0;
      for (let i = 0; i + 3 < flat.length; i += 2) {
        const [ax, az, bx, bz] = [flat[i], flat[i + 1], flat[i + 2], flat[i + 3]];
        const len = Math.hypot(bx - ax, bz - az);
        const nx = -(bz - az) / (len || 1);
        const nz = (bx - ax) / (len || 1);
        for (let t = BOATS.lantern.spacing / 2; t < len; t += BOATS.lantern.spacing)
          for (const side of [1, -1]) {
            const o = (side * w) / 2;
            lanterns.push(ax + ((bx - ax) * t) / len + nx * o, deck + BOATS.lantern.height, az + ((bz - az) * t) / len + nz * o);
          }
      }
    }
    if (lanterns.length) {
      this.group.add(this.points(lanterns, BOATS.lantern.color));
      this.streak(lanterns, BOATS.lantern.color);
    }
  }

  /** More lights (x, y, z each): their glow, `size` m wide, and, if they are over the water, their streaks on it. */
  light(xyz: number[], color: number, size: number, onWater = true) {
    this.group.add(this.points(xyz, color, size));
    if (onWater) this.streak(xyz, color);
  }

  /** The lights' long reflections on the water, as on the wet road. */
  private streak(xyz: number[], color: number) {
    const n = xyz.length / 3;
    const streaks = new Streaks(n, BOATS.streaks, true);
    for (let i = 0; i < n; i++) streaks.set(i, xyz[i * 3], xyz[i * 3 + 1], xyz[i * 3 + 2], color);
    streaks.commit(n);
    this.group.add(streaks.mesh);
  }

  private points(xyz: number[], color: number, size = BOATS.lightSize): THREE.Points {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
    return new THREE.Points(
      g,
      new THREE.PointsMaterial({
        color,
        size,
        map: radialTexture([
          [0, 'rgba(255,255,255,1)'],
          [0.3, 'rgba(255,255,255,0.7)'],
          [1, 'rgba(255,255,255,0)'],
        ]),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
  }

  /** Rocks the boats (game clock, seconds). */
  update(seconds: number) {
    this.time.value = seconds;
  }
}
