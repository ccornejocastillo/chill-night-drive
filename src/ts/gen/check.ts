import type { CityData } from '../types';

// The closed-network check for a generated city (docs/design.md §7, Phase C step 3): no street ends
// in nothing, and every point of the network can be reached from every other, respecting one-way
// streets. It reads city.json as the game does: roads meet where they share a vertex (to the meter).

const key = (x: number, z: number) => `${Math.round(x)},${Math.round(z)}`;

export interface NetworkReport {
  nodes: number;
  /** Vertices where a street ends without meeting another one. */
  deadEnds: [number, number][];
  /** Vertices that cannot be reached from the first one, or from which it cannot be reached. */
  unreachable: [number, number][];
}

export function checkNetwork(city: Pick<CityData, 'roads'>): NetworkReport {
  const out = new Map<string, Set<string>>();
  const back = new Map<string, Set<string>>();
  const xy = new Map<string, [number, number]>();
  const link = (m: Map<string, Set<string>>, a: string, b: string) => (m.get(a) ?? m.set(a, new Set()).get(a)!).add(b);
  for (const [, f, , , oneway] of city.roads) {
    for (let i = 0; i + 1 < f.length; i += 2) {
      const a = key(f[i], f[i + 1]);
      xy.set(a, [f[i], f[i + 1]]);
      out.get(a) ?? out.set(a, new Set());
      back.get(a) ?? back.set(a, new Set());
      if (i + 3 >= f.length) continue;
      const b = key(f[i + 2], f[i + 3]);
      if (a === b) continue;
      link(out, a, b);
      link(back, b, a);
      if (!oneway) {
        link(out, b, a);
        link(back, a, b);
      }
    }
  }
  const deadEnds: [number, number][] = [];
  for (const [n, to] of out) {
    const neighbors = new Set([...to, ...back.get(n)!]);
    if (neighbors.size === 1) deadEnds.push(xy.get(n)!);
  }
  // strongly connected: everything reachable from one node, and that node reachable from everything
  const reach = (m: Map<string, Set<string>>, from: string) => {
    const seen = new Set([from]);
    const stack = [from];
    while (stack.length) {
      for (const v of m.get(stack.pop()!) ?? []) {
        if (seen.has(v)) continue;
        seen.add(v);
        stack.push(v);
      }
    }
    return seen;
  };
  const first = out.keys().next().value;
  const unreachable: [number, number][] = [];
  if (first !== undefined) {
    const fwd = reach(out, first);
    const bwd = reach(back, first);
    for (const n of out.keys()) if (!fwd.has(n) || !bwd.has(n)) unreachable.push(xy.get(n)!);
  }
  return { nodes: out.size, deadEnds, unreachable };
}
