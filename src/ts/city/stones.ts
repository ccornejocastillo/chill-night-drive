import * as THREE from 'three';
import { farCull, tileOf } from './tiles';

/** A stone: where its middle is, its size, and a number from 0 to 1 of its own that turns and shapes it. */
export interface Stone {
  x: number;
  y: number;
  z: number;
  size: number;
  pick: number;
}

/** Stones, an instanced draw per tile, up to `far` m away. */
export function stoneMeshes(list: Stone[], color: number, far: number): THREE.InstancedMesh[] {
  const tiles = new Map<string, THREE.Matrix4[]>();
  const [turn, put, scale] = [new THREE.Euler(), new THREE.Vector3(), new THREE.Vector3()];
  for (const { x, y, z, size: s, pick } of list) {
    const m = new THREE.Matrix4().compose(put.set(x, y, z), new THREE.Quaternion().setFromEuler(turn.set(pick * 40, pick * 71, pick * 13)), scale.set(s * (1 + ((pick * 31) % 0.6)), s * 0.75, s));
    const k = tileOf(x, z);
    const tile = tiles.get(k);
    if (tile) tile.push(m);
    else tiles.set(k, [m]);
  }
  const shape = new THREE.IcosahedronGeometry(1, 0);
  const material = new THREE.MeshLambertMaterial({ color, flatShading: true });
  return [...tiles.values()].map((tile) => {
    const mesh = new THREE.InstancedMesh(shape, material, tile.length);
    tile.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.computeBoundingSphere();
    farCull.add(mesh, far);
    return mesh;
  });
}
