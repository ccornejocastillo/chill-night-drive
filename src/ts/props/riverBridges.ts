import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { drape, roadHeight } from '../city/drape';
import { meshFromTriangles, offsetLine, ribbon, toPoints } from '../city/geometry';
import type { Terrain } from '../city/terrain';
import { farCull } from '../city/tiles';
import { RIVER_BRIDGES } from '../config';
import { RoadFinder } from '../drive/roads';
import type { CityData, River, Road } from '../types';
import { painted } from './paint';
import { band, Picture, picture } from './strip';

// The bridges over the river (docs/design.md §5.2): small ones, of the country and of the coves, without the neon of
// the big ones. A stone curb on each side, a wooden rail over it, and a stone pillar at each end.

/** Whether a road is a bridge over one of the rivers. */
export function overRiver(rivers: River[]): (road: Road) => boolean {
  const water = new RoadFinder(rivers.map(([w, flat]): Road => [w, flat, 0, 1, 0, 0, 0, 0]));
  return (road) => {
    if (road[7] !== 1) return false;
    const pts = toPoints(road[1]);
    for (let i = 0; i + 1 < pts.length; i++) {
      const n = Math.ceil(pts[i].distanceTo(pts[i + 1]) / 3);
      for (let k = 0; k <= n; k++) if (water.onRoad(pts[i].x + ((pts[i + 1].x - pts[i].x) * k) / n, pts[i].y + ((pts[i + 1].y - pts[i].y) * k) / n, 0)) return true;
    }
    return false;
  };
}

/** Their railings; `town`, whether a point is in a town. Also gives the lanterns' lights (x, y, z each) and what stops a car (the pillars, x, z each). */
export function createRiverBridges(city: CityData, terrain: Terrain, town: (x: number, z: number) => boolean): { group: THREE.Group; lanterns: number[]; posts: number[] } {
  const group = new THREE.Group();
  const [lanterns, posts]: number[][] = [[], []];
  const { curb, rail, pillar, lantern, reflector } = RIVER_BRIDGES;
  const isOver = overRiver(city.rivers);
  const side = THREE.DoubleSide;
  const stone = new THREE.MeshLambertMaterial({ color: curb.color, emissive: curb.glow, side });
  const wood = new THREE.MeshLambertMaterial({ color: rail.color, emissive: rail.glow, side });
  const stones = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: curb.glow });
  const map = railPicture();
  const add = (mesh: THREE.Mesh) => {
    farCull.add(mesh);
    group.add(mesh);
  };
  for (const [i, road] of city.roads.entries()) {
    if (!isOver(road)) continue;
    const level = roadHeight(road, terrain, city.roadY?.[i]) ?? (() => 0);
    const pts = toPoints(road[1]);
    const [low, top]: number[][] = [[], []];
    const bars = new Picture(level);
    const pillars: THREE.BufferGeometry[] = [];
    for (const k of [1, -1]) {
      const line = offsetLine(pts, (k * road[0]) / 2);
      for (const o of [curb.width / 2, -curb.width / 2]) band(offsetLine(line, o), 0, curb.height, low);
      ribbon(line, curb.width, curb.height, low);
      bars.along(line, curb.height, rail.height, rail.every);
      for (const o of [rail.width / 2, -rail.width / 2]) band(offsetLine(line, o), rail.height - 0.09, rail.height, top);
      ribbon(line, rail.width, rail.height, top);
      for (const [p, q] of [[line[0], line[1]], [line[line.length - 1], line[line.length - 2]]]) {
        const y = level(p.x, p.y);
        const angle = -Math.atan2(q.y - p.y, q.x - p.x);
        const lit = town(p.x, p.y);
        const box = (w: number, h: number, up: number, color: number, out = 0) => pillars.push(painted(new THREE.BoxGeometry(w, h, w).translate(out, up, 0).rotateY(angle).translate(p.x, y, p.y), color));
        const s = pillar.size;
        box(s, pillar.height + 1.2, (pillar.height - 1.2) / 2, curb.color);
        box(s + 0.16, pillar.cap, pillar.height + pillar.cap / 2, 0x5d6068);
        if (lit) {
          const foot = pillar.height + pillar.cap;
          box(0.24, 0.3, foot + 0.15, lantern.lit);
          box(0.34, 0.06, foot + 0.33, 0x15171c);
          lanterns.push(p.x, y + foot + 0.17, p.y);
        } else box(0.17, 0.17, pillar.height - 0.28, reflector, -s / 2 - 0.05);
        posts.push(p.x, p.y);
      }
    }
    add(meshFromTriangles(drape(low, level), stone));
    add(meshFromTriangles(drape(top, level), wood));
    add(bars.mesh(map));
    add(new THREE.Mesh(mergeGeometries(pillars), stones));
  }
  return { group, lanterns, posts };
}

/** A wooden post and two bars, on nothing. */
function railPicture(): THREE.CanvasTexture {
  const { every, height, bars, thick, paint, shine } = RIVER_BRIDGES.rail;
  const canvas = Object.assign(document.createElement('canvas'), { width: 512, height: 128 });
  const [w, h] = [canvas.width, canvas.height];
  const c = canvas.getContext('2d')!;
  const [px, py] = [w / every, h / (height - RIVER_BRIDGES.curb.height)];
  const post = 0.13 * px;
  for (const y of bars) {
    c.fillStyle = paint;
    c.fillRect(0, y * h, w, thick * py);
    c.fillStyle = shine;
    c.fillRect(0, y * h, w, thick * 0.3 * py);
  }
  c.fillStyle = paint;
  c.fillRect((w - post) / 2, 0, post, h);
  c.fillStyle = shine;
  c.fillRect((w - post) / 2, 0, post * 0.3, h);
  return picture(canvas);
}
