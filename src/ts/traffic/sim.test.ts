import { expect, test } from 'vitest';
import lowlight from '../../../data/lowlight/city.json';
import { SIGNALS, TRAFFIC } from '../config';
import { RoadFinder } from '../drive/roads';
import { seeded } from '../props/random';
import { type Placed, SignalTiming } from '../props/timing';
import type { CityData, Road } from '../types';
import { type Player, TrafficSim, type Vehicle } from './sim';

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
