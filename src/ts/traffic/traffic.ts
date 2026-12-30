import * as THREE from 'three';
import { BEAMS, FOG, RELIEF, ROADS, TRAFFIC, WET } from '../config';
import type { Surface } from '../city/surface';
import { seeded } from '../props/random';
import type { TrafficSignals } from '../props/signals';
import { radialTexture } from '../props/textures';
import { toned } from '../city/relief';
import { Beams } from '../props/beams';
import { Streaks } from '../props/wet';
import type { Road } from '../types';
import { createModels, type Lamp, type Model } from './models';
import { type Gate, type Kind, type Player, TrafficSim, type Vehicle } from './sim';

/** Draws one kind of car: its body, painted per instance. */
function bodies({ geometry }: Model): THREE.InstancedMesh {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPaint;')
      // glass, tires and bumpers keep their own color; only the body takes the paint
      .replace('#include <color_vertex>', `#include <color_vertex>
  vColor.rgb = color.rgb * mix(vec3(1.0), instanceColor.rgb, aPaint) * ${TRAFFIC.shine.toFixed(2)};
  // polished paint and glass mirror the city's glow from above
  vColor.rgb *= 0.75 + 0.75 * max(normal.y, 0.0);`);
  };
  const mesh = new THREE.InstancedMesh(geometry, material, TRAFFIC.max);
  mesh.setColorAt(0, new THREE.Color(1, 1, 1));
  return dynamic(mesh);
}

function dynamic(mesh: THREE.InstancedMesh): THREE.InstancedMesh {
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  // the instances move; the one shape's bounds would cull them wrongly
  mesh.frustumCulled = false;
  return mesh;
}

/** The light a car throws ahead: a fan, bright near the car, fading along the road and to the sides. */
function poolTexture(): THREE.CanvasTexture {
  const [w, h] = [64, 128];
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('traffic: no 2D context');
  const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      // from the car (bottom of the picture) out
      const d = 1 - (y + 0.5) / h;
      const s = ((x + 0.5) / w) * 2 - 1;
      const spread = 0.28 + 0.4 * d;
      const v = Math.exp(-((s / spread) ** 2)) * Math.min(1, d * 8) * (1 - d) ** 1.4;
      img.data.set([255, 255, 255, Math.round(255 * v * (1 - Math.abs(s) ** 6))], (y * w + x) * 4);
    }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(canvas);
}

/** Soft points of light, additive, each with its own color. */
function glare(size: number, max: number): THREE.Points {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage));
  const material = new THREE.PointsMaterial({
    size,
    map: radialTexture([[0, 'rgba(255,255,255,0.9)'], [0.12, 'rgba(255,255,255,0.45)'], [0.4, 'rgba(255,255,255,0.1)'], [1, 'rgba(255,255,255,0)']], 64),
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    // additive light fades to nothing in the fog, not to the fog's color: worked out per light below
    fog: false,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 2;
  return points;
}

/**
 * The other cars on the streets (docs/design.md §5.4). `TrafficSim` drives them; this draws them:
 * one instanced body per kind, and their lights: lamps, the glare round them, the light thrown on
 * the road ahead and the streaks on the wet asphalt, one draw call each.
 */
export class Traffic {
  readonly group = new THREE.Group();
  readonly sim: TrafficSim;
  private readonly models = createModels();
  private readonly bodies = {} as Record<Kind, THREE.InstancedMesh>;
  private readonly lamps: THREE.InstancedMesh;
  private readonly pools: THREE.InstancedMesh;
  private readonly heads = glare(TRAFFIC.glare.head, TRAFFIC.max * 2);
  private readonly tails = glare(TRAFFIC.glare.tail, TRAFFIC.max * 2);
  private readonly streaks = new Streaks(TRAFFIC.max * 4, WET.signals);
  private readonly beams = new Beams(TRAFFIC.max * 2);

  constructor(
    roads: Road[],
    signals: TrafficSignals,
    private readonly surface: Surface,
    gates: Gate[] = [],
    seed = Math.floor(Math.random() * 2 ** 31),
  ) {
    this.sim = new TrafficSim(roads, signals.lights, (i, t) => signals.phase(i, t), seeded(seed), gates);
    for (const kind of Object.keys(this.models) as Kind[]) this.group.add((this.bodies[kind] = bodies(this.models[kind])));
    // four lamps a car, and a roof sign
    this.lamps = dynamic(new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), TRAFFIC.max * 5));
    this.lamps.setColorAt(0, new THREE.Color(1, 1, 1));
    const { length, width } = TRAFFIC.pool;
    // lying flat, from the nose on, its bottom edge at the car
    const sheet = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2).translate(0.5, 0, 0).scale(length, 1, width);
    const pool = toned(new THREE.MeshBasicMaterial({ map: poolTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }), RELIEF.pools);
    this.pools = dynamic(new THREE.InstancedMesh(sheet, pool, TRAFFIC.max));
    this.pools.setColorAt(0, new THREE.Color(1, 1, 1));
    this.pools.renderOrder = 1;
    this.group.add(this.lamps, this.pools, this.heads, this.tails, this.streaks.mesh, this.beams.mesh);
  }

  /** One frame: `dt` seconds on (0 while paused), at game time `t`, seen from `eye`. */
  update(dt: number, t: number, player: Player, eye: THREE.Vector3) {
    if (dt > 0) this.sim.update(dt, t, player);
    const count: Record<Kind, number> = { sedan: 0, van: 0, taxi: 0 };
    const n = { lamp: 0, pool: 0, head: 0, tail: 0, streak: 0, beam: 0 };
    for (const c of this.sim.cars) this.draw(c, count, n, player, eye);

    for (const kind of Object.keys(count) as Kind[]) commit(this.bodies[kind], count[kind]);
    commit(this.lamps, n.lamp);
    commit(this.pools, n.pool);
    for (const [points, k] of [[this.heads, n.head], [this.tails, n.tail]] as const) {
      points.geometry.setDrawRange(0, k);
      points.geometry.getAttribute('position').needsUpdate = true;
      points.geometry.getAttribute('color').needsUpdate = true;
    }
    this.streaks.commit(n.streak);
    this.beams.commit(n.beam);
  }

  private readonly m = new THREE.Matrix4();
  private readonly part = new THREE.Matrix4();
  private readonly fore = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly color = new THREE.Color();

  private draw(c: Vehicle, count: Record<Kind, number>, n: Record<'lamp' | 'pool' | 'head' | 'tail' | 'streak' | 'beam', number>, player: Player, eye: THREE.Vector3) {
    const [cos, sin] = [Math.cos(c.heading), Math.sin(c.heading)];
    // the wheels stand on the road: the body leans with the slope between the axles
    const axle = c.length * 0.3;
    const front = this.surface.height(c.x + cos * axle, c.z + sin * axle);
    const back = this.surface.height(c.x - cos * axle, c.z - sin * axle);
    const ground = (front + back) / 2;
    this.fore.set(cos, (front - back) / (2 * axle), sin).normalize();
    this.right.set(-sin, 0, cos);
    this.up.crossVectors(this.right, this.fore);
    this.m.makeBasis(this.fore, this.up, this.right).setPosition(c.x, ground + ROADS.height, c.z);

    const [dx, dz] = [c.x - eye.x, c.z - eye.z];
    const far = Math.hypot(dx, dz);
    const clear = Math.exp(-((far * FOG.density) ** 2));

    // the body, in its paint; the player's headlights light it up when it is in their beam
    const body = this.bodies[c.kind];
    const i = count[c.kind]++;
    const ahead = dx * Math.cos(player.heading) + dz * Math.sin(player.heading);
    const beam = ahead > 3 ? Math.max(0, 1 - Math.abs(dz * Math.cos(player.heading) - dx * Math.sin(player.heading)) / (1.8 + ahead * 0.16)) / (1 + (ahead / 16) ** 2) : 0;
    body.setMatrixAt(i, this.m);
    body.setColorAt(i, this.color.setHex(c.kind === 'taxi' ? TRAFFIC.taxiPaint : TRAFFIC.paints[c.paint]).multiplyScalar(1 + TRAFFIC.lit * beam));

    const { head, tail, sign } = this.models[c.kind];
    const face = Math.PI / 2 - c.heading;
    // how much each end looks at the viewer
    const facing = -(dx * cos + dz * sin) / (far || 1);
    const rear = c.braking ? TRAFFIC.brakeLight : TRAFFIC.tail;
    for (const side of [1, -1]) {
      for (const [lamp, hex, looks, points, key, streak, way] of [
        [head, TRAFFIC.head, facing, this.heads, 'head', TRAFFIC.streaks.head, face],
        [tail, rear, -facing, this.tails, 'tail', c.braking ? TRAFFIC.streaks.brake : TRAFFIC.streaks.tail, face + Math.PI],
      ] as const) {
        this.lamp(lamp, side, hex, n);
        if (key === 'head' && far < BEAMS.maxDistance) {
          const { lamp: r0, end, length, drop, gain } = BEAMS.head;
          const { x, y, z } = this.p;
          const to = [x + this.fore.x * length, y + this.fore.y * length - drop, z + this.fore.z * length] as const;
          this.beams.set(n.beam++, [x, y, z], to, r0, end, this.color.setHex(hex).multiplyScalar(gain));
        }
        // seen from behind, a lamp has no glare and leaves no streak
        if (looks <= 0) continue;
        this.color.setHex(hex).multiplyScalar(Math.min(1, looks * 1.6) * clear * (c.braking || key === 'head' ? 1 : 0.6));
        // a step towards the viewer, so the body does not cut it
        const k = 0.35 / (far || 1);
        points.geometry.getAttribute('position').setXYZ(n[key], this.p.x - dx * k, this.p.y, this.p.z - dz * k);
        points.geometry.getAttribute('color').setXYZ(n[key]++, this.color.r, this.color.g, this.color.b);
        if (far < WET.maxDistance) this.streaks.set(n.streak++, this.p.x, lamp.at[1], this.p.z, this.color.setHex(hex).multiplyScalar(streak / WET.signals), way, ground);
      }
    }
    if (sign) this.lamp(sign, 1, TRAFFIC.sign, n);

    // the light on the road ahead, lying on the slope there
    const { length, gain } = TRAFFIC.pool;
    const [ax, az] = [c.x + (cos * c.length) / 2, c.z + (sin * c.length) / 2];
    const y0 = this.surface.height(ax, az);
    this.fore.set(cos * length, this.surface.height(ax + cos * length * 0.6, az + sin * length * 0.6) - y0, sin * length);
    this.fore.y /= 0.6;
    this.fore.normalize();
    this.up.crossVectors(this.right, this.fore);
    this.m.makeBasis(this.fore, this.up, this.right).setPosition(ax, y0 + WET.height, az);
    this.pools.setMatrixAt(n.pool, this.m);
    this.pools.setColorAt(n.pool++, this.color.setHex(TRAFFIC.head).multiplyScalar(gain * clear));
  }

  /** Puts a lamp of the car being drawn (its place is in `m`), and leaves where it is in `p`. */
  private lamp({ at, size }: Lamp, side: number, hex: number, n: { lamp: number }) {
    this.p.set(at[0], at[1], at[2] * side);
    this.part.makeScale(...size).setPosition(this.p);
    this.part.premultiply(this.m);
    this.lamps.setMatrixAt(n.lamp, this.part);
    this.lamps.setColorAt(n.lamp++, this.tint.setHex(hex));
    this.p.applyMatrix4(this.m);
  }

  private readonly tint = new THREE.Color();
}

function commit(mesh: THREE.InstancedMesh, count: number) {
  mesh.count = count;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}
