import type { VehicleName } from '../config';
import type { CarInput } from '../drive/car';

/**
 * The question at the start (docs/design.md §5.7): motorcycle or car. It comes up once the city is ready,
 * over the windshield, and the vehicle pointed at shows behind it. A click, Enter or the accelerator starts
 * in it; the arrows, a gamepad's stick or pointing change it.
 */
export class Picker {
  private readonly buttons: HTMLButtonElement[];
  private current: VehicleName = 'motorcycle';
  /** A gamepad's pedal or stick held from before does not count until it is let go. */
  private armed = false;

  /**
   * @param preview shows a vehicle behind the question
   * @param choose starts the game in it; called once
   */
  constructor(
    private readonly el: HTMLDialogElement,
    private readonly preview: (vehicle: VehicleName) => void,
    private readonly choose: (vehicle: VehicleName) => void,
  ) {
    this.buttons = [...el.querySelectorAll<HTMLButtonElement>('[data-vehicle]')];
    for (const b of this.buttons) {
      const name = b.dataset.vehicle as VehicleName;
      b.addEventListener('focus', () => this.point(name));
      // moving over it, not just being there: the pointer may rest where the box comes up
      b.addEventListener('pointermove', () => b.focus());
      b.addEventListener('click', () => {
        this.point(name);
        el.close();
      });
    }
    el.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') this.move(-1);
      else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') this.move(1);
      else return;
      e.preventDefault();
    });
    // Esc closes it too: the game starts in the one pointed at
    el.addEventListener('close', () => {
      this.choose(this.current);
      el.remove();
    }, { once: true });
  }

  get isOpen(): boolean {
    return this.el.open;
  }

  /** Asks, pointing at `vehicle`. */
  open(vehicle: VehicleName) {
    this.current = vehicle;
    this.el.showModal();
    this.buttons.find((b) => b.dataset.vehicle === vehicle)?.focus();
  }

  /** Called every frame while open, with what the gamepads say. */
  read(input: CarInput) {
    const [side, go] = [Math.abs(input.steer) > 0.5, input.accel > 0.5];
    if (this.armed && go) this.el.close();
    else if (this.armed && side) this.move(Math.sign(input.steer));
    this.armed = !side && !go;
  }

  private move(by: number) {
    const i = this.buttons.findIndex((b) => b.dataset.vehicle === this.current);
    this.buttons[Math.max(0, Math.min(this.buttons.length - 1, i + by))].focus();
  }

  private point(vehicle: VehicleName) {
    if (vehicle === this.current) return;
    this.current = vehicle;
    this.preview(vehicle);
  }
}
