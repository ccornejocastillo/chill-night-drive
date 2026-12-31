import * as THREE from 'three';

/** A geometry all of one color, without indices or picture, to merge with others. */
export function painted(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, gain = 1): THREE.BufferGeometry {
  const part = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(color).multiplyScalar(gain);
  const n = part.getAttribute('position').count;
  part.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
  part.deleteAttribute('uv');
  return part;
}
