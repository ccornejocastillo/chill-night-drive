import * as THREE from 'three';
import { TILES } from '../config';

// Big merged meshes (buildings, sidewalks, curbs, trees) split into square tiles, so the GPU only
// draws the tiles in front of the camera (frustum culling, per mesh) and near it: past the fog
// (`TILES.far`) nothing shows anyway (docs/design.md §5.1, performance).

/** Tile key of a point (`size`: for larger tiles than usual, meters). */
export const tileOf = (x: number, z: number, size = TILES.size) => `${Math.floor(x / size)},${Math.floor(z / size)}`;

/**
 * Splits a flat triangle list (x, y, z per vertex, 9 numbers per triangle) by the tile of each triangle's first vertex;
 * or, given other `values` of the same triangles (`per` numbers each), splits those, in the same order.
 */
export function splitTriangles(positions: number[], values = positions, per = 9): number[][] {
  const tiles = new Map<string, number[]>();
  for (let i = 0; i + 8 < positions.length; i += 9) {
    const k = tileOf(positions[i], positions[i + 2]);
    let list = tiles.get(k);
    if (!list) tiles.set(k, (list = []));
    for (let j = 0; j < per; j++) list.push(values[(i / 9) * per + j]);
  }
  return [...tiles.values()];
}

/**
 * Hides whatever lies past the fog: each registered object is shown only while the camera is within
 * `TILES.far` meters of its bounding sphere (on the ground plane). Cheap: a few hundred objects.
 */
export class FarCull {
  private readonly items: { obj: THREE.Object3D; x: number; z: number; r: number; far: number }[] = [];

  /**
   * Registers a mesh (its geometry's bounding sphere is computed if missing; an instanced mesh brings
   * its own, over all its instances), hidden past `far` meters.
   */
  add(mesh: THREE.Mesh | THREE.Points | THREE.LineSegments, far = TILES.far): void {
    const g = mesh.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const s = (mesh instanceof THREE.InstancedMesh && mesh.boundingSphere) || g.boundingSphere;
    if (!s) return;
    this.items.push({ obj: mesh, x: s.center.x, z: s.center.z, r: s.radius, far });
  }

  update(camera: THREE.Camera): void {
    const { x, z } = camera.position;
    for (const it of this.items) it.obj.visible = Math.hypot(it.x - x, it.z - z) - it.r < it.far;
  }
}

/** The one far-cull of the scene: builders register their tiles here, the frame loop updates it. */
export const farCull = new FarCull();

/** A group of meshes, one per tile, from a flat triangle list; each is far-culled. `across`: one more number per vertex, for the material's attribute of that name. */
export function tiledTriangles(positions: number[], material: THREE.Material, across?: number[]): THREE.Group {
  const group = new THREE.Group();
  const acrosses = across && splitTriangles(positions, across, 3);
  for (const [i, part] of splitTriangles(positions).entries()) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(part, 3));
    if (acrosses) g.setAttribute('across', new THREE.Float32BufferAttribute(acrosses[i], 1));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, material);
    farCull.add(mesh);
    group.add(mesh);
  }
  return group;
}
