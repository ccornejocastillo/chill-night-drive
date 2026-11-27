import type { CityData } from '../types';

/** A road-graph node: an OSM vertex, keyed by its coordinates rounded to the meter. */
export type NodeId = string;
type Edge = [to: NodeId, length: number];
/** A directed segment "u>v": the state used by the route search (it knows where you came from). */
type StateId = string;

const key = (x: number, z: number): NodeId => `${Math.round(x)},${Math.round(z)}`;
const state = (u: NodeId, v: NodeId): StateId => `${u}>${v}`;
/** Signed angle from vector a to vector b, radians. */
const signedAngle = (ax: number, az: number, bx: number, bz: number) => Math.atan2(ax * bz - az * bx, ax * bx + az * bz);

/** Cosine of the sharpest allowed turn between two segments (~115°). */
const MIN_TURN_COS = -0.42;
/** Two turns to the same side on short segments that add up to more than this are a U-turn through a median. */
const MAX_ACCUMULATED_TURN = 2.0;

/**
 * Directed graph of the main roads (primary, secondary, tertiary, trunk and links), one-way where
 * OSM says so, with a turn-limited shortest-path search (docs/design.md §5.4).
 */
export class RoadGraph {
  readonly adj = new Map<NodeId, Edge[]>();
  readonly coords = new Map<NodeId, [number, number]>();
  /** Street-name index and road index of each directed edge "a|b". */
  private readonly edgeName = new Map<string, number>();
  private readonly edgeRoad = new Map<string, number>();
  /** Directed segments from which you can always keep driving without forbidden turns. */
  readonly drivable: Set<StateId>;
  /** Nodes reachable as the end of a drivable segment. */
  readonly mainNodes: Set<NodeId>;
  private readonly grid = new Map<string, NodeId[]>();

  constructor(city: CityData) {
    city.roads.forEach(([, f, nameIdx, , oneway, main], roadIdx) => {
      if (!main) return;
      for (let i = 0; i + 3 < f.length; i += 2) {
        const a = key(f[i], f[i + 1]);
        const b = key(f[i + 2], f[i + 3]);
        const d = Math.hypot(f[i + 2] - f[i], f[i + 3] - f[i + 1]);
        this.coords.set(a, [f[i], f[i + 1]]);
        this.coords.set(b, [f[i + 2], f[i + 3]]);
        this.edges(a).push([b, d]);
        if (!oneway) this.edges(b).push([a, d]);
        else this.edges(b); // make sure the node exists
        for (const k of [`${a}|${b}`, `${b}|${a}`]) {
          this.edgeName.set(k, nameIdx);
          this.edgeRoad.set(k, roadIdx);
        }
      }
    });
    this.drivable = this.largestTurnSafeComponent();
    this.mainNodes = new Set([...this.drivable].map((s) => s.split('>')[1]));
    for (const n of this.adj.keys()) {
      const [x, z] = this.xy(n);
      const k = `${Math.floor(x / 10)},${Math.floor(z / 10)}`;
      const list = this.grid.get(k);
      if (list) list.push(n);
      else this.grid.set(k, [n]);
    }
  }

  edges(n: NodeId): Edge[] {
    let list = this.adj.get(n);
    if (!list) {
      list = [];
      this.adj.set(n, list);
    }
    return list;
  }

  xy(n: NodeId): [number, number] {
    const c = this.coords.get(n);
    if (!c) throw new Error(`unknown node ${n}`);
    return c;
  }

  nameOf(a: NodeId, b: NodeId): number {
    return this.edgeName.get(`${a}|${b}`) ?? -1;
  }

  roadOf(a: NodeId, b: NodeId): number {
    return this.edgeRoad.get(`${a}|${b}`) ?? -1;
  }

  isDrivable(u: NodeId, v: NodeId): boolean {
    return this.drivable.has(state(u, v));
  }

  /** Nearest node within `r` meters, or null. */
  nodeNear(x: number, z: number, r: number): NodeId | null {
    let best: NodeId | null = null;
    let bd = r;
    const cx = Math.floor(x / 10);
    const cz = Math.floor(z / 10);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const n of this.grid.get(`${cx + i},${cz + j}`) ?? []) {
          const [nx, nz] = this.xy(n);
          const d = Math.hypot(nx - x, nz - z);
          if (d < bd) {
            bd = d;
            best = n;
          }
        }
    return best;
  }

  /** Whether turning u→v→w is gentle enough (no U-turns). */
  turnOK(u: NodeId, v: NodeId, w: NodeId): boolean {
    const [ux, uz] = this.xy(u);
    const [vx, vz] = this.xy(v);
    const [wx, wz] = this.xy(w);
    const il = Math.hypot(vx - ux, vz - uz) || 1;
    const ol = Math.hypot(wx - vx, wz - vz) || 1;
    return ((vx - ux) * (wx - vx) + (vz - uz) * (wz - vz)) / (il * ol) >= MIN_TURN_COS;
  }

  /** Largest strongly connected component of directed segments under the turn rule (Kosaraju). */
  private largestTurnSafeComponent(): Set<StateId> {
    const S: [NodeId, NodeId][] = [];
    const index = new Map<StateId, number>();
    for (const [u, adj] of this.adj)
      for (const [v] of adj) {
        index.set(state(u, v), S.length);
        S.push([u, v]);
      }
    const out = S.map(([u, v]) =>
      (this.adj.get(v) ?? []).filter(([w]) => w !== u && this.turnOK(u, v, w)).map(([w]) => index.get(state(v, w)) as number),
    );
    const inn: number[][] = S.map(() => []);
    out.forEach((list, i) => list.forEach((j) => inn[j].push(i)));

    const seen = new Uint8Array(S.length);
    const order: number[] = [];
    for (let s0 = 0; s0 < S.length; s0++) {
      if (seen[s0]) continue;
      const stack: [number, number][] = [[s0, 0]];
      seen[s0] = 1;
      while (stack.length) {
        const top = stack[stack.length - 1];
        const adj = out[top[0]];
        if (top[1] < adj.length) {
          const j = adj[top[1]++];
          if (!seen[j]) {
            seen[j] = 1;
            stack.push([j, 0]);
          }
        } else {
          order.push(top[0]);
          stack.pop();
        }
      }
    }
    const comp = new Int32Array(S.length).fill(-1);
    let c = 0;
    let bestC = 0;
    let bestN = 0;
    for (let k = order.length - 1; k >= 0; k--) {
      const s0 = order[k];
      if (comp[s0] >= 0) continue;
      let count = 0;
      const stack = [s0];
      comp[s0] = c;
      while (stack.length) {
        const u = stack.pop() as number;
        count++;
        for (const w of inn[u])
          if (comp[w] < 0) {
            comp[w] = c;
            stack.push(w);
          }
      }
      if (count > bestN) {
        bestN = count;
        bestC = c;
      }
      c++;
    }
    return new Set(S.filter((_, i) => comp[i] === bestC).map(([u, v]) => state(u, v)));
  }

  /**
   * Shortest distances from `src`, leaving roughly along `dir` (no turning back), forbidding sharp
   * turns and accumulated double turns. Returns the distance to each node and a path builder.
   */
  search(src: NodeId, dir: [number, number] | null): { dist: Map<NodeId, number>; pathTo: (n: NodeId) => NodeId[] } {
    const sd = new Map<StateId, number>();
    const prev = new Map<StateId, StateId>();
    const acc = new Map<StateId, number>();
    const best = new Map<NodeId, number>();
    const bestState = new Map<NodeId, StateId>();
    const heap = new MinHeap();
    const [sx, sz] = this.xy(src);
    best.set(src, 0);
    for (const [v, w] of this.adj.get(src) ?? []) {
      const [x, z] = this.xy(v);
      const l = Math.hypot(x - sx, z - sz) || 1;
      if (!this.isDrivable(src, v)) continue;
      if (dir && ((x - sx) * dir[0] + (z - sz) * dir[1]) / l <= -0.3) continue;
      const st = state(src, v);
      sd.set(st, w);
      acc.set(st, dir ? signedAngle(dir[0], dir[1], x - sx, z - sz) : 0);
      heap.push(w, src, v);
    }
    for (let e = heap.pop(); e; e = heap.pop()) {
      const [d, u, v] = e;
      const st = state(u, v);
      if (d > (sd.get(st) ?? Infinity)) continue;
      if (!best.has(v) || d < (best.get(v) as number)) {
        best.set(v, d);
        bestState.set(v, st);
      }
      const [ux, uz] = this.xy(u);
      const [vx, vz] = this.xy(v);
      const il = Math.hypot(vx - ux, vz - uz) || 1;
      for (const [w2, w] of this.adj.get(v) ?? []) {
        if (w2 === u || !this.isDrivable(v, w2)) continue;
        const [wx, wz] = this.xy(w2);
        const ol = Math.hypot(wx - vx, wz - vz) || 1;
        if (((vx - ux) * (wx - vx) + (vz - uz) * (wz - vz)) / (il * ol) < MIN_TURN_COS) continue;
        // turns on short segments add up: two quick turns to the same side are a U-turn through a median
        const th = signedAngle(vx - ux, vz - uz, wx - vx, wz - vz);
        const a = th + (il < 45 ? (acc.get(st) ?? 0) * (il < 20 ? 1 : 0.6) : 0);
        if (Math.abs(a) > MAX_ACCUMULATED_TURN) continue;
        const nst = state(v, w2);
        const nd = d + w;
        if (nd < (sd.get(nst) ?? Infinity)) {
          sd.set(nst, nd);
          prev.set(nst, st);
          acc.set(nst, a);
          heap.push(nd, v, w2);
        }
      }
    }
    const pathTo = (n: NodeId): NodeId[] => {
      let st = bestState.get(n);
      if (!st) return [src];
      const out = [n];
      while (st) {
        out.push(st.split('>')[0]);
        st = prev.get(st);
      }
      return out.reverse();
    };
    return { dist: best, pathTo };
  }
}

/** Binary min-heap of [distance, from, to]. */
class MinHeap {
  private readonly h: [number, NodeId, NodeId][] = [];

  push(d: number, u: NodeId, v: NodeId) {
    const h = this.h;
    h.push([d, u, v]);
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (h[p][0] <= h[i][0]) break;
      [h[p], h[i]] = [h[i], h[p]];
      i = p;
    }
  }

  pop(): [number, NodeId, NodeId] | undefined {
    const h = this.h;
    const top = h[0];
    const last = h.pop();
    if (h.length && last) {
      h[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < h.length && h[l][0] < h[m][0]) m = l;
        if (r < h.length && h[r][0] < h[m][0]) m = r;
        if (m === i) break;
        [h[m], h[i]] = [h[i], h[m]];
        i = m;
      }
    }
    return top;
  }
}
