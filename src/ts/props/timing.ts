import { SIGNALS } from '../config';

export const CYCLE = SIGNALS.green + SIGNALS.amber + SIGNALS.red;

/** A signal for timing: where it stands and the direction of its road, radians. */
export type Placed = [x: number, z: number, a: number];

type Group = { x: number; z: number; a: number; offset: number };

/**
 * When each traffic light is green, amber or red (docs/design.md §5.3), with no rendering, so it is
 * tested on its own. Signals within `SIGNALS.groupRadius` of each other form an intersection that
 * shares one cycle; the cross street runs half a cycle out of phase.
 */
export class SignalTiming {
  private readonly groupOf: Group[] = [];
  /** 0 for signals along their intersection's main axis, half a cycle for the cross street. */
  private readonly axisOffset: number[] = [];

  /** `random` gives each intersection its starting point in the cycle. */
  constructor(signals: Placed[], random: () => number) {
    const groups: Group[] = [];
    for (const [x, z, a] of signals) {
      let g = groups.find((G) => Math.hypot(G.x - x, G.z - z) < SIGNALS.groupRadius);
      if (!g) groups.push((g = { x, z, a, offset: random() * CYCLE }));
      this.groupOf.push(g);
      const base = Math.abs(Math.cos(a - g.a)) > 0.7 ? 0 : CYCLE / 2;
      this.axisOffset.push(base);
    }
  }

  /** Where signal `i` is in its cycle at time `t`, in seconds from the start of its green. */
  phase(i: number, t: number): number {
    return (t + this.groupOf[i].offset + this.axisOffset[i]) % CYCLE;
  }
}
