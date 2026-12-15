import { SIGNALS } from '../config';
import type { Route } from '../route/route';

export const CYCLE = SIGNALS.green + SIGNALS.amber + SIGNALS.red;

/** A signal for timing: where it stands and the direction of its road, radians. */
export type Placed = [x: number, z: number, a: number];

type Group = { x: number; z: number; a: number; offset: number };

/**
 * When each traffic light is green, amber or red (docs/design.md §5.3), with no rendering, so it is
 * tested on its own. Signals within `SIGNALS.groupRadius` of each other form an intersection that
 * shares one cycle; the cross street runs half a cycle out of phase. `clearAhead` keeps the car from
 * ever running a red.
 */
export class SignalTiming {
  private readonly groupOf: Group[] = [];
  /** 0 for signals along their intersection's main axis, half a cycle for the cross street. */
  private readonly baseAxisOffset: number[] = [];
  /** The axis offset in use: the base one, or the leader's while a signal follows it (clearAhead). */
  private readonly axisOffset: number[] = [];
  /** Signals currently following another signal of their intersection. */
  private readonly following = new Set<number>();

  /** `random` gives each intersection its starting point in the cycle. */
  constructor(
    private readonly signals: Placed[],
    random: () => number,
  ) {
    const groups: Group[] = [];
    for (const [x, z, a] of signals) {
      let g = groups.find((G) => Math.hypot(G.x - x, G.z - z) < SIGNALS.groupRadius);
      if (!g) groups.push((g = { x, z, a, offset: random() * CYCLE }));
      this.groupOf.push(g);
      const base = Math.abs(Math.cos(a - g.a)) > 0.7 ? 0 : CYCLE / 2;
      this.baseAxisOffset.push(base);
      this.axisOffset.push(base);
    }
  }

  /** Where signal `i` is in its cycle at time `t`, in seconds from the start of its green. */
  phase(i: number, t: number): number {
    return (t + this.groupOf[i].offset + this.axisOffset[i]) % CYCLE;
  }

  /** Shifts signal `i`'s intersection so that, at time `t`, the signal is at `target` in its cycle. */
  private setPhase(i: number, t: number, target: number) {
    this.groupOf[i].offset = (((target - t - this.axisOffset[i]) % CYCLE) + 2 * CYCLE) % CYCLE;
  }

  /**
   * The car never runs a red. Signals ahead on the route, facing the car's direction: red or amber
   * within `lookAhead` skips to a few seconds before green (the cross street still gets its amber);
   * under `extendWithin`, a green about to end is stretched. When the route turns inside an
   * intersection and passes two of its signals on different axes, the farther one follows the nearer
   * one, so both are green; once the car is past it, it goes back to its own axis, so the cross
   * streets alternate again.
   */
  clearAhead(t: number, route: Route, s: number) {
    const { green, lookAhead, skipTo, extendWithin } = SIGNALS;
    const leaders = new Map<Group, number>();
    const seen = new Set<number>();
    for (let d = 8; d <= lookAhead; d += 6) {
      const q = route.at(s + d);
      const h = route.heading(s + d);
      this.signals.forEach(([x, z, a], i) => {
        if (seen.has(i)) return;
        if (Math.abs(x - q.x) > 10 || Math.abs(z - q.y) > 10 || Math.hypot(x - q.x, z - q.y) > 10) return;
        if (Math.abs(Math.cos(a - h)) < 0.7) return;
        seen.add(i);
        const group = this.groupOf[i];
        const leader = leaders.get(group);
        if (leader !== undefined) {
          this.axisOffset[i] = this.axisOffset[leader];
          this.following.add(i);
          return;
        }
        leaders.set(group, i);
        const c = this.phase(i, t);
        if (c >= green && c < CYCLE - skipTo) this.setPhase(i, t, CYCLE - skipTo);
        else if (d < extendWithin && c >= green - 3) this.setPhase(i, t, 5);
      });
    }
    // a follower that is no longer ahead and is not right next to the car has been passed (or the
    // route went elsewhere): back to its own axis
    const car = route.at(s);
    for (const i of this.following) {
      const [x, z] = this.signals[i];
      if (seen.has(i) || Math.hypot(x - car.x, z - car.y) < 15) continue;
      this.axisOffset[i] = this.baseAxisOffset[i];
      this.following.delete(i);
    }
  }
}
