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

/** Arrows or WASD as car input (Drive mode). Keys held while typing a link are ignored. */
export class Keyboard {
  private readonly held = { ...DIRS };

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      const dir = KEYS[e.code];
      if (!dir || e.target instanceof HTMLInputElement) return;
      // arrows would otherwise move the focus between tabs and buttons
      e.preventDefault();
      this.held[dir] = true;
    });
    target.addEventListener('keyup', (e) => {
      const dir = KEYS[e.code];
      if (dir) this.held[dir] = false;
    });
    // a key released while the window had no focus would stay held forever
    target.addEventListener('blur', () => Object.assign(this.held, DIRS));
  }

  read(): CarInput {
    const h = this.held;
    return { accel: Number(h.up) - Number(h.down), steer: Number(h.right) - Number(h.left) };
  }
}
