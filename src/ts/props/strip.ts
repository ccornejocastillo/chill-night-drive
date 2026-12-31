import * as THREE from 'three';
import type { Height } from '../city/drape';

// Upright strips along lines (the seafront's rail, the river bridges'): plain bands, and pictures that repeat, for
// what is so thin that far away it would break up and flicker as geometry.

/** An upright strip along lines, with a picture that repeats along it. */
export class Picture {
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

/** A canvas as a picture that repeats sideways. */
export function picture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** A vertical band along a line, from `y0` to `y1`. */
export function band(pts: THREE.Vector2[], y0: number, y1: number, out: number[]) {
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i], pts[i + 1]];
    out.push(a.x, y0, a.y, b.x, y0, b.y, a.x, y1, a.y, a.x, y1, a.y, b.x, y0, b.y, b.x, y1, b.y);
  }
}
