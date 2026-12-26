import { describe, expect, it } from 'vitest';
import { checkNetwork } from './check';
import { generateCity } from './city';
import { BLADE_WORDS, ROOF_WORDS } from './fill';
import type { P } from './geom';
import { parseSkeleton } from './skeleton';

// a small island: a coast road around it, an avenue across, a downtown and a residential district
const deg = (pts: P[]) => pts.map(([x, z]) => [x / 111320, -z / 110574]);
const ring = (pts: P[]) => deg([...pts, pts[0]]);
const skeleton = parseSkeleton({
  properties: { name: 'Test' },
  features: [
    {
      properties: { kind: 'sea', name: 'Sea' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          ring([[-900, -900], [900, -900], [900, 900], [-900, 900]]),
          ring([[-520, -420], [520, -420], [520, 420], [-520, 420]]),
        ],
      },
    },
    { properties: { kind: 'downtown', name: 'Downtown', grid: 0 }, geometry: { type: 'Polygon', coordinates: [ring([[-400, -300], [0, -300], [0, 0], [-400, 0]])] } },
    { properties: { kind: 'residential', name: 'Suburb', grid: 20 }, geometry: { type: 'Polygon', coordinates: [ring([[0, -300], [400, -300], [400, 300], [0, 300]])] } },
    {
      properties: { kind: 'coastal', name: 'Shore Road', lanes: 2, maxspeed: 60 },
      geometry: { type: 'LineString', coordinates: ring([[-450, -350], [450, -350], [450, 350], [-450, 350]]) },
    },
    {
      properties: { kind: 'avenue', name: 'Main Avenue', lanes: 4, maxspeed: 50 },
      geometry: { type: 'LineString', coordinates: deg([[-450, -150], [450, -150]]) },
    },
  ],
});

describe('generateCity', () => {
  const city = generateCity(skeleton, 3);

  it('is the same city for the same seed', () => {
    expect(JSON.stringify(generateCity(skeleton, 3))).toBe(JSON.stringify(city));
  });

  it('has a closed street network', () => {
    const r = checkNetwork(city);
    expect(r.deadEnds).toEqual([]);
    expect(r.unreachable).toEqual([]);
  });

  it('fills the districts and marks the main roads', () => {
    expect(city.blds.length).toBeGreaterThan(100);
    expect(city.signals.length).toBeGreaterThan(0);
    expect(city.roads.some((r) => r[5] === 1)).toBe(true);
  });

  it('puts word signs downtown, with generic words, above the sidewalk', () => {
    const signs = city.signs ?? [];
    expect(signs.length).toBeGreaterThan(0);
    for (const [x, , , y, , h, word, , kind] of signs) {
      // the test city's downtown is west of x = 0 (a building on its edge street may stand a little past it)
      expect(x < 40).toBe(true);
      expect((kind === 0 ? BLADE_WORDS : ROOF_WORDS).includes(word)).toBe(true);
      expect(y - h / 2 > 3).toBe(true);
    }
  });

  it('keeps buildings off the streets', () => {
    // no building corner within half a road width of any road's vertices
    // (collected and checked once: an expect for each of the pairs took seconds, close to the time limit)
    const onStreet: string[] = [];
    let pairs = 0;
    for (const [w, f] of city.roads)
      for (let i = 0; i + 1 < f.length; i += 2)
        for (const [, b] of city.blds)
          for (let k = 0; k + 1 < b.length; k += 2) {
            pairs++;
            if (!(Math.hypot(b[k] - f[i], b[k + 1] - f[i + 1]) > w / 2)) onStreet.push(`corner ${b[k]}, ${b[k + 1]} by the road at ${f[i]}, ${f[i + 1]}`);
          }
    expect(pairs).toBeGreaterThan(0);
    expect(onStreet).toEqual([]);
  });
});
