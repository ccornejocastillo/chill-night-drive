import type { CityData } from '../types';
import { type NodeId, RoadGraph } from './graph';
import { Route } from './route';

/** Weight of each tree kind when scoring how leafy a route is (jacaranda, palm, plane, conifer, generic). */
const TREE_WEIGHT = [3, 1.6, 1.2, 1, 1];
/** A destination must let you keep driving at least this far, or the next route gets stuck in a corner. */
const ESCAPE_DISTANCE = 900;

/**
 * Endless random routes over the main roads (docs/design.md §5.4): from the next good intersection
 * ahead, build ~14 candidate routes to far destinations and pick one of the 3 leafiest.
 */
export class Planner {
  private readonly graph: RoadGraph;
  private readonly treeGrid = new Map<string, number[]>();
  private readonly escapeCache = new Map<string, boolean>();

  constructor(private readonly city: CityData) {
    this.graph = new RoadGraph(city);
    const t = city.trees;
    for (let i = 0; i < t.length / 2; i++) {
      const k = `${Math.floor(t[i * 2] / 20)},${Math.floor(t[i * 2 + 1] / 20)}`;
      const list = this.treeGrid.get(k);
      if (list) list.push(i);
      else this.treeGrid.set(k, [i]);
    }
  }

  /** Sum of tree weights within `r` meters of (x, z), skipping trees already in `hit` if given. */
  private treesAround(x: number, z: number, r: number, hit?: Set<number>): number {
    const t = this.city.trees;
    const cells = Math.ceil(r / 20);
    const cx = Math.floor(x / 20);
    const cz = Math.floor(z / 20);
    let score = 0;
    for (let a = -cells; a <= cells; a++)
      for (let b = -cells; b <= cells; b++)
        for (const i of this.treeGrid.get(`${cx + a},${cz + b}`) ?? []) {
          if (hit?.has(i) || Math.hypot(t[i * 2] - x, t[i * 2 + 1] - z) >= r) continue;
          hit?.add(i);
          score += TREE_WEIGHT[this.city.treeKind[i] ?? 4];
        }
    return score;
  }

  /** Weighted trees within 18 m of the path, per meter (paths under 200 m count as 200 m). */
  private treeScore(path: NodeId[]): number {
    const g = this.graph;
    const hit = new Set<number>();
    let len = 0;
    let score = 0;
    for (let i = 0; i + 1 < path.length; i++) {
      const [ax, az] = g.xy(path[i]);
      const [bx, bz] = g.xy(path[i + 1]);
      const l = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.ceil(l / 5));
      len += l;
      for (let k = 0; k <= n; k++) score += this.treesAround(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n, 18, hit);
    }
    return score / Math.max(200, len);
  }

  /** Whether you can keep driving far from the end of `path`, arriving in its direction. */
  private escapes(path: NodeId[]): boolean {
    const g = this.graph;
    const b = path[path.length - 1];
    const [bx, bz] = g.xy(b);
    // arrival direction measured ~15 m back, like the next search will see it (routes are smoothed)
    let j = path.length - 2;
    while (j > 0) {
      const [x, z] = g.xy(path[j]);
      if (Math.hypot(x - bx, z - bz) >= 15) break;
      j--;
    }
    const a = path[Math.max(0, j)];
    const k = `${a}>${b}`;
    const cached = this.escapeCache.get(k);
    if (cached !== undefined) return cached;
    const [ax, az] = g.xy(a);
    const l = Math.hypot(bx - ax, bz - az) || 1;
    const { dist } = g.search(b, [(bx - ax) / l, (bz - az) / l]);
    const ok = Math.max(0, ...dist.values()) >= ESCAPE_DISTANCE;
    this.escapeCache.set(k, ok);
    return ok;
  }

  /**
   * A new route that starts at distance `fromS` on `current` and continues to a random far
   * destination. Distance 0 on the new route is the car's current position, so it can be swapped in
   * without a jump. Returns null if no good route was found.
   */
  next(current: Route, fromS: number): Route | null {
    const g = this.graph;
    let src: NodeId | null = null;
    let srcS = 0;
    let found: ReturnType<RoadGraph['search']> | null = null;
    let dir: [number, number] = [1, 0];
    let bestMax = -1;

    // intersections ahead: use the first one from which you can drive far without turning back
    let tried = 0;
    let lastNode: NodeId | null = null;
    for (let d = 15; fromS + d <= current.length && tried < 150; d += 3) {
      const q = current.at(fromS + d);
      const n = g.nodeNear(q.x, q.y, 7);
      if (!n || n === lastNode) continue;
      lastNode = n;
      tried++;
      const h = current.heading(Math.max(0, fromS + d - 4));
      const nd: [number, number] = [Math.cos(h), Math.sin(h)];
      const res = g.search(n, nd);
      const max = Math.max(0, ...res.dist.values());
      if (res.dist.size > 1 && max > bestMax) {
        bestMax = max;
        src = n;
        srcS = fromS + d;
        found = res;
        dir = nd;
      }
      if (max >= 700) break;
    }
    if (!src || !found) return null;
    const { dist, pathTo } = found;

    // far destinations, preferably at intersections (not dead ends)
    const max = Math.max(0, ...dist.values());
    const entries = [...dist.entries()];
    let cands = entries.filter(([n, d]) => g.mainNodes.has(n) && d >= Math.min(1500, max * 0.6) && g.edges(n).length >= 2);
    if (!cands.length) cands = entries.filter(([n, d]) => g.mainNodes.has(n) && d >= max * 0.5);
    if (!cands.length) cands = entries.filter(([, d]) => d >= max * 0.5);

    // several candidates; one of the leafiest wins (random among the top 3, so it doesn't repeat)
    const opts: [number, NodeId[]][] = [];
    for (let tries = 0; tries < 40 && cands.length && opts.length < 14; tries++) {
      const [dst] = cands[(Math.random() * cands.length) | 0];
      const p = pathTo(dst);
      if (p.length <= 2 || !g.isDrivable(p[p.length - 2], p[p.length - 1])) continue;
      const [x0, z0] = g.xy(p[0]);
      const [x1, z1] = g.xy(p[Math.min(3, p.length - 1)]);
      const len = Math.hypot(x1 - x0, z1 - z0) || 1;
      if (((x1 - x0) * dir[0] + (z1 - z0) * dir[1]) / len > 0.1) opts.push([this.treeScore(p), p]);
    }
    if (!opts.length) return null;
    opts.sort((a, b) => b[0] - a[0]);
    const good: [number, NodeId[]][] = [];
    for (const o of opts) {
      if (this.escapes(o[1])) good.push(o);
      if (good.length >= 3) break;
    }
    const pool = good.length ? good : opts;
    const path = pool[(Math.random() * pool.length) | 0][1];

    // stitch: the stretch of the current route up to the intersection, then the new path
    let pts: [number, number][] = [];
    const nameIdx: number[] = [];
    const roadIdx: number[] = [];
    for (let d = 0; fromS + d < srcS; d += 2) {
      const q = current.at(fromS + d);
      pts.push([q.x, q.y]);
      nameIdx.push(-1);
      roadIdx.push(current.roadAt(fromS + d));
    }
    for (let i = 0; i + 1 < path.length; i++) {
      const [ax, az] = g.xy(path[i]);
      const [bx, bz] = g.xy(path[i + 1]);
      const n = Math.max(1, (Math.hypot(bx - ax, bz - az) / 2) | 0);
      for (let k = 0; k < n; k++) {
        pts.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
        nameIdx.push(g.nameOf(path[i], path[i + 1]));
        roadIdx.push(g.roadOf(path[i], path[i + 1]));
      }
    }
    pts.push(g.xy(path[path.length - 1]));
    nameIdx.push(nameIdx[nameIdx.length - 1]);
    roadIdx.push(roadIdx[roadIdx.length - 1]);
    // the stitched stretch keeps the name of the street it is on (the first known name)
    const firstName = nameIdx.find((x) => x >= 0) ?? -1;
    for (let i = 0; i < nameIdx.length && nameIdx[i] < 0; i++) nameIdx[i] = firstName;

    // three passes of a moving average (±6 samples) smooth the corners; the first samples stay put
    for (let pass = 0; pass < 3; pass++) {
      const src2 = pts;
      pts = src2.map((p, i) => {
        if (i < 3 || i === src2.length - 1) return p;
        let sx = 0;
        let sz = 0;
        let c = 0;
        for (let j = Math.max(0, i - 6); j <= Math.min(src2.length - 1, i + 6); j++) {
          sx += src2[j][0];
          sz += src2[j][1];
          c++;
        }
        return [sx / c, sz / c];
      });
    }

    // street-name changes, ignoring names that last less than 15 samples (~30 m)
    const names: [number, string][] = [];
    let runStart = 0;
    for (let i = 1; i <= nameIdx.length; i++) {
      if (i < nameIdx.length && nameIdx[i] === nameIdx[runStart]) continue;
      const name = this.city.streetNames[nameIdx[runStart]] ?? '';
      if ((i - runStart >= 15 || !names.length) && (!names.length || names[names.length - 1][1] !== name)) names.push([runStart, name]);
      runStart = i;
    }
    return new Route(pts.flat(), names, roadIdx);
  }

  /**
   * The first route: start on a main-road stretch with plenty of trees around (random among the 5
   * best, at least 150 m apart), follow it straight for ~120 m and continue with `next`.
   */
  first(): Route | null {
    const g = this.graph;
    const starts: [number, NodeId, NodeId][] = [];
    for (const st of g.drivable) {
      const [u, v] = st.split('>');
      const [ux, uz] = g.xy(u);
      const [vx, vz] = g.xy(v);
      if (Math.hypot(vx - ux, vz - uz) < 4) continue;
      starts.push([this.treesAround(ux, uz, 80), u, v]);
    }
    starts.sort((a, b) => b[0] - a[0]);
    const top: [number, NodeId, NodeId][] = [];
    for (const s0 of starts) {
      const [x, z] = g.xy(s0[1]);
      if (top.every((t) => Math.hypot(g.xy(t[1])[0] - x, g.xy(t[1])[1] - z) > 150)) top.push(s0);
      if (top.length >= 5) break;
    }
    top.sort(() => Math.random() - 0.5);

    for (const [, u0, v0] of top) {
      const r = this.seeded(u0, v0);
      if (r) return r;
    }
    // fallback: continue from the precomputed route
    return this.next(new Route(this.city.route, this.city.names, this.city.routeRoad), 0);
  }

  /**
   * A route that starts on the segment u0 → v0: keep going straight along the same street for
   * ~120 m, then continue with `next`. Null if the street is too short or no route was found.
   */
  private seeded(u0: NodeId, v0: NodeId): Route | null {
    const g = this.graph;
    // seed: keep going straight along the same street for ~120 m
    let u = u0;
    let v = v0;
    let len = 0;
    const seq = [u, v];
    for (;;) {
      const [ax, az] = g.xy(u);
      const [bx, bz] = g.xy(v);
      len += Math.hypot(bx - ax, bz - az);
      if (len >= 120) break;
      let nextNode: NodeId | null = null;
      let bestCos = -2;
      for (const [w] of g.edges(v)) {
        if (w === u || !g.isDrivable(v, w)) continue;
        const [wx, wz] = g.xy(w);
        const c = ((bx - ax) * (wx - bx) + (bz - az) * (wz - bz)) / ((Math.hypot(bx - ax, bz - az) || 1) * (Math.hypot(wx - bx, wz - bz) || 1));
        if (c > bestCos) {
          bestCos = c;
          nextNode = w;
        }
      }
      if (!nextNode || bestCos < 0.7) break;
      seq.push(nextNode);
      u = v;
      v = nextNode;
    }
    if (len < 40) return null;
    const flat: number[] = [];
    const roadIdx: number[] = [];
    for (let i = 0; i + 1 < seq.length; i++) {
      const [ax, az] = g.xy(seq[i]);
      const [bx, bz] = g.xy(seq[i + 1]);
      const n = Math.max(1, (Math.hypot(bx - ax, bz - az) / 2) | 0);
      for (let k = 0; k < n; k++) {
        flat.push(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n);
        roadIdx.push(g.roadOf(seq[i], seq[i + 1]));
      }
    }
    flat.push(...g.xy(seq[seq.length - 1]));
    roadIdx.push(roadIdx[roadIdx.length - 1]);
    const seed = new Route(flat, [[0, this.city.streetNames[g.nameOf(seq[0], seq[1])] ?? '']], roadIdx);
    return this.next(seed, 0);
  }

  /**
   * A route from where the car is (switching from Drive to Relaxed): the nearest drivable segment
   * within 80 m that goes roughly the way the car faces, then on as `seeded`. Falls back to `first`.
   */
  from(x: number, z: number, heading: number): Route | null {
    const g = this.graph;
    const hx = Math.cos(heading);
    const hz = Math.sin(heading);
    const near: [number, NodeId, NodeId][] = [];
    for (const st of g.drivable) {
      const [u, v] = st.split('>');
      const [ux, uz] = g.xy(u);
      const [vx, vz] = g.xy(v);
      const dx = vx - ux;
      const dz = vz - uz;
      const len = Math.hypot(dx, dz);
      if (len < 1) continue;
      const along = (dx * hx + dz * hz) / len;
      if (along < 0.5) continue;
      const t = Math.max(0, Math.min(1, ((x - ux) * dx + (z - uz) * dz) / (len * len)));
      const d = Math.hypot(ux + dx * t - x, uz + dz * t - z);
      // close and aligned: a street right under the car beats a better-aligned one across the block
      if (d < 80) near.push([d + (1 - along) * 30, u, v]);
    }
    near.sort((a, b) => a[0] - b[0]);
    for (const [, u, v] of near.slice(0, 6)) {
      const r = this.seeded(u, v);
      if (r) return r;
    }
    return this.first();
  }
}
