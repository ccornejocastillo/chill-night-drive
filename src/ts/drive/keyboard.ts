import { CAR } from '../config';
import type { CarInput } from './car';

const KEYS: Record<string, keyof typeof DIRS> = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
};
const DIRS = { up: false, down: false, left: false, right: false };

/**
 * Arrows or WASD as car input (Drive mode). Keys held while typing a link are ignored. ↑ is full
 * throttle (the car itself eases off past the speed limit); ↓ brakes harder the longer it is held.
 */
export class Keyboard {
  private readonly held = { ...DIRS };
  /** When down started being held, ms (performance.now). */
  private downSince = 0;

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      const dir = KEYS[e.code];
      if (!dir || e.target instanceof HTMLInputElement) return;
      // arrows would otherwise move the focus between tabs and buttons
      e.preventDefault();
      if (!this.held[dir] && dir === 'down') this.downSince = performance.now();
      this.held[dir] = true;
    });
    target.addEventListener('keyup', (e) => {
      const dir = KEYS[e.code];
      if (dir) this.held[dir] = false;
    });
    // a key released while the window had no focus would stay held forever
    target.addEventListener('blur', () => Object.assign(this.held, DIRS));
  }

  read(now = performance.now()): CarInput {
    const h = this.held;
    const held = (now - this.downSince) / 1000;
    const down = h.down ? Math.min(1, CAR.brakeStart + ((1 - CAR.brakeStart) * held) / CAR.brakeRamp) : 0;
    return { accel: Number(h.up) - down, steer: Number(h.right) - Number(h.left) };
  }
}
