import { CAR, GATES, SIGNALS, TRAFFIC } from '../config';
import type { Road } from '../types';
import { type Junction, type Lane, type Path, StreetNetwork } from './network';

// The other cars (docs/design.md §5.4): where each one is and how it drives. No three.js and no DOM,
// so it is tested on its own; traffic.ts draws it.

export type Kind = keyof typeof TRAFFIC.kinds;

/** The player's car, as the others see it. Speed is signed, m/s. */
export interface Player {
  x: number;
  z: number;
  heading: number;
  speed: number;
  /** The size of its body, meters (the car's when absent). */
  length?: number;
  width?: number;
}

/** Another car. `route[0]` is the path it is on, `s` how far along it its middle is; the rest of `route` is where it goes next. */
export interface Vehicle {
  kind: Kind;
  length: number;
  width: number;
  /** Picks its paint. */
  paint: number;
  route: Path[];
  s: number;
  speed: number;
  /** The share of the limit this driver holds. */
  pace: number;
  braking: boolean;
  x: number;
  z: number;
  heading: number;
  /** Meters driven, and the junctions it may cross: each is given back once it has driven past `until`. */
  driven: number;
  crossing: { junction: Junction; path: Path; until: number }[];
  /** Seconds standing still, other than at a red light. */
  waiting: number;
}

/** A level crossing of a street: where, the street, how far before it cars stop (going along the street's points, and against them), and whether they must now. */
export interface Gate {
  x: number;
  z: number;
  road: number;
  back: [number, number];
  shut: (t: number) => boolean;
}

/** A level crossing as one lane meets it, in meters along the lane: where cars stop, and where they are clear of it. */
interface Stop {
  at: number;
  past: number;
  gate: Gate;
}

/** Below this length of street between two junctions a car does not stop there: it waits until it can cross both. */
const SHORT = 18;

/** A curve across a junction passes the player's middle at least this far, or the driver waits, meters. */
const CLEAR_OF_PLAYER = 2.4;

/** The longest car, meters. */
const LONGEST = Math.max(...Object.values(TRAFFIC.kinds).map((k) => k.length));

const NONE: Stop[] = [];

/** A car standing this long (s) before a junction it could cross gives its turn up. */
const HELD_UP = 6;

export class TrafficSim {
  readonly cars: Vehicle[] = [];
  readonly network: StreetNetwork;
  /** Where cars can appear: points every 20 m along every street, each way. */
  private readonly spots: { lane: Lane; at: number; x: number; z: number; weight: number }[] = [];
  private last: { x: number; z: number } | null = null;
  private nextSpawn = 0;
  private readonly stops = new Map<Path, Stop[]>();

  /**
   * `phase` tells where a traffic light is in its cycle (seconds from the start of its green) at a
   * time; `lights` are where they stand.
   */
  constructor(
    private readonly roads: Road[],
    lights: (readonly [number, number, number])[],
    private readonly phase: (light: number, t: number) => number,
    private readonly random: () => number,
    private readonly gates: Gate[] = [],
  ) {
    this.network = new StreetNetwork(roads, lights, (SIGNALS.green + SIGNALS.amber + SIGNALS.red) / 2);
    for (const lane of this.network.lanes) this.waitBefore(lane);
    for (const lane of this.network.lanes) {
      if (lane.length < 30) continue;
      const weight = roads[lane.road][5] ? TRAFFIC.mainShare : 1;
      const m = lane.middle;
      let done = 0;
      let next = 15;
      for (let i = 1; i < m.length; i++) {
        const l = Math.hypot(m[i][0] - m[i - 1][0], m[i][1] - m[i - 1][1]);
        for (; next < done + l && next < lane.length - 12; next += 20) {
          const t = (next - done) / l;
          this.spots.push({ lane, at: next / lane.length, x: m[i - 1][0] + (m[i][0] - m[i - 1][0]) * t, z: m[i - 1][1] + (m[i][1] - m[i - 1][1]) * t, weight });
        }
        done += l;
      }
    }
  }

  /** Where a lane has a level crossing too near the junction after it for a car to wait between both, the wait for the junction is before the crossing. */
  private waitBefore(lane: Lane) {
    for (const g of this.gates) {
      if (g.road !== lane.road) continue;
      const m = lane.middle;
      const i = m.findIndex(([x, z]) => Math.hypot(x - g.x, z - g.z) < 0.5);
      if (i < 0) continue;
      let left = 0;
      for (let k = i; k + 1 < m.length; k++) left += Math.hypot(m[k + 1][0] - m[k][0], m[k + 1][1] - m[k][1]);
      if (left - lane.stop < GATES.room + LONGEST) lane.stop = left + this.back(g, lane) + GATES.line.before;
    }
  }

  /** How far before a crossing a lane's barrier is. */
  private back(g: Gate, lane: Lane): number {
    const f = this.roads[lane.road][1];
    const index = ([x, z]: [number, number]) => {
      let best = 0;
      for (let i = 0; i < f.length; i += 2) if (Math.hypot(f[i] - x, f[i + 1] - z) < Math.hypot(f[best] - x, f[best + 1] - z)) best = i;
      return best;
    };
    return g.back[index(lane.middle[0]) <= index(lane.middle[1]) ? 0 : 1];
  }

  /** The level crossings on a lane's path. */
  private stopsOn(p: Path): Stop[] {
    if (!p.lane || !this.gates.length) return NONE;
    const known = this.stops.get(p);
    if (known) return known;
    const lane = p.lane;
    const out: Stop[] = [];
    for (const g of this.gates) {
      if (g.road !== lane.road || !lane.middle.some(([x, z]) => Math.hypot(x - g.x, z - g.z) < 0.5)) continue;
      let i = 0;
      for (let k = 1; k < p.x.length; k++) if (Math.hypot(p.x[k] - g.x, p.z[k] - g.z) < Math.hypot(p.x[i] - g.x, p.z[i] - g.z)) i = k;
      const back = this.back(g, lane) + GATES.line.before;
      out.push({ at: p.s[i] - back, past: p.s[i] + back, gate: g });
    }
    this.stops.set(p, out);
    return out;
  }

  /** Moves every car `dt` seconds on; `t` is the game clock (the traffic lights'). */
  update(dt: number, t: number, player: Player) {
    this.populate(t, player);
    // everyone decides on the same picture, then everyone moves
    const wanted = this.cars.map((c) => this.decide(c, t, player));
    this.cars.forEach((c, i) => this.move(c, wanted[i], dt, t));
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i];
      const d = Math.hypot(c.x - player.x, c.z - player.z);
      if (d > TRAFFIC.gone || (c.waiting > TRAFFIC.stuck.after && d > TRAFFIC.stuck.beyond)) this.remove(i);
    }
  }

  /** Whether a circle touches one of the cars (the player's car does not go through them). */
  touches(x: number, z: number, r: number): boolean {
    for (const c of this.cars) {
      const [dx, dz] = [x - c.x, z - c.z];
      if (Math.abs(dx) > 5 || Math.abs(dz) > 5) continue;
      const [cos, sin] = [Math.cos(c.heading), Math.sin(c.heading)];
      const along = Math.max(0, Math.abs(dx * cos + dz * sin) - c.length / 2);
      const aside = Math.max(0, Math.abs(dz * cos - dx * sin) - c.width / 2);
      if (along * along + aside * aside < r * r) return true;
    }
    return false;
  }

  private remove(i: number) {
    const [c] = this.cars.splice(i, 1);
    for (const { junction } of c.crossing) junction.crossing = junction.crossing.filter((x) => x.car !== c);
  }

  /** Keeps the right number of cars around: at the start (or after a trip) all at once, then a few at a time, far away. */
  private populate(t: number, player: Player) {
    const jumped = !this.last || Math.hypot(player.x - this.last.x, player.z - this.last.z) > 60;
    this.last = { x: player.x, z: player.z };
    if (jumped) while (this.cars.length) this.remove(this.cars.length - 1);
    else if (t < this.nextSpawn && t > this.nextSpawn - 1) return;
    this.nextSpawn = t + 0.4;

    const [near, far] = TRAFFIC.spawn;
    const around = this.spots.map((s) => ({ s, d: Math.hypot(s.x - player.x, s.z - player.z) })).filter(({ d }) => d < far);
    // each spot is 20 m of one way of a street
    const km = around.reduce((sum, { s }) => sum + s.weight * 0.01, 0);
    const target = Math.min(TRAFFIC.max, Math.max(TRAFFIC.min, Math.round(km * TRAFFIC.perKm)));
    const missing = target - this.cars.length;
    if (missing <= 0) return;
    const ring = around.filter(({ d }) => d > (jumped ? TRAFFIC.first : near)).map(({ s }) => s);
    for (let k = 0, tries = 0; k < (jumped ? missing : 1) && tries < 60 && ring.length; tries++) {
      const spot = ring[Math.floor(this.random() * ring.length)];
      if (this.random() * TRAFFIC.mainShare > spot.weight) continue;
      const ahead = (spot.x - player.x) * Math.cos(player.heading) + (spot.z - player.z) * Math.sin(player.heading) > 0;
      if (!jumped && ahead !== this.random() < TRAFFIC.ahead) continue;
      if (this.cars.some((c) => Math.hypot(c.x - spot.x, c.z - spot.z) < TRAFFIC.apart)) continue;
      if (this.gates.some((g) => Math.hypot(g.x - spot.x, g.z - spot.z) < 14)) continue;
      this.spawn(spot.lane, spot.at);
      k++;
    }
  }

  /** Puts a car on a street, `at` of the way along it, already rolling. */
  spawn(lane: Lane, at: number): Vehicle {
    const r = this.random;
    const k = Math.floor(r() * lane.lanes.length);
    const path = this.network.path(lane, k);
    let pick = r();
    let kind: Kind = 'sedan';
    for (const [name, { share }] of Object.entries(TRAFFIC.kinds) as [Kind, { share: number }][]) {
      kind = name;
      if ((pick -= share) <= 0) break;
    }
    const { length, width } = TRAFFIC.kinds[kind];
    const [slow, fast] = TRAFFIC.pace;
    const pace = slow + (fast - slow) * r();
    const c: Vehicle = {
      kind, length, width, pace,
      paint: Math.floor(r() * TRAFFIC.paints.length),
      route: [path],
      s: at * path.length,
      speed: 0,
      braking: false,
      x: 0, z: 0, heading: 0, driven: 0, crossing: [], waiting: 0,
    };
    this.plan(c);
    // slow enough to stop at the end of the street, whatever its light says
    const left = path.length - c.s - length / 2 - lane.stop + this.margin(path) - 2;
    c.speed = Math.min(path.limit * pace, this.curveSpeed(c), Math.sqrt(2 * TRAFFIC.brake * Math.max(0, left)));
    this.place(c);
    this.cars.push(c);
    return c;
  }

  /** Extends the route until it reaches as far as the driver looks. */
  private plan(c: Vehicle) {
    let ahead = -c.s;
    for (const p of c.route) ahead += p.length;
    while (ahead < TRAFFIC.look + 30 || c.route[c.route.length - 1].junction) {
      const last = c.route[c.route.length - 1];
      const exit = this.network.exit(last.lane!, this.random);
      const to = this.network.path(exit, Math.floor(this.random() * exit.lanes.length));
      const curve = this.network.curve(last, to);
      c.route.push(curve, to);
      ahead += curve.length + to.length;
    }
  }

  /** The most the car may do now so as to take every bend ahead at its own speed. */
  private curveSpeed(c: Vehicle): number {
    let v = Infinity;
    let offset = -c.s;
    for (const p of c.route) {
      if (offset > TRAFFIC.look) break;
      for (let i = 0; i < p.s.length; i++) {
        const d = offset + p.s[i];
        if (d < -1 || d > TRAFFIC.look) continue;
        const at = Math.min(p.speed[i], p.limit * c.pace);
        v = Math.min(v, Math.sqrt(at * at + 2 * TRAFFIC.brake * 0.7 * Math.max(0, d)));
      }
      offset += p.length;
    }
    return v;
  }

  /** The acceleration the driver chooses. */
  private decide(c: Vehicle, t: number, player: Player): number {
    const { accel, brake, headway, gap: standstill } = TRAFFIC;
    const v = c.speed;
    const free = Math.max(0.5, this.curveSpeed(c));
    // over the speed of the bend ahead: ease off, else pull towards it
    let a = v > free ? Math.max(-brake * 1.6, (free - v) * 2) : accel * (1 - (v / free) ** 4);
    /** Keeps behind something `gap` m ahead of the bumper that moves at `speed`. */
    const follow = (gap: number, speed: number) => {
      const want = standstill + Math.max(0, v * headway + (v * (v - speed)) / (2 * Math.sqrt(accel * brake)));
      a = Math.min(a, accel * (1 - Math.min(1, v / free) ** 4 - (want / Math.max(gap, 0.3)) ** 2));
    };
    const nose = c.s + c.length / 2;

    // the car ahead on the same way, or one that is still leaving the same lane on another curve
    let offset = 0;
    c.route.forEach((p, k) => {
      if (offset - nose > TRAFFIC.look) return;
      for (const o of this.cars) {
        if (o === c) continue;
        const on = o.route[0];
        const tail = o.s - o.length / 2;
        if (on === p) {
          if (k > 0 || o.s > c.s) follow(offset + tail - nose, o.speed);
        } else if (p.junction && on.from === p.from && on.junction && tail < 6 && (k > 0 || o.s > c.s)) follow(offset + tail - nose, o.speed);
      }
      offset += p.length;
    });

    this.meetPlayer(c, player, follow);

    // level crossings: stop before one that closes, or where there is no room past it
    offset = 0;
    let shut = Infinity;
    for (const p of c.route) {
      if (offset - nose > TRAFFIC.look || shut < Infinity) break;
      for (const { at, past, gate } of this.stopsOn(p)) {
        const left = offset + at - nose;
        // over the line there is no going back; nor for one too near to stop when the lights begin
        if (left < -1.2 || left < ((v * v) / (2 * brake)) * 0.7 - 0.5) continue;
        if (!gate.shut(t) && this.roomPast(c, p, at, past, player)) continue;
        follow(Math.max(0.3, left + standstill), 0);
        shut = Math.min(shut, offset + at);
      }
      offset += p.length;
    }

    // junctions: ask to cross when it is time to brake for the line, and stop there if the answer is no
    offset = 0;
    for (let k = 0; k + 1 < c.route.length; k++) {
      const p = c.route[k];
      offset += p.length;
      if (!p.lane) continue;
      const curve = c.route[k + 1];
      const line = offset - Math.max(0, p.lane.stop - this.margin(p));
      const left = line - nose;
      const braking = (v * v) / (2 * brake);
      if (left > Math.max(TRAFFIC.look, braking + 10)) break;
      const held = c.crossing.some((x) => x.path === curve);
      // past the line there is no going back
      if (held && left < 0) continue;
      const color = this.color(p.lane, t);
      // (nor is one asked for from behind a closed level crossing)
      const pass = (color === 'green' || (color === 'amber' && left < braking * 0.8)) && shut > offset;
      // nor does a car that is held up before the line (behind the player, say) keep the others waiting
      const heldUp = c.waiting > HELD_UP;
      if (held && (!pass || heldUp)) this.release(c, curve);
      if (pass && !(held && heldUp) && (held || (left < braking + 10 && this.ask(c, k, offset, player, t)))) continue;
      if (left > -1.5 || !held) follow(Math.max(0.3, left + standstill - 0.6), 0);
      break;
    }
    return Math.max(-TRAFFIC.hardBrake, a);
  }

  /** The distance from the end of a lane's path to its junction's middle. */
  private margin(p: Path): number {
    const n = p.x.length - 1;
    const j = p.lane!.to;
    const h = p.heading(p.length);
    // along the way of travel only: the lane runs beside the middle line
    return Math.max(0, (j.x - p.x[n]) * Math.cos(h) + (j.z - p.z[n]) * Math.sin(h));
  }

  private color(lane: Lane, t: number): 'green' | 'amber' | 'red' {
    if (!lane.light) return 'green';
    const cycle = SIGNALS.green + SIGNALS.amber + SIGNALS.red;
    const p = (this.phase(lane.light.index, t) + lane.light.shift) % cycle;
    return p < SIGNALS.green ? 'green' : p < SIGNALS.green + SIGNALS.amber ? 'amber' : 'red';
  }

  /** The player's car when it is in the way at point `i` of a path: where its back is along the path, and how fast it goes that way. */
  private playerAt(p: Path, i: number, c: Vehicle, player: Player): { back: number; speed: number } | null {
    const h = Math.atan2(p.z[Math.min(i + 1, p.z.length - 1)] - p.z[Math.max(0, i - 1)], p.x[Math.min(i + 1, p.x.length - 1)] - p.x[Math.max(0, i - 1)]);
    const [dx, dz] = [player.x - p.x[i], player.z - p.z[i]];
    const [along, aside] = [dx * Math.cos(h) + dz * Math.sin(h), dz * Math.cos(h) - dx * Math.sin(h)];
    const turned = player.heading - h;
    // its body as a box seen from this lane: how much of the lane and of the way it takes
    const [l, w] = [(player.length ?? CAR.length) / 2, (player.width ?? CAR.width) / 2];
    const half = w * Math.abs(Math.cos(turned)) + l * Math.abs(Math.sin(turned));
    const long = l * Math.abs(Math.cos(turned)) + w * Math.abs(Math.sin(turned));
    if (Math.abs(along) > 1.5 || Math.abs(aside) > half + c.width / 2 + 0.25) return null;
    return { back: p.s[i] + along - long, speed: player.speed * Math.cos(turned) };
  }

  /** Whether a car finds room past a level crossing (`at` to `past` along its path), behind whoever has stopped there, the player too, and those already on their way to stop behind them. */
  private roomPast(c: Vehicle, p: Path, at: number, past: number, player: Player): boolean {
    const ahead = this.cars.filter((o) => o !== c && o.route[0] === p && (c.route[0] !== p || o.s > c.s));
    const stopped = ahead.filter((o) => o.speed < 2).map((o) => o.s - o.length / 2);
    for (let i = 0; i < p.s.length; i++) {
      const met = p.s[i] > at && this.playerAt(p, i, c, player);
      if (!met) continue;
      if (met.speed < 2) stopped.push(met.back);
      break;
    }
    return stopped.every((back) => {
      const between = ahead.filter((o) => o.speed >= 2 && o.s < back);
      return back < at || back >= past + c.length + between.reduce((sum, o) => sum + o.length + TRAFFIC.gap, 0);
    });
  }

  /** Slows for the player's car when it is on the way ahead, on this car's lane. */
  private meetPlayer(c: Vehicle, player: Player, follow: (gap: number, speed: number) => void) {
    const reach = Math.min(TRAFFIC.look, (c.speed * c.speed) / TRAFFIC.brake + 14);
    if (Math.hypot(player.x - c.x, player.z - c.z) > reach + 6) return;
    let offset = -c.s;
    for (const p of c.route) {
      if (offset > reach) return;
      for (let i = 0; i < p.s.length; i++) {
        const d = offset + p.s[i];
        if (d < 1 || d > reach) continue;
        const met = this.playerAt(p, i, c, player);
        if (!met) continue;
        follow(offset + met.back - c.length / 2, Math.max(0, met.speed));
        return;
      }
      offset += p.length;
    }
  }

  /** Whether the player's car is, or will be within 1.5 s, on a curve across a junction, other than behind this car. */
  private playerOn(c: Vehicle, curve: Path, player: Player): boolean {
    const [fx, fz] = [Math.cos(player.heading), Math.sin(player.heading)];
    if (Math.hypot(player.x - c.x, player.z - c.z) > 60) return false;
    const behind = (player.x - c.x) * Math.cos(c.heading) + (player.z - c.z) * Math.sin(c.heading) < 0;
    if (behind && Math.cos(player.heading - c.heading) > 0.5) return false;
    for (let k = 0; k <= 3; k++) {
      const [x, z] = [player.x + fx * player.speed * k * 0.5, player.z + fz * player.speed * k * 0.5];
      for (let i = 0; i < curve.x.length; i++) if (Math.hypot(curve.x[i] - x, curve.z[i] - z) < CLEAR_OF_PLAYER) return true;
    }
    return false;
  }

  /**
   * Asks for the junction after `route[k]`, whose path ends `end` m along the route: granted when no
   * car crossing it gets in the way, the street after it has room, and (if that street is too short to
   * wait in) the next junction can be had too.
   */
  private ask(c: Vehicle, k: number, end: number, player: Player, t: number): boolean {
    const got: { junction: Junction; path: Path; until: number }[] = [];
    let offset = end;
    for (let i = k; i + 2 < c.route.length; i += 2) {
      const curve = c.route[i + 1];
      const to = c.route[i + 2];
      const junction = curve.junction!;
      offset += curve.length;
      if (junction.crossing.some((x) => x.car !== c && this.network.clash(x.path, curve))) return false;
      if (this.playerOn(c, curve, player)) return false;
      // room to leave the junction clear
      if (this.cars.some((o) => o !== c && o.route[0] === to && o.speed < 2 && o.s - o.length / 2 < c.length + 2)) return false;
      // nor into a level crossing right after it that is closed, or with no room past it
      if (this.stopsOn(to).some((s) => s.at < c.length + 1.5 && (s.gate.shut(t) || !this.roomPast(c, to, s.at, s.past, player)))) return false;
      if (!c.crossing.some((x) => x.path === curve)) got.push({ junction, path: curve, until: c.driven + offset - c.s + c.length / 2 + 0.5 });
      if (to.length >= SHORT) break;
      offset += to.length;
    }
    for (const g of got) {
      c.crossing.push(g);
      g.junction.crossing.push({ car: c, path: g.path });
    }
    return true;
  }

  private release(c: Vehicle, path: Path) {
    // with the junctions after it, if it held those too
    const from = c.crossing.findIndex((x) => x.path === path);
    for (const { junction, path: p } of c.crossing.splice(from)) junction.crossing = junction.crossing.filter((x) => x.car !== c || x.path !== p);
  }

  private move(c: Vehicle, a: number, dt: number, t: number) {
    const v = Math.max(0, c.speed + a * dt);
    const step = ((c.speed + v) / 2) * dt;
    c.braking = a < -0.6 || v < 0.3;
    c.speed = v;
    c.s += step;
    c.driven += step;
    const lane = c.route[0].lane;
    c.waiting = v < 0.2 && !(lane && this.color(lane, t) !== 'green') ? c.waiting + dt : 0;
    while (c.s >= c.route[0].length) c.s -= c.route.shift()!.length;
    for (const x of c.crossing) if (c.driven > x.until) x.junction.crossing = x.junction.crossing.filter((y) => y.car !== c || y.path !== x.path);
    c.crossing = c.crossing.filter((x) => c.driven <= x.until);
    this.plan(c);
    this.place(c);
  }

  /** Where the car stands: between its axles, which both keep to the path. */
  private place(c: Vehicle) {
    const [fx, fz] = this.along(c, c.length * 0.3);
    const [bx, bz] = this.along(c, -c.length * 0.3);
    c.x = (fx + bx) / 2;
    c.z = (fz + bz) / 2;
    c.heading = Math.atan2(fz - bz, fx - bx);
  }

  /** The point of the route `d` meters ahead of the car's middle (a little behind it, the way it came). */
  private along(c: Vehicle, d: number): [number, number] {
    let s = c.s + d;
    for (const p of c.route) {
      if (s <= p.length) {
        if (s >= 0 || !p.from) return p.at(s);
        return p.from.at(p.from.length + s);
      }
      s -= p.length;
    }
    return c.route[c.route.length - 1].at(s);
  }
}

