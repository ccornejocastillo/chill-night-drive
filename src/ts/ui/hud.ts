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
  /** Picks the mode in the start dialog. */
  choose(mode: Mode): void;
  pause(): void;
  newRoute(): void;
  switchMode(): void;
  rain(): void;
  /** Opens the big map (fast travel). */
  map(): void;
}

/**
 * The top panel, the start dialog and the keyboard shortcuts (docs/design.md §5.7). It only shows
 * state and forwards actions; the game decides what they do.
 */
export class Hud {
  private readonly panel = $('hud');
  private readonly pauseBtn = $('pause');
  private readonly rainBtn = $('rain');
  private readonly switchBtn = $('switchMode');
  private chosen = false;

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
      // the shortcuts work once a mode is chosen
      if (!this.chosen) return;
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

    // the start dialog is modal: what lies behind it leaves the Tab order until a mode is chosen
    // (the minimap has nothing to focus)
    const start = $('start');
    const behind = [$('hud')];
    for (const el of behind) el.inert = true;
    const choose = (mode: Mode) => {
      this.chosen = true;
      start.remove();
      for (const el of behind) el.inert = false;
      actions.choose(mode);
      // the panel hides after a while, unless someone is using it with the keyboard
      setTimeout(() => {
        if (!this.panel.contains(document.activeElement)) this.hide();
      }, 6000);
    };
    $('modeRelaxed').addEventListener('click', () => choose('relaxed'));
    $('modeDrive').addEventListener('click', () => choose('drive'));
    $('modeRelaxed').focus();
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
