import { MASK } from '../config';
import type { Flat, Road } from '../types';

/**
 * A top-down mask of the city painted on a canvas (`size` pixels over ±`extent` meters), white
 * where the lines are. Used to cut the channels out of the ground and to keep props off roads.
 */
export class TopDownMask {
  readonly canvas: HTMLCanvasElement;
  private readonly data: Uint8ClampedArray;
  private readonly px: number;

  constructor(
    lines: { width: number; flat: Flat }[],
    private readonly size: number,
    private readonly extent: number,
    cap: CanvasLineCap = 'round',
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = size;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('mask: no 2D context');
    this.px = (2 * extent) / size;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = '#fff';
    ctx.lineCap = cap;
    ctx.lineJoin = 'round';
    for (const { width, flat } of lines) {
      ctx.lineWidth = Math.max(0.5, width / this.px);
      ctx.beginPath();
      for (let i = 0; i + 1 < flat.length; i += 2) {
        const x = (flat[i] + extent) / this.px;
        const z = (flat[i + 1] + extent) / this.px;
        if (i === 0) ctx.moveTo(x, z);
        else ctx.lineTo(x, z);
      }
      ctx.stroke();
    }
    this.data = ctx.getImageData(0, 0, size, size).data;
  }

  /** The mask as one byte per pixel (the red channel), rows from the top (−z) down, as painted. */
  bytes(): Uint8Array {
    const out = new Uint8Array(this.size * this.size);
    for (let i = 0; i < out.length; i++) out[i] = this.data[i * 4];
    return out;
  }

  /** Whether (x, z) falls on a painted line. */
  at(x: number, z: number): boolean {
    const i = Math.floor((x + this.extent) / this.px);
    const j = Math.floor((z + this.extent) / this.px);
    return i >= 0 && j >= 0 && i < this.size && j < this.size && this.data[(j * this.size + i) * 4] > 60;
  }
}

/** How far a city's masks must reach (±meters) and the canvas size for it. */
export interface MaskArea {
  extent: number;
  size: number;
}

/**
 * The mask area for a city: ±`MASK.extent` meters, or as far as its roads go plus a margin, so a
 * larger city (Lowlight) keeps props off roads and cuts channels everywhere. About 2 m per pixel.
 */
export function maskArea(roads: Road[]): MaskArea {
  let far = 0;
  for (const [, flat] of roads) for (const v of flat) far = Math.max(far, Math.abs(v));
  const extent = Math.max(MASK.extent, Math.ceil(far + MASK.margin));
  // Santiago: ±2048 m on 2048 px, as before; a larger city keeps 2 m per pixel (any canvas size works)
  const size = Math.min(MASK.maxSize, Math.ceil((2 * extent) / MASK.metersPerPixel));
  return { extent, size };
}

/** Carriageways (slightly widened): props such as trees and lamps keep off them. */
export function roadMask(roads: Road[], area: MaskArea): TopDownMask {
  const lines = roads.map(([width, flat]) => ({ width: width + MASK.roadMargin, flat }));
  return new TopDownMask(lines, area.size, area.extent);
}

/**
 * Carriageways on the ground, a little narrower than the asphalt (`MASK.underRoad` less on each
 * side): the terrain is not drawn under them, so it can never show through a road (docs/design.md
 * §4.6). Bridges are left out: under them is water or a channel.
 */
export function underRoadMask(roads: Road[], area: MaskArea): TopDownMask {
  const lines = roads.filter((r) => !r[7]).map(([width, flat]) => ({ width: Math.max(0.5, width - 2 * MASK.underRoad), flat }));
  return new TopDownMask(lines, area.size, area.extent);
}
