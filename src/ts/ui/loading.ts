/**
 * The loading screen: the city's name, a progress bar and what is being built. It covers the game
 * until the city is ready (built and its shaders compiled), so nothing on screen looks clickable
 * while the page is too busy to answer, then fades away.
 */
export class Loading {
  private readonly fill: HTMLElement;
  private readonly label: HTMLElement;

  constructor(private readonly el: HTMLElement) {
    this.fill = el.querySelector<HTMLElement>('.fill')!;
    this.label = el.querySelector<HTMLElement>('.step')!;
  }

  /**
   * Shows a step (`label`, with `done` of the way, 0…1) and lets the browser draw it before the
   * work goes on: building the city holds the page for a while, and without this the screen would
   * not change until the end.
   */
  step(label: string, done: number): Promise<void> {
    this.label.textContent = `${label}…`;
    this.fill.style.transform = `scaleX(${Math.max(0, Math.min(1, done))})`;
    this.el.querySelector('.bar')?.setAttribute('aria-valuenow', String(Math.round(done * 100)));
    return new Promise((resolve) => {
      const next = () => setTimeout(resolve, 0);
      // (a tab in the background draws no frames: it would not load until it is looked at)
      if (document.hidden) next();
      else requestAnimationFrame(next);
    });
  }

  /** Fades the screen out and removes it. */
  done() {
    this.fill.style.transform = 'scaleX(1)';
    this.el.classList.add('gone');
    setTimeout(() => this.el.remove(), 700);
  }

  /** Shows that the city could not be loaded, and stays. */
  fail(text: string) {
    this.label.textContent = text;
    this.el.classList.add('failed');
  }
}
