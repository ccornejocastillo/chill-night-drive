import { type EngineSpec, ENGINES, type VehicleName } from '../config';

/**
 * How an engine revs (docs/design.md §5.8): its gears change by themselves, up later the harder it is
 * driven, and the clutch slips to set off. It moves nothing, it only follows the vehicle: the sound and the
 * car's tachometer read it.
 */
export class Engine {
  /** Turns a minute, and the gear it is in, from 1 on. */
  rpm = 0;
  gear = 1;
  /** How hard it pulls, 0–1: the throttle, let go for a moment while the gear changes. */
  load = 0;
  private readonly spec: EngineSpec;
  /** Seconds left of the gear change, and of the start: it flares up when it catches, then settles. */
  private shifting = 0;
  private starting: number;

  constructor(vehicle: VehicleName) {
    this.spec = ENGINES[vehicle];
    this.starting = this.spec.start;
  }

  /** @param speed m/s, either way; `throttle` 0–1 */
  update(dt: number, speed: number, throttle: number) {
    const { idle, limit, gears, up, down, slip, shift, inertia } = this.spec;
    const kmh = Math.abs(speed) * 3.6;
    const at = (gear: number) => (kmh / gears[gear - 1]) * 1000;
    this.shifting = Math.max(0, this.shifting - dt);
    this.starting = Math.max(0, this.starting - dt);
    if (!this.shifting) {
      const next = at(this.gear) > up[0] + (up[1] - up[0]) * throttle && this.gear < gears.length ? this.gear + 1 : at(this.gear) < down && this.gear > 1 ? this.gear - 1 : this.gear;
      if (next !== this.gear) {
        this.gear = next;
        this.shifting = shift;
      }
    }
    // in first, the clutch slips until the wheels catch up with the engine
    const slipping = this.gear === 1 ? idle + slip * throttle : idle;
    const target = this.starting > 0 ? idle * 1.9 : Math.min(limit, Math.max(slipping, at(this.gear)));
    this.rpm += (target - this.rpm) * Math.min(1, dt / inertia);
    const pull = this.shifting ? 0 : throttle;
    this.load += (pull - this.load) * Math.min(1, dt * 12);
  }
}
