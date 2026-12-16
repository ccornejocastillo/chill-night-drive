/**
 * Film grain and vignette over the whole screen, the cockpit included (docs/design.md §5.1), so the
 * illustrated cabin and the 3D street look like one photo. The grain is one tile of gray noise,
 * blended with `soft-light`, shifted to a random place by a CSS transform (the compositor moves it,
 * nothing is redrawn) at most `FILM_FPS` times a second, like film running through a projector.
 */
const FILM_FPS = 24;

export class Film {
  private readonly tile = 256;
  private lastShift = -Infinity;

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

  /** A new grain pattern, at most `FILM_FPS` times a second: call per drawn frame with the time in ms. */
  update(now: number) {
    if (now - this.lastShift < 1000 / FILM_FPS) return;
    this.lastShift = now;
    // the layer reaches a tile past every edge (main.css), so any shift up to a tile still covers the screen
    const x = Math.floor(Math.random() * this.tile);
    const y = Math.floor(Math.random() * this.tile);
    this.grain.style.transform = `translate(${-x}px, ${-y}px)`;
  }
}
