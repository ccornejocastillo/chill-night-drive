import { WEATHER } from '../config';

const between = (random: () => number, [lo, hi]: readonly [number, number]) => lo + random() * (hi - lo);

/**
 * Random weather (docs/design.md §7, Phase 5.2): dry spells and rain showers take turns, with
 * random lengths and strengths. `intensity` (0 = dry, 1 = the heaviest rain) eases towards the
 * current target, so a shower starts with a few drops and ends the same way. Runs on the game
 * clock, so it waits while the game is paused. Pure, so it is tested on its own.
 */
export class Weather {
  /** How hard it rains now, 0–1. */
  intensity = 0;
  /** How much water lies on the streets, 0–1: it gathers while it rains and dries slowly after. */
  wetness = 0;
  private target = 0;
  private timer: number;

  constructor(private readonly random: () => number = Math.random) {
    // the first shower comes after a while, not right away
    this.timer = between(random, WEATHER.firstRain);
  }

  /** Whether it is raining, or starting to (what the Rain button shows). */
  get raining(): boolean {
    return this.target > 0;
  }

  update(dt: number) {
    this.timer -= dt;
    if (this.timer <= 0) this.raining ? this.stop() : this.start();
    const step = dt / WEATHER.ramp;
    this.intensity += Math.max(-step, Math.min(step, this.target - this.intensity));
    // a light shower wets the street too, only slower
    if (this.intensity > 0) this.wetness = Math.min(1, this.wetness + (dt * this.intensity) / WEATHER.soak);
    else this.wetness = Math.max(0, this.wetness - dt / WEATHER.drying);
  }

  /** The Rain button: starts a shower now, or ends the current one. Then the weather goes on as usual. */
  toggle() {
    if (this.raining) this.stop();
    else this.start();
  }

  private start() {
    this.target = between(this.random, WEATHER.strength);
    this.timer = between(this.random, WEATHER.rain);
  }

  private stop() {
    this.target = 0;
    this.timer = between(this.random, WEATHER.dry);
  }
}
