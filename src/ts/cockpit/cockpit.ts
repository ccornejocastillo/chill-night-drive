/**
 * The cockpit overlay (docs/design.md §5.5): an SVG with the illustrated car interior, laid exactly
 * over the 3D canvas. Its viewBox is the same 1376×768 frame the camera uses, so both crop alike.
 */
export class Cockpit {
  constructor(
    private readonly el: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
  ) {}

  /** Matches the overlay to the canvas position and size. Call after every resize. */
  layout() {
    const r = this.canvas.getBoundingClientRect();
    Object.assign(this.el.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  }
}
