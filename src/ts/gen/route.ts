import type { Road } from '../types';

// The initial route of a generated city (city.json `route`, `names`, `routeRoad`): the longest
// shortest path over the main roads, as the OSM pipeline picks it (docs/design.md §4.3).

type Key = string;
const key = (x: number, z: number): Key => `${Math.round(x)},${Math.round(z)}`;

export interface InitialRoute {
  route: number[];
  names: [number, string][];
  routeRoad: number[];
}

/** Dijkstra with a simple binary heap. */
function shortest(adj: Map<Key, [Key, number][]>, from: Key) {
  const d = new Map<Key, number>([[from, 0]]);
  const prev = new Map<Key, Key>();
  const heap: [number, Key][] = [[0, from]];
  const push = (item: [number, Key]) => {
    heap.push(item);
    for (let i = heap.length - 1; i > 0; ) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = (): [number, Key] => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ; ) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  while (heap.length) {
    const [du, u] = pop();
    if (du > d.get(u)!) continue;
    for (const [v, w] of adj.get(u) ?? []) {
      const nd = du + w;
      if (nd < (d.get(v) ?? Infinity)) {
        d.set(v, nd);
        prev.set(v, u);
        push([nd, v]);
      }
    }
  }
  return { d, prev };
}

export function initialRoute(roads: Road[], streetNames: string[]): InitialRoute {
  const adj = new Map<Key, [Key, number][]>();
  const xy = new Map<Key, [number, number]>();
  const edgeRoad = new Map<string, number>();
  roads.forEach(([, f, , , oneway, main], ri) => {
    if (!main) return;
    for (let i = 0; i + 3 < f.length; i += 2) {
      const a = key(f[i], f[i + 1]);
      const b = key(f[i + 2], f[i + 3]);
      if (a === b) continue;
      xy.set(a, [f[i], f[i + 1]]);
      xy.set(b, [f[i + 2], f[i + 3]]);
      const w = Math.hypot(f[i + 2] - f[i], f[i + 3] - f[i + 1]);
      (adj.get(a) ?? adj.set(a, []).get(a)!).push([b, w]);
      if (!oneway) (adj.get(b) ?? adj.set(b, []).get(b)!).push([a, w]);
      edgeRoad.set(`${a}|${b}`, ri);
      edgeRoad.set(`${b}|${a}`, ri);
    }
  });
  const nodes = [...adj.keys()];
  if (!nodes.length) return { route: [], names: [], routeRoad: [] };
  // double sweep from a few starts: farthest node, then the farthest from it
  let best: { len: number; a: Key; b: Key; prev: Map<Key, Key> } | null = null;
  for (let s = 0; s < nodes.length; s += Math.max(1, Math.floor(nodes.length / 12))) {
    const first = shortest(adj, nodes[s]);
    let a = nodes[s];
    for (const [k, v] of first.d) if (v > first.d.get(a)!) a = k;
    const second = shortest(adj, a);
    let b = a;
    for (const [k, v] of second.d) if (v > second.d.get(b)!) b = k;
    if (!best || second.d.get(b)! > best.len) best = { len: second.d.get(b)!, a, b, prev: second.prev };
  }
  const path: Key[] = [best!.b];
  while (path[path.length - 1] !== best!.a) path.push(best!.prev.get(path[path.length - 1])!);
  path.reverse();
  // samples every ~2 m, with the road and the name of each
  let pts: [number, number][] = [];
  const roadOf: number[] = [];
  for (let i = 1; i < path.length; i++) {
    const [ax, az] = xy.get(path[i - 1])!;
    const [bx, bz] = xy.get(path[i])!;
    const ri = edgeRoad.get(`${path[i - 1]}|${path[i]}`) ?? -1;
    const n = Math.max(1, Math.floor(Math.hypot(bx - ax, bz - az) / 2));
    for (let k = 0; k < n; k++) {
      pts.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
      roadOf.push(ri);
    }
  }
  pts.push(xy.get(path[path.length - 1])!);
  roadOf.push(roadOf[roadOf.length - 1]);
  // three passes of a 13-sample moving average, ends fixed
  for (let pass = 0; pass < 3; pass++) {
    pts = pts.map((p, i) => {
      if (i === 0 || i === pts.length - 1) return p;
      const lo = Math.max(0, i - 6);
      const hi = Math.min(pts.length, i + 7);
      let x = 0;
      let z = 0;
      for (let k = lo; k < hi; k++) {
        x += pts[k][0];
        z += pts[k][1];
      }
      return [x / (hi - lo), z / (hi - lo)];
    });
  }
  const names: [number, string][] = [];
  roadOf.forEach((ri, i) => {
    const name = ri >= 0 ? streetNames[roads[ri][2]] : '';
    if (!names.length || names[names.length - 1][1] !== name) names.push([i, name]);
  });
  return {
    route: pts.flatMap(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10]),
    names,
    routeRoad: roadOf,
  };
}
