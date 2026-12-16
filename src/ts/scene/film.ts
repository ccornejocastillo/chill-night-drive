/**
 * Film grain and vignette over the whole screen, the cockpit included (docs/design.md §5.1), so the
 * illustrated cabin and the 3D street look like one photo. The grain is one tile of gray noise,
 * blended with `soft-light` and shifted to a random place every frame; nothing is redrawn.
 */
export class Film {
  private readonly tile = 256;

  constructor(
    private readonly grain: HTMLElement,
    vignette: HTMLElement,
    look: { grain: number; vignette: number } | null,
  ) {
    if (!look) return;
    // gray noise in 2 px specks: mid gray leaves the picture as it is under `soft-light`
    const c = document.createElement('canvas');
    c.width = c.height = this.tile;
    const g = c.getContext('2d');
    if (g) {
      const img = g.createImageData(this.tile, this.tile);
      for (let y = 0; y < this.tile; y += 2)
        for (let x = 0; x < this.tile; x += 2) {
          const v = 128 + (Math.random() - 0.5) * 2 * 60;
          for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
            const i = ((y + dy) * this.tile + x + dx) * 4;
            img.data.set([v, v, v, 255], i);
          }
        }
      g.putImageData(img, 0, 0);
    }
    Object.assign(this.grain.style, { backgroundImage: `url(${c.toDataURL()})`, opacity: String(look.grain) });
    vignette.style.background = `radial-gradient(ellipse at 50% 45%, transparent 55%, rgba(0, 0, 0, ${look.vignette}) 100%)`;
    grain.hidden = vignette.hidden = false;
  }

  /** A new grain pattern: call once per drawn frame (not while the view stands still). */
  update() {
    const x = Math.floor(Math.random() * this.tile);
    const y = Math.floor(Math.random() * this.tile);
    this.grain.style.backgroundPosition = `${x}px ${y}px`;
  }
}
