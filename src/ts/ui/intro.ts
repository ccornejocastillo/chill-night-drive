import { INTRO } from '../config';

/**
 * The card at the start (docs/design.md §5.7): how to drive, and the few keys worth knowing, in
 * one line each. It fades in once the loading screen is gone and fades out once the car has driven
 * `INTRO.drive` meters, the player switches to the autopilot, or `INTRO.last` seconds have passed.
 */
export class Intro {
  private shown = 0;
  private gone = false;

  constructor(private readonly el: HTMLElement) {}

  /** Shows the card: the on-screen arrows on a touch screen, the keys otherwise. */
  show(touch: boolean, now: number) {
    for (const p of this.el.querySelectorAll<HTMLElement>('.keys')) p.hidden = touch;
    for (const p of this.el.querySelectorAll<HTMLElement>('.touch')) p.hidden = !touch;
    this.el.hidden = false;
    // a frame later, so the fade runs
    requestAnimationFrame(() => this.el.classList.add('on'));
    this.shown = now;
  }

  /** Called every frame while the card is up: `driven` meters since the start, whether the player still drives. */
  update(now: number, driven: number, driving: boolean) {
    if (this.gone || !this.shown) return;
    if (driven > INTRO.drive || !driving || now - this.shown > INTRO.last * 1000) this.dismiss();
  }

  dismiss() {
    if (this.gone) return;
    this.gone = true;
    this.el.classList.remove('on');
    setTimeout(() => this.el.remove(), 800);
  }
}
