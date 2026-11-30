import { MASK } from '../config';
import type { Flat, Road } from '../types';

/**
 * A top-down mask of the city painted on a canvas: 2 m per pixel over ±`extent` meters, white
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

  /** Whether (x, z) falls on a painted line. */
  at(x: number, z: number): boolean {
    const i = Math.floor((x + this.extent) / this.px);
    const j = Math.floor((z + this.extent) / this.px);
    return i >= 0 && j >= 0 && i < this.size && j < this.size && this.data[(j * this.size + i) * 4] > 60;
  }
}

/** Carriageways (slightly widened): props such as trees and lamps keep off them. */
export function roadMask(roads: Road[]): TopDownMask {
  const lines = roads.map(([width, flat]) => ({ width: width + MASK.roadMargin, flat }));
  return new TopDownMask(lines, MASK.size, MASK.extent);
}
