import { CAR } from '../config';
import type { CarInput } from './car';

/** The four directions every control feeds: arrow keys, on-screen arrows, a gamepad's d-pad. */
export type Dir = 'up' | 'down' | 'left' | 'right';

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

/**
 * Held directions turned into car input. ↑ is full throttle (the car itself eases off past the
 * speed limit); ↓ brakes harder the longer it is held, from `brakeStart` to full in `brakeRamp` s.
 */
export class Pad {
  private readonly held = new Set<Dir>();
  /** When down started being held, ms. */
  private downSince = 0;

  press(dir: Dir, now = performance.now()) {
    if (dir === 'down' && !this.held.has('down')) this.downSince = now;
    this.held.add(dir);
  }

  release(dir: Dir) {
    this.held.delete(dir);
  }

  clear() {
    this.held.clear();
  }

  read(now = performance.now()): CarInput {
    const h = this.held;
    const held = (now - this.downSince) / 1000;
    const down = h.has('down') ? Math.min(1, CAR.brakeStart + ((1 - CAR.brakeStart) * held) / CAR.brakeRamp) : 0;
    return { accel: Number(h.has('up')) - down, steer: Number(h.has('right')) - Number(h.has('left')) };
  }
}

const KEYS: Record<string, Dir> = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
};

/** Arrows or WASD. Keys held while typing are ignored, and so are the browser's shortcuts (Ctrl+S, Cmd+D). */
export function bindKeyboard(pad: Pad, target: Window = window) {
  target.addEventListener('keydown', (e) => {
    const dir = KEYS[e.code];
    if (!dir || e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement) return;
    // arrows would otherwise move the focus between tabs and buttons
    e.preventDefault();
    pad.press(dir);
  });
  target.addEventListener('keyup', (e) => {
    const dir = KEYS[e.code];
    if (dir) pad.release(dir);
    // macOS says nothing of a key released while Cmd is down
    if (e.key === 'Meta') pad.clear();
  });
  // a key released while the window had no focus would stay held forever
  target.addEventListener('blur', () => pad.clear());
}

/**
 * On-screen arrows for touch screens: each button holds its direction while a finger is on it.
 * Several fingers at once work (one per button), as with the keyboard.
 */
export function bindTouchArrows(pad: Pad, buttons: Iterable<HTMLElement>) {
  for (const button of buttons) {
    const dir = button.dataset.dir as Dir | undefined;
    if (!dir) continue;
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      button.classList.add('held');
      pad.press(dir);
    });
    const up = () => {
      button.classList.remove('held');
      pad.release(dir);
    };
    button.addEventListener('pointerup', up);
    button.addEventListener('pointercancel', up);
    button.addEventListener('lostpointercapture', up);
    // no long-press menu on the buttons
    button.addEventListener('contextmenu', (e) => e.preventDefault());
  }
}

/** The parts of a Gamepad we read (standard mapping). */
export interface GamepadLike {
  axes: readonly number[];
  buttons: readonly { pressed: boolean; value: number }[];
}

const DEADZONE = 0.15;

/**
 * A gamepad in the standard mapping (Xbox or PlayStation layout): left stick or d-pad to steer,
 * right trigger to accelerate, left trigger to brake and reverse.
 */
export function readGamepad(pad: GamepadLike): CarInput {
  const b = (i: number) => pad.buttons[i] ?? { pressed: false, value: 0 };
  const stick = pad.axes[0] ?? 0;
  const steer = Math.abs(stick) > DEADZONE ? stick : Number(b(15).pressed) - Number(b(14).pressed);
  const accel = Math.max(b(7).value, Number(b(12).pressed)) - Math.max(b(6).value, Number(b(13).pressed));
  return { accel, steer };
}

/** All connected gamepads (standard mapping only), summed. */
export function readGamepads(): CarInput {
  const sum = { accel: 0, steer: 0 };
  for (const g of navigator.getGamepads?.() ?? []) {
    if (!g || g.mapping !== 'standard') continue;
    const i = readGamepad(g);
    sum.accel += i.accel;
    sum.steer += i.steer;
  }
  return sum;
}

/** Several controls at once: their inputs add up, each axis kept within -1…1. */
export function combine(...inputs: CarInput[]): CarInput {
  return {
    accel: clamp(inputs.reduce((s, i) => s + i.accel, 0)),
    steer: clamp(inputs.reduce((s, i) => s + i.steer, 0)),
  };
}

/** Whether the screen is touched rather than clicked (phones, tablets): then the on-screen arrows show. */
export function isTouchScreen(): boolean {
  return matchMedia('(pointer: coarse)').matches;
}
