import type { TerrainData } from '../types';

// The ground's height (docs/design.md §4.6): a grid of heights read as the mesh draws it, or flat (y = 0) for a
// city without one. Shared by the generator (which writes the grid) and the game (which reads it).

/** Ground height outside the grid: under the sea, deep enough that nothing shows. */
export const OUTSIDE = -10;

export class Terrain {
  /** A flat city: height 0 everywhere. */
  static readonly flat = new Terrain(0, 0, 1, 0, 0, new Float32Array(0));

  constructor(
    readonly x0: number,
    readonly z0: number,
    readonly cell: number,
    readonly cols: number,
    readonly rows: number,
    /** Heights in meters, row by row (rows run along z). */
    readonly h: Float32Array,
  ) {}

  /** Reads `city.json`'s `terrain` (decimeters, each row delta-encoded), or a flat terrain without one. */
  static from(data: TerrainData | undefined): Terrain {
    if (!data) return Terrain.flat;
    const [x0, z0, cell, cols, rows, dh] = data;
    const h = new Float32Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      let v = 0;
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        v = c === 0 ? dh[i] : v + dh[i];
        h[i] = v / 10;
      }
    }
    return new Terrain(x0, z0, cell, cols, rows, h);
  }

  /** Encodes heights (meters) for `city.json`: decimeters, each row delta-encoded so it compresses well. */
  encode(): TerrainData {
    const dh: number[] = [];
    for (let r = 0; r < this.rows; r++) {
      let prev = 0;
      for (let c = 0; c < this.cols; c++) {
        const v = Math.round(this.h[r * this.cols + c] * 10);
        dh.push(c === 0 ? v : v - prev);
        prev = v;
      }
    }
    return [this.x0, this.z0, this.cell, this.cols, this.rows, dh];
  }

  get isFlat(): boolean {
    return this.cols === 0;
  }

  /**
   * Height of the ground at (x, z), exactly as the terrain mesh draws it: each grid cell is two flat
   * triangles split along the diagonal from its top-right to its bottom-left corner (terrainMesh.ts).
   * Reading it any other way (bilinearly) would put roads a few centimeters above or below the mesh.
   */
  height(x: number, z: number): number {
    if (this.isFlat) return 0;
    const fx = (x - this.x0) / this.cell;
    const fz = (z - this.z0) / this.cell;
    if (fx < 0 || fz < 0 || fx > this.cols - 1 || fz > this.rows - 1) return OUTSIDE;
    const c = Math.min(Math.floor(fx), this.cols - 2);
    const r = Math.min(Math.floor(fz), this.rows - 2);
    const tx = fx - c;
    const tz = fz - r;
    const i = r * this.cols + c;
    const h = this.h;
    const h00 = h[i];
    const h10 = h[i + 1];
    const h01 = h[i + this.cols];
    const h11 = h[i + this.cols + 1];
    return tx + tz <= 1 ? h00 + (h10 - h00) * tx + (h01 - h00) * tz : h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
  }

  /** The ground's unit normal at (x, z), [x, y, z], from heights 2 m apart (straight up when flat). */
  normal(x: number, z: number): [number, number, number] {
    if (this.isFlat) return [0, 1, 0];
    const dx = (this.height(x + 1, z) - this.height(x - 1, z)) / 2;
    const dz = (this.height(x, z + 1) - this.height(x, z - 1)) / 2;
    const l = Math.hypot(dx, 1, dz);
    return [-dx / l, 1 / l, -dz / l];
  }

  /** The ground's slope at (x, z) as rise over run (0 flat, 1 is 45°), from heights 2 m apart. */
  slope(x: number, z: number): number {
    if (this.isFlat) return 0;
    const dx = (this.height(x + 1, z) - this.height(x - 1, z)) / 2;
    const dz = (this.height(x, z + 1) - this.height(x, z - 1)) / 2;
    return Math.hypot(dx, dz);
  }
}
