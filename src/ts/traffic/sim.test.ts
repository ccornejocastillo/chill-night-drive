import { expect, test } from 'vitest';
import lowlight from '../../../data/lowlight/city.json';
import { SIGNALS, TRAFFIC } from '../config';
import { RoadFinder } from '../drive/roads';
import { seeded } from '../props/random';
import { type Placed, SignalTiming } from '../props/timing';
import type { CityData, Road } from '../types';
import { gateState } from '../props/railTraffic';
import { alongLine, levels, stations, warnings } from '../props/railwaySite';
import { type Gate, type Player, TrafficSim, type Vehicle } from './sim';

const city = lowlight as unknown as CityData;
const lights: Placed[] = city.signals.map(([x, z, a]) => [x, z, a]);

function lowlightTraffic(seed: number) {
  const timing = new SignalTiming(lights, seeded(4321));
  return new TrafficSim(city.roads, lights, (i, t) => timing.phase(i, t), seeded(seed));
}

/** Whether two cars' bodies (a touch smaller than drawn) overlap. */
function overlap(a: Vehicle, b: Vehicle) {
  if (Math.hypot(a.x - b.x, a.z - b.z) > 6) return false;
  const corners = (c: Vehicle) =>
    [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([i, k]) => {
      const [u, v] = [(i * (c.length - 0.3)) / 2, (k * (c.width - 0.2)) / 2];
      return [c.x + Math.cos(c.heading) * u - Math.sin(c.heading) * v, c.z + Math.sin(c.heading) * u + Math.cos(c.heading) * v];
    });
  const [p, q] = [corners(a), corners(b)];
  return [a.heading, a.heading + Math.PI / 2, b.heading, b.heading + Math.PI / 2].every((h) => {
    const on = (r: number[][]) => r.map(([x, z]) => x * Math.cos(h) + z * Math.sin(h));
    return Math.max(...on(p)) > Math.min(...on(q)) && Math.max(...on(q)) > Math.min(...on(p));
  });
}

const finder = new RoadFinder(city.roads);

/** The player standing near (x, z), off the streets, so nobody has to stop for it. */
function aside(x: number, z: number): Player {
  for (let r = 0; ; r += 3)
    for (let a = 0; a < 6; a++) {
      const p = { x: x + r * Math.cos(a), z: z + r * Math.sin(a), heading: 0, speed: 0 };
      if (!finder.onRoad(p.x, p.z, 4)) return p;
    }
}

const RED = SIGNALS.green + SIGNALS.amber;

test.each([
  ['Downtown', 560, -700, 0.6],
  ['the Neon District', 1300, -400, 0.6],
  ['Bridge Circle', 690, -1455, 0.6],
  ['the Station District', 1500, 330, 0.6],
])('ten minutes in %s: no car touches another, none runs a red, and the traffic flows', (_name, x, z, flow) => {
  const player = aside(x, z);
  const timing = new SignalTiming(lights, seeded(4321));
  const sim = lowlightTraffic(1);
  const touched: string[] = [];
  const ran: string[] = [];
  let [moving, count, longest] = [0, 0, 0];
  const before = new Map<Vehicle, unknown>();
  for (let k = 0; k < 600 * 20; k++) {
    const t = k * 0.05;
    sim.update(0.05, t, player);
    sim.cars.forEach((c, i) => {
      count++;
      if (c.speed > 1) moving++;
      longest = Math.max(longest, c.waiting);
      for (const o of sim.cars.slice(i + 1)) if (overlap(c, o)) touched.push(`${t.toFixed(0)} s: ${Math.round(c.x)}, ${Math.round(c.z)}`);
      // entering a junction: its light is green or amber, or was a moment ago (the line is a few meters back)
      const path = c.route[0];
      const lane = path.from?.lane;
      if (path.junction && lane?.light && before.get(c) !== path) {
        const red = (at: number) => (timing.phase(lane.light!.index, at) + lane.light!.shift) % (RED + SIGNALS.red) > RED;
        if (red(t) && red(t - 3.5)) ran.push(`${t.toFixed(0)} s: ${Math.round(c.x)}, ${Math.round(c.z)}`);
      }
      before.set(c, path);
    });
  }
  expect(touched.slice(0, 5)).toEqual([]);
  expect(ran).toEqual([]);
  expect(moving / count).toBeGreaterThan(flow);
  expect(longest).toBeLessThan(TRAFFIC.stuck.after);
}, 60000);

/** A straight street 600 m long, both ways, closed into a loop far away. */
const STREET: Road[] = [[7.4, [0, 0, 600, 0, 600, 400, 0, 400, 0, 0], 0, 2, 0, 0, 50, 0]];

test('cars keep to the right-hand lane', () => {
  const sim = new TrafficSim(STREET, [], () => 0, seeded(3));
  const player = { x: 300, z: 60, heading: 0, speed: 0 };
  for (let k = 0; k < 400; k++) sim.update(0.05, k * 0.05, player);
  const straight = sim.cars.filter((c) => Math.abs(c.z) < 5 && c.x > 30 && c.x < 570);
  expect(straight.length).toBeGreaterThan(0);
  // right of travel is +z for a car heading +x
  for (const c of straight) expect(Math.sign(c.z)).toBe(Math.sign(Math.cos(c.heading)));
});

test('a car stops behind the player standing in its lane, and leaves alone one in the other lane', () => {
  for (const [z, stops] of [[1.7, true], [-1.7, false]] as const) {
    const sim = new TrafficSim(STREET, [], () => 0, seeded(3));
    const player = { x: 300, z, heading: 0, speed: 0 };
    sim.update(0.05, 0, player);
    sim.cars.length = 0;
    const lane = sim.network.lanes.find((l) => l.middle[1][0] > l.middle[0][0])!;
    const car = sim.spawn(lane, 200 / lane.length);
    for (let k = 1; k < 500; k++) sim.update(0.05, k * 0.05, player);
    if (stops) {
      expect(car.speed).toBeLessThan(0.1);
      // bumper to bumper: 4.4 m of player, 2 m or so of air
      const gap = 300 - car.x - 2.2 - car.length / 2;
      expect(gap).toBeGreaterThan(1);
      expect(gap).toBeLessThan(5);
    } else expect(car.x > 330 || Math.abs(car.z) > 20).toBe(true);
  }
});

test('new cars appear about 300 m away, and never too many', () => {
  const sim = lowlightTraffic(5);
  const player = { ...aside(1300, -400), speed: 0 };
  const known = new Set<Vehicle>();
  for (let k = 0; k < 4000; k++) {
    sim.update(0.05, k * 0.05, player);
    for (const c of sim.cars) {
      if (k > 0 && !known.has(c)) expect(Math.hypot(c.x - player.x, c.z - player.z)).toBeGreaterThan(TRAFFIC.spawn[0] - 15);
      known.add(c);
    }
    expect(sim.cars.length).toBeLessThanOrEqual(TRAFFIC.max);
  }
  expect(known.size).toBeGreaterThan(sim.cars.length);
});

test("the player's car cannot go through another one", () => {
  const sim = new TrafficSim(STREET, [], () => 0, seeded(3));
  const car = sim.spawn(sim.network.lanes[0], 0.2);
  expect(sim.touches(car.x, car.z, 0.9)).toBe(true);
  expect(sim.touches(car.x + 5, car.z + 5, 0.9)).toBe(false);
});

/** Lowlight's level crossings, as the game makes them. */
function lowlightGates(): (Gate & { angle: number })[] {
  const line = stations(city.rails![0], 5);
  return levels({ ...city, tracks: [] }).map((at) => {
    const s = alongLine(line, at.x, at.z);
    const [a, b] = warnings(at);
    return { x: at.x, z: at.z, road: at.street!, back: [a.back, b.back], shut: (t) => gateState(s, t).shut, angle: Math.atan2(at.uz, at.ux) };
  });
}

test.each([
  ['West Cove', -2400, 330],
  ['South Cove', 300, 1740],
])('twenty minutes in %s: nobody is on the rails when a train comes, no car touches another, and the traffic flows', (_name, x, z) => {
  const line = stations(city.rails![0], 5);
  const gates = lowlightGates().map((g) => ({ ...g, s: alongLine(line, g.x, g.z) }));
  const timing = new SignalTiming(lights, seeded(4321));
  const sim = new TrafficSim(city.roads, lights, (i, t) => timing.phase(i, t), seeded(2), gates);
  const player = aside(x, z);
  const [caught, touched]: string[][] = [[], []];
  let [moving, count, waited, over, longest] = [0, 0, 0, 0, 0];
  for (let k = 0; k < 1200 * 20; k++) {
    const t = k * 0.05;
    sim.update(0.05, t, player);
    for (const g of gates) {
      const { down } = gateState(g.s, t);
      for (const c of sim.cars) {
        const [dx, dz] = [c.x - g.x, c.z - g.z];
        if (Math.hypot(dx, dz) > 12) continue;
        // how near its body comes to the middle of the line
        const [sin, cos] = [Math.sin(g.angle), Math.cos(g.angle)];
        const off = Math.abs(dz * cos - dx * sin) - (c.length / 2) * Math.abs(Math.sin(c.heading - g.angle));
        if (off < 1.6 && down === 1) caught.push(`${t.toFixed(0)} s: ${Math.round(c.x)}, ${Math.round(c.z)}`);
        if (off < 1.6 && c.speed > 1) over++;
        if (down === 1 && c.speed < 0.1) waited++;
      }
    }
    if (k % 4) continue;
    sim.cars.forEach((c, i) => {
      count++;
      if (c.speed > 1) moving++;
      longest = Math.max(longest, c.waiting);
      for (const o of sim.cars.slice(i + 1)) if (overlap(c, o)) touched.push(`${t.toFixed(0)} s: ${Math.round(c.x)}, ${Math.round(c.z)}`);
    });
  }
  expect([...new Set(caught)].slice(0, 5)).toEqual([]);
  expect([...new Set(touched)].slice(0, 5)).toEqual([]);
  expect(over).toBeGreaterThan(0);
  expect(waited).toBeGreaterThan(0);
  expect(moving / count).toBeGreaterThan(0.6);
  expect(longest).toBeLessThan(TRAFFIC.stuck.after);
}, 120000);

test.each([
  [5, 4],
  [12, 3],
])('with the player stopped just past level crossing %i, nobody waits behind on the rails', (index, seed) => {
  const gates = lowlightGates();
  const g = gates[index];
  const s = alongLine(stations(city.rails![0], 5), g.x, g.z);
  const timing = new SignalTiming(lights, seeded(4321));
  const sim = new TrafficSim(city.roads, lights, (i, t) => timing.phase(i, t), seeded(seed), gates);
  // in a lane over it, its middle 3 m past the other barrier
  const lane = sim.network.lanes.find((l) => l.road === g.road && l.middle.some(([x, z]) => Math.hypot(x - g.x, z - g.z) < 0.5))!;
  const path = sim.network.path(lane, 0);
  const at = path.s.map((d, i) => ({ d, i, off: Math.hypot(path.x[i] - g.x, path.z[i] - g.z) }));
  const over = at.reduce((a, b) => (b.off < a.off ? b : a));
  const { i } = at.find(({ d }) => d >= over.d + Math.max(...g.back) + 4)!;
  const player = { x: path.x[i], z: path.z[i], heading: path.heading(path.s[i]), speed: 0 };
  const caught: string[] = [];
  let behind = 0;
  for (let k = 0; k < 600 * 20; k++) {
    const t = k * 0.05;
    sim.update(0.05, t, player);
    const { down } = gateState(s, t);
    for (const c of sim.cars) {
      const [dx, dz] = [c.x - g.x, c.z - g.z];
      if (Math.hypot(dx, dz) > 25) continue;
      if (c.speed < 0.1) behind++;
      const off = Math.abs(dz * Math.cos(g.angle) - dx * Math.sin(g.angle)) - (c.length / 2) * Math.abs(Math.sin(c.heading - g.angle));
      if (down === 1 && off < 1.6) caught.push(`${t.toFixed(0)} s: ${Math.round(c.x)}, ${Math.round(c.z)}`);
    }
  }
  expect([...new Set(caught)].slice(0, 5)).toEqual([]);
  expect(behind).toBeGreaterThan(0);
}, 60000);
