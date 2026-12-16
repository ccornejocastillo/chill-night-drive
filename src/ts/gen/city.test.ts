import { describe, expect, it } from 'vitest';
import { RoadGraph } from '../route/graph';
import { generateCity } from './city';
import type { P } from './geom';
import { parseSkeleton } from './skeleton';

// a small island: a coast road around it, an avenue across, a downtown and a residential district
const deg = (pts: P[]) => pts.map(([x, z]) => [x / 111320, -z / 110574]);
const ring = (pts: P[]) => deg([...pts, pts[0]]);
const skeleton = parseSkeleton({
  properties: { name: 'Test' },
  features: [
    {
      properties: { kind: 'sea', name: 'Mar' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          ring([[-900, -900], [900, -900], [900, 900], [-900, 900]]),
          ring([[-520, -420], [520, -420], [520, 420], [-520, 420]]),
        ],
      },
    },
    { properties: { kind: 'downtown', name: 'Centro', grid: 0 }, geometry: { type: 'Polygon', coordinates: [ring([[-400, -300], [0, -300], [0, 0], [-400, 0]])] } },
    { properties: { kind: 'residential', name: 'Barrio', grid: 20 }, geometry: { type: 'Polygon', coordinates: [ring([[0, -300], [400, -300], [400, 300], [0, 300]])] } },
    {
      properties: { kind: 'coastal', name: 'Costanera', lanes: 2, maxspeed: 60 },
      geometry: { type: 'LineString', coordinates: ring([[-450, -350], [450, -350], [450, 350], [-450, 350]]) },
    },
    {
      properties: { kind: 'avenue', name: 'Alameda', lanes: 4, maxspeed: 50 },
      geometry: { type: 'LineString', coordinates: deg([[-450, -150], [450, -150]]) },
    },
  ],
});

describe('generateCity', () => {
  const city = generateCity(skeleton, 3);

  it('is the same city for the same seed', () => {
    expect(JSON.stringify(generateCity(skeleton, 3))).toBe(JSON.stringify(city));
  });

  it('has a closed street network: every street end meets another street', () => {
    // count how many road ends touch each vertex (rounded to the meter, as the road graph does)
    const touches = new Map<string, number>();
    const add = (x: number, z: number) => {
      const k = `${Math.round(x)},${Math.round(z)}`;
      touches.set(k, (touches.get(k) ?? 0) + 1);
    };
    for (const [, f] of city.roads) for (let i = 0; i + 1 < f.length; i += 2) add(f[i], f[i + 1]);
    for (const [, f] of city.roads) {
      for (const i of [0, f.length - 2]) {
        const closed = f[0] === f[f.length - 2] && f[1] === f[f.length - 1];
        if (!closed) expect(touches.get(`${Math.round(f[i])},${Math.round(f[i + 1])}`)!).toBeGreaterThan(1);
      }
    }
  });

  it('fills the districts and lets the autopilot drive the main roads', () => {
    expect(city.blds.length).toBeGreaterThan(100);
    expect(city.signals.length).toBeGreaterThan(0);
    expect(city.route.length).toBeGreaterThan(400);
    expect(city.routeRoad.length).toBe(city.route.length / 2);
    expect(new RoadGraph(city).mainNodes.size).toBeGreaterThan(10);
  });

  it('keeps buildings off the streets', () => {
    // no building corner within half a road width of any road's vertices
    for (const [w, f] of city.roads)
      for (let i = 0; i + 1 < f.length; i += 2)
        for (const [, b] of city.blds)
          for (let k = 0; k + 1 < b.length; k += 2) expect(Math.hypot(b[k] - f[i], b[k + 1] - f[i + 1]) > w / 2).toBe(true);
  });
});
