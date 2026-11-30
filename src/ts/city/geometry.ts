import * as THREE from 'three';
import type { Flat } from '../types';

/** Flat [x0, z0, x1, z1, …] → points on the ground plane (Vector2.x = x, Vector2.y = z). */
export function toPoints(flat: Flat): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) pts.push(new THREE.Vector2(flat[i], flat[i + 1]));
  return pts;
}

/** Flat triangle list (x, y, z per vertex) of a band of width `w` along `pts`, at height `y`. */
export function ribbon(pts: THREE.Vector2[], w: number, y: number, out: number[] = []): number[] {
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dz = b.y - a.y;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    const nx = (-dz / len) * (w / 2);
    const nz = (dx / len) * (w / 2);
    out.push(
      a.x + nx, y, a.y + nz, a.x - nx, y, a.y - nz, b.x + nx, y, b.y + nz,
      b.x + nx, y, b.y + nz, a.x - nx, y, a.y - nz, b.x - nx, y, b.y - nz,
    );
  }
  return out;
}

/** The polyline shifted sideways by `o` meters (positive = to the right of the direction of travel). */
export function offsetLine(pts: THREE.Vector2[], o: number): THREE.Vector2[] {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b.x - a.x;
    const dz = b.y - a.y;
    const l = Math.hypot(dx, dz) || 1;
    return new THREE.Vector2(p.x - (dz / l) * o, p.y + (dx / l) * o);
  });
}

/** A mesh from a flat triangle list (see `ribbon`). */
export function meshFromTriangles(positions: number[], material: THREE.Material): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return new THREE.Mesh(g, material);
}

/** Merges non-indexed geometries with position, normal and uv into one (and disposes the parts). */
export function mergeGeometries(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let count = 0;
  for (const g of list) count += g.attributes.position.count;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  let o = 0;
  for (const g of list) {
    const c = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    uv.set(g.attributes.uv.array, o * 2);
    o += c;
    g.dispose();
  }
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  m.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  m.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return m;
}

/** Vertical band along the polyline shifted sideways by `o`, from height `y0` to `y1` (walls, curbs, railings). */
export function wallQuads(pts: THREE.Vector2[], o: number, y0: number, y1: number, out: number[] = []): number[] {
  const line = offsetLine(pts, o);
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i];
    const b = line[i + 1];
    out.push(a.x, y0, a.y, b.x, y0, b.y, a.x, y1, a.y, a.x, y1, a.y, b.x, y0, b.y, b.x, y1, b.y);
  }
  return out;
}

/** Flat polygons (outer rings) lying on the ground at height `y`, as one flat triangle list. */
export function flatPolygons(list: Flat[], y: number, out: number[] = []): number[] {
  for (const flat of list) {
    const contour = toPoints(flat);
    if (contour.length > 1 && contour[0].equals(contour[contour.length - 1])) contour.pop();
    if (contour.length < 3) continue;
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(contour, [])) {
      const a = contour[i];
      let b = contour[j];
      let c = contour[k];
      // wind every triangle so its normal points up (front face seen from above)
      if ((b.y - a.y) * (c.x - a.x) - (b.x - a.x) * (c.y - a.y) < 0) [b, c] = [c, b];
      out.push(a.x, y, a.y, b.x, y, b.y, c.x, y, c.y);
    }
  }
  return out;
}
