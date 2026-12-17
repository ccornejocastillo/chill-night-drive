import { isTouchScreen } from '../drive/controls';
import type { Mode } from '../drive/pilot';

/** An element by id; a missing one is a bug in index.html, so it throws. */
export const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} not found`);
  return el as T;
};

/** What the panel's buttons and the keyboard shortcuts do. */
export interface HudActions {
  pause(): void;
  newRoute(): void;
  switchMode(): void;
  rain(): void;
  /** Opens the big map (fast travel). */
  map(): void;
}

/**
 * The top panel and the keyboard shortcuts (docs/design.md §5.7). It only shows
 * state and forwards actions; the game decides what they do.
 */
export class Hud {
  private readonly panel = $('hud');
  private readonly pauseBtn = $('pause');
  private readonly rainBtn = $('rain');
  private readonly switchBtn = $('switchMode');
  /** Whether the game has started (the shortcuts work from then on). */
  private started = false;

  constructor(actions: HudActions, canvas: HTMLCanvasElement) {
    this.pauseBtn.addEventListener('click', actions.pause);
    this.rainBtn.addEventListener('click', actions.rain);
    this.switchBtn.addEventListener('click', actions.switchMode);
    $('newroute').addEventListener('click', actions.newRoute);
    $('openMap').addEventListener('click', actions.map);
    // the minimap opens the big map too (a tap on a phone)
    $('minimap').addEventListener('click', actions.map);
    $('hide').addEventListener('click', () => this.hide());
    canvas.addEventListener('click', () => this.toggle());
    // a button clicked with the mouse or a finger lets go of the focus, so the keys go back to the
    // game: otherwise Space would press the button again instead of pausing. Keyboard users keep the focus.
    document.addEventListener('click', (e) => {
      if (e.detail > 0 && e.target instanceof Element) e.target.closest('button')?.blur();
    });

    addEventListener('keydown', (e) => {
      // the shortcuts work once the game has started
      if (!this.started) return;
      // typing a link must not pause the game or start a new route, and Space on a focused button presses it
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === ' ' && e.target instanceof HTMLButtonElement) return;
      const key = e.key.toLowerCase();
      if (e.key === ' ') {
        e.preventDefault();
        actions.pause();
      } else if (key === 'h') this.toggle();
      else if (key === 'r') actions.newRoute();
      else if (key === 'm') actions.switchMode();
      else if (key === 'l') actions.rain();
      else if (key === 'n') actions.map();
    });
  }

  /** The game has started: the shortcuts work. The panel starts hidden, as the start card shows the keys (`H` or a tap brings it back). */
  start() {
    this.started = true;
    this.hide();
  }

  show() {
    this.panel.classList.remove('hidden');
  }

  hide() {
    this.panel.classList.add('hidden');
  }

  toggle() {
    this.panel.classList.toggle('hidden');
  }

  /** The panel for a mode: the route button, key hints, touch arrows, the switch button. */
  showMode(mode: Mode, canSwitch: boolean) {
    const drive = mode === 'drive';
    // no planned route to change in Drive, and the panel shows the driving keys
    $('newroute').hidden = drive;
    $('keys').hidden = drive;
    $('keysDrive').hidden = !drive;
    $('arrows').hidden = !drive || !isTouchScreen();
    this.switchBtn.textContent = drive ? 'Autopilot' : 'Take the wheel';
    this.switchBtn.hidden = !canSwitch;
  }

  /** Toggle buttons keep their label and show their state with aria-pressed. */
  setPaused(on: boolean) {
    pressed(this.pauseBtn, on);
  }

  setRaining(on: boolean) {
    pressed(this.rainBtn, on);
  }
}

function pressed(button: HTMLElement, on: boolean) {
  const v = String(on);
  if (button.getAttribute('aria-pressed') !== v) button.setAttribute('aria-pressed', v);
}
