import * as THREE from 'three';
import { drape, type Height } from '../city/drape';
import { meshFromTriangles, offsetLine, ribbon, skirtQuads, toPoints } from '../city/geometry';
import { farCull } from '../city/tiles';
import { ROADS, SEAFRONT } from '../config';
import type { Flat } from '../types';
import { along } from './seafrontSite';

// The seafront's edge (docs/design.md §7, Phase C): a low stone base with a light under its cap, a rail over it that
// the sea shows through, and small lanterns. Level with the sidewalk; its base reaches down to the ground.

/**
 * `level` is the sidewalk's height, `ground` the land's own, `distance` how far the nearest road is. Also gives the
 * lanterns' lights (x, y, z each).
 */
export function createSeafront(rails: Flat[], level: Height, ground: Height, distance: (x: number, z: number) => number): { group: THREE.Group; lanterns: number[] } {
  const group = new THREE.Group();
  const lanterns: number[] = [];
  if (!rails.length) return { group, lanterns };
  const { base, rail, lantern } = SEAFRONT;
  const side = THREE.DoubleSide;
  const [stone, cap, tube]: number[][] = [[], [], []];
  // the light under the cap and what is under the handrail are pictures: far away they fade evenly, where a thin
  // line or tube would break up and flicker
  const [light, bars] = [new Picture(level), new Picture(level)];
  const posts: Flat = [];
  for (const flat of rails) {
    const pts = toPoints(flat);
    const half = base.thickness / 2;
    for (const o of [half, -half]) {
      skirtQuads(pts, o, base.height - base.cap, level, ground, ROADS.skirt, stone);
      // the cap sticks out, and the light is under it: seen from the street's side and from the sea's
      band(offsetLine(pts, o + Math.sign(o) * base.lip), base.height - base.cap, base.height, cap);
      light.along(offsetLine(pts, o + Math.sign(o) * 0.015), 0.02, base.height - base.cap, 1);
      // the handrail
      band(offsetLine(pts, (Math.sign(o) * rail.width) / 2), rail.height - rail.width * 0.7, rail.height, tube);
    }
    ribbon(pts, base.thickness + base.lip * 2, base.height, cap);
    ribbon(pts, rail.width, rail.height, tube);
    bars.along(pts, base.height, rail.height, rail.every);
    posts.push(...along(flat, lantern.every, lantern.every / 2, 0, distance));
  }
  const add = (mesh: THREE.Mesh) => {
    farCull.add(mesh, SEAFRONT.far);
    group.add(mesh);
  };
  const capping = new THREE.MeshLambertMaterial({ color: base.color, emissive: base.glow, side });
  const metal = new THREE.MeshLambertMaterial({ color: rail.color, emissive: rail.glow, side });
  add(meshFromTriangles(stone, new THREE.MeshLambertMaterial({ color: base.stone, emissive: base.stoneGlow, side })));
  add(meshFromTriangles(drape(cap, level), capping));
  add(meshFromTriangles(drape(tube, level), metal));
  add(light.mesh(lightTexture()));
  add(bars.mesh(railTexture()));

  const n = posts.length / 2;
  const post = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.06, lantern.height, 6).translate(0, lantern.height / 2, 0), metal, n);
  for (let i = 0; i < n; i++) {
    const [x, z] = [posts[i * 2], posts[i * 2 + 1]];
    const y = level(x, z);
    post.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, y, z));
    lanterns.push(x, y + lantern.height + 0.08, z);
  }
  post.computeBoundingSphere();
  add(post);
  return { group, lanterns };
}

/** An upright strip along lines, with a picture that repeats along it. */
class Picture {
  private readonly position: number[] = [];
  private readonly uv: number[] = [];

  constructor(private readonly level: Height) {}

  /** From `y0` to `y1` over the level, the picture once every `every` m. */
  along(pts: THREE.Vector2[], y0: number, y1: number, every: number) {
    let s = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [p, q] = [pts[i], pts[i + 1]];
      const next = s + p.distanceTo(q);
      const [yp, yq] = [this.level(p.x, p.y), this.level(q.x, q.y)];
      this.position.push(p.x, yp + y0, p.y, q.x, yq + y0, q.y, p.x, yp + y1, p.y, p.x, yp + y1, p.y, q.x, yq + y0, q.y, q.x, yq + y1, q.y);
      const [u, v] = [s / every, next / every];
      this.uv.push(u, 0, v, 0, u, 1, u, 1, v, 0, v, 1);
      s = next;
    }
  }

  mesh(map: THREE.Texture): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  }
}

/** A line of light at the top, and its glow down the stone. */
function lightTexture(): THREE.CanvasTexture {
  const canvas = Object.assign(document.createElement('canvas'), { width: 4, height: 64 });
  const c = canvas.getContext('2d')!;
  const { lit, light } = SEAFRONT.base;
  const glow = c.createLinearGradient(0, 0, 0, 64);
  light.forEach(([at, alpha]) => glow.addColorStop(at, `rgba(${lit.join()}, ${alpha})`));
  c.fillStyle = glow;
  c.fillRect(0, 0, 4, 64);
  return picture(canvas);
}

/** A canvas as a picture that repeats sideways. */
function picture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** A vertical band along a line, from `y0` to `y1`. */
function band(pts: THREE.Vector2[], y0: number, y1: number, out: number[]) {
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i], pts[i + 1]];
    out.push(a.x, y0, a.y, b.x, y0, b.y, a.x, y1, a.y, a.x, y1, a.y, b.x, y0, b.y, b.x, y1, b.y);
  }
}

/** A post and the tubes under the handrail, on nothing. */
function railTexture(): THREE.CanvasTexture {
  const { every, height, tubes, thick, paint, shine } = SEAFRONT.rail;
  const canvas = Object.assign(document.createElement('canvas'), { width: 512, height: 128 });
  const [w, h] = [canvas.width, canvas.height];
  const c = canvas.getContext('2d')!;
  const [px, py] = [w / every, h / (height - SEAFRONT.base.height)];
  const ys = tubes.map((t) => t * h);
  c.fillStyle = paint;
  c.fillRect((w - thick * 1.6 * px) / 2, 0, thick * 1.6 * px, h);
  for (const y of ys) c.fillRect(0, y, w, thick * py);
  // the light from above and from one side
  c.fillStyle = shine;
  c.fillRect((w - thick * 1.6 * px) / 2, 0, thick * 0.5 * px, h);
  for (const y of ys) c.fillRect(0, y, w, thick * 0.35 * py);
  return picture(canvas);
}
