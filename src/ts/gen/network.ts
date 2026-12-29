import { closestOnSegment, dist, Grid, lerp, segmentCross, type P } from './geom';

// The street network of a generated city: a planar graph where every crossing is a shared node, so
// the game's road graph (keyed by vertex) sees every junction.

/** What a stretch of street is. Edges with the same `Way` and a node of degree 2 between them merge into one road. */
export interface Way {
  name: string;
  lanes: number;
  width: number;
  oneway: boolean;
  maxspeed: number;
  /** A main road (`main` in city.json): drawn brighter on the maps. */
  main: boolean;
  /**
   * Higher ranks win where two streets overlap: a local street running along an avenue is dropped.
   * Only rank 0 (local streets) can be dropped or pruned.
   */
  rank: number;
  /** Where to generate sidewalks: everywhere, only inside built districts, or nowhere. */
  sidewalks: 'all' | 'district' | 'none';
  /** Steepest grade allowed (rise over run, docs/design.md §4.6); local streets when absent. */
  grade?: number;
  /** Over the sea: the arch's height at its middle, and towers per stretch (a cable-stayed bridge). */
  clearance?: number;
  towers?: number;
  /** A raised median between the two directions, meters (included in `width`). */
  median?: number;
  /** A roundabout: no signals or crossings where streets meet it. */
  roundabout?: boolean;
}

interface Edge {
  a: number;
  b: number;
  way: number;
  alive: boolean;
}

/** Nodes closer than this become one. */
const SNAP = 2;
/** Edges shorter than this collapse into a single node (two crossings almost on top of each other). */
const MIN_EDGE = 6;

export class Network {
  readonly nodes: P[] = [];
  readonly ways: Way[] = [];
  private edges: Edge[] = [];
  private nodeGrid = new Grid<number>(SNAP * 4);

  /** Adds a polyline as a run of edges, snapping its vertices onto nodes already there. */
  addLine(pts: P[], way: Way): void {
    let w = this.ways.indexOf(way);
    if (w < 0) w = this.ways.push(way) - 1;
    let prev = -1;
    for (const p of pts) {
      const n = this.node(p);
      if (prev >= 0 && prev !== n) this.edges.push({ a: prev, b: n, way: w, alive: true });
      prev = n;
    }
  }

  private node(p: P): number {
    for (const n of this.nodeGrid.near(p[0], p[1], SNAP)) if (dist(this.nodes[n], p) < SNAP) return n;
    const n = this.nodes.push([p[0], p[1]]) - 1;
    this.nodeGrid.add(p[0], p[1], n);
    return n;
  }

  /** Living edges. */
  get liveEdges(): Edge[] {
    return this.edges.filter((e) => e.alive);
  }

  /**
   * Makes the graph planar: every crossing becomes a node shared by both streets, and a street that
   * ends just short of (or just past) another one is joined to it.
   */
  splitCrossings(): void {
    const edges = this.liveEdges;
    const grid = new Grid<number>(60);
    edges.forEach((e, i) => grid.addSegment(this.nodes[e.a], this.nodes[e.b], i));
    // cut points along each edge, as parameters
    const cuts = edges.map((): { t: number; p: P }[] => []);
    edges.forEach((e, i) => {
      const a = this.nodes[e.a];
      const b = this.nodes[e.b];
      const seen = new Set<number>();
      const mid = lerp(a, b, 0.5);
      for (const j of grid.near(mid[0], mid[1], dist(a, b) / 2 + 60)) {
        if (j <= i || seen.has(j)) continue;
        seen.add(j);
        const f = edges[j];
        if (f.a === e.a || f.a === e.b || f.b === e.a || f.b === e.b) continue;
        const hit = segmentCross(a, b, this.nodes[f.a], this.nodes[f.b]);
        if (!hit) continue;
        const p = lerp(a, b, hit[0]);
        cuts[i].push({ t: hit[0], p });
        cuts[j].push({ t: hit[1], p });
      }
    });
    // loose ends: a node with one edge lying on (or near) another edge gets joined to it
    const degree = this.degrees();
    edges.forEach((e, i) => {
      for (const n of [e.a, e.b]) {
        if (degree[n] !== 1) continue;
        const p = this.nodes[n];
        let best: { j: number; t: number; d: number } | null = null;
        for (const j of new Set(grid.near(p[0], p[1], SNAP * 2))) {
          const f = edges[j];
          if (j === i || f.a === n || f.b === n) continue;
          const c = closestOnSegment(p, this.nodes[f.a], this.nodes[f.b]);
          if (c.d < SNAP * 2 && (!best || c.d < best.d)) best = { j, t: c.t, d: c.d };
        }
        if (best) {
          this.nodes[n] = lerp(this.nodes[edges[best.j].a], this.nodes[edges[best.j].b], best.t);
          cuts[best.j].push({ t: best.t, p: this.nodes[n] });
        }
      }
    });
    edges.forEach((e, i) => {
      if (!cuts[i].length) return;
      e.alive = false;
      const chain = [e.a, ...cuts[i].sort((x, y) => x.t - y.t).map((c) => this.node(c.p)), e.b];
      for (let k = 1; k < chain.length; k++)
        if (chain[k - 1] !== chain[k]) this.edges.push({ a: chain[k - 1], b: chain[k], way: e.way, alive: true });
    });
    this.edges = this.liveEdges;
  }

  /**
   * Joins each local street that ends nowhere to the nearest street ahead of it, within `reach`
   * meters and at most `cone` radians off its way, with a straight piece (the piece is cut where it
   * crosses other streets on the way: call `splitCrossings` after). A street traced along the field
   * can stop in the middle of a block where the field turns; joined, it ends in a T-junction instead
   * of being pruned back to its last crossing.
   */
  closeDeadEnds(reach: number, cone: number): void {
    const degree = this.degrees();
    const grid = new Grid<number>(60);
    this.edges.forEach((e, i) => grid.addSegment(this.nodes[e.a], this.nodes[e.b], i));
    const added: Edge[] = [];
    this.edges.forEach((e, i) => {
      if (this.ways[e.way].rank > 0) return;
      for (const [n, other] of [
        [e.a, e.b],
        [e.b, e.a],
      ]) {
        if (degree[n] !== 1) continue;
        const p = this.nodes[n];
        const o = this.nodes[other];
        const l = dist(o, p) || 1;
        const out: P = [(p[0] - o[0]) / l, (p[1] - o[1]) / l];
        let best: { j: number; q: P; d: number } | null = null;
        for (const j of new Set(grid.near(p[0], p[1], reach))) {
          const f = this.edges[j];
          if (j === i || f.a === n || f.b === n) continue;
          const { q, d } = closestOnSegment(p, this.nodes[f.a], this.nodes[f.b]);
          if (d > reach || d < 0.5) continue;
          const cos = ((q[0] - p[0]) * out[0] + (q[1] - p[1]) * out[1]) / d;
          if (cos < Math.cos(cone)) continue;
          // the nearest, favouring those straight ahead
          const score = d / (0.5 + 0.5 * cos);
          if (!best || score < best.d) best = { j, q, d: score };
        }
        if (best) added.push({ a: n, b: this.node(best.q), way: e.way, alive: true });
      }
    });
    this.edges.push(...added);
  }

  /** Collapses edges shorter than `MIN_EDGE` into one node, so near-coincident crossings become one junction. */
  collapseShort(): void {
    const parent = this.nodes.map((_, i) => i);
    const find = (n: number): number => (parent[n] === n ? n : (parent[n] = find(parent[n])));
    for (const e of this.edges) {
      const a = find(e.a);
      const b = find(e.b);
      if (a !== b && dist(this.nodes[a], this.nodes[b]) < MIN_EDGE) {
        // keep the node of the higher-ranked street where it is
        parent[b] = a;
      }
    }
    const keyOf = new Set<string>();
    for (const e of this.edges) {
      e.a = find(e.a);
      e.b = find(e.b);
      const k = e.a < e.b ? `${e.a},${e.b}` : `${e.b},${e.a}`;
      if (e.a === e.b || keyOf.has(k)) e.alive = false;
      else keyOf.add(k);
    }
    this.edges = this.liveEdges;
  }

  /**
   * Drops local edges that run alongside a street already kept (closer than their half widths plus
   * `gap`, at less than ~37°): a grid line hugging an avenue or a district edge.
   */
  dropParallel(gap: number): void {
    const order = this.edges.map((e, i) => i).sort((i, j) => this.ways[this.edges[j].way].rank - this.ways[this.edges[i].way].rank || i - j);
    const kept = new Grid<number>(40);
    for (const i of order) {
      const e = this.edges[i];
      const way = this.ways[e.way];
      const a = this.nodes[e.a];
      const b = this.nodes[e.b];
      if (way.rank === 0) {
        const ux = (b[0] - a[0]) / (dist(a, b) || 1);
        const uz = (b[1] - a[1]) / (dist(a, b) || 1);
        const hug = [0.25, 0.5, 0.75].some((t) => {
          const p = lerp(a, b, t);
          for (const j of new Set(kept.near(p[0], p[1], 40))) {
            const f = this.edges[j];
            const fa = this.nodes[f.a];
            const fb = this.nodes[f.b];
            const fl = dist(fa, fb) || 1;
            const parallel = Math.abs(ux * (fb[0] - fa[0]) + uz * (fb[1] - fa[1])) / fl > 0.8;
            if (!parallel) continue;
            // only beside the other street, not past its end (a street carrying on in a straight line);
            // this also catches a street lying on top of another one that shares a node with it
            const c = closestOnSegment(p, fa, fb);
            if (c.t > 0 && c.t < 1 && c.d < (way.width + this.ways[f.way].width) / 2 + gap) return true;
          }
          return false;
        });
        if (hug) {
          e.alive = false;
          continue;
        }
      }
      kept.addSegment(a, b, i);
    }
    this.edges = this.liveEdges;
  }

  /**
   * Removes the local streets that go nowhere: a stretch between two junctions within `near` meters
   * of each other (or back to the same one) that takes over `times` that distance to get there.
   */
  dropHairpins(near: number, times: number): void {
    for (let pass = 0; pass < 4; pass++) {
      const degree = this.degrees();
      let gone = 0;
      for (const { nodes, edges } of this.localStretches()) {
        const [a, b] = [nodes[0], nodes[nodes.length - 1]];
        const apart = dist(this.nodes[a], this.nodes[b]);
        let run = 0;
        for (let i = 1; i < nodes.length; i++) run += dist(this.nodes[nodes[i - 1]], this.nodes[nodes[i]]);
        // both junctions must still be on other streets once it is gone
        if (apart > near || run < Math.max(apart, 20) * times || degree[a] < (a === b ? 4 : 3) || degree[b] < 3) continue;
        for (const i of edges) this.edges[i].alive = false;
        degree[a]--;
        degree[b]--;
        gone++;
      }
      this.edges = this.liveEdges;
      if (!gone) return;
    }
  }

  /** The stretches of local street from one junction (or the end of a street, or a main road) to the next. */
  private localStretches(): { nodes: number[]; edges: number[] }[] {
    const at = new Map<number, number[]>();
    this.edges.forEach((e, i) => {
      (at.get(e.a) ?? at.set(e.a, []).get(e.a)!).push(i);
      (at.get(e.b) ?? at.set(e.b, []).get(e.b)!).push(i);
    });
    const local = (i: number) => this.ways[this.edges[i].way].rank === 0;
    const passes = (n: number) => at.get(n)!.length === 2 && at.get(n)!.every(local);
    const used = new Set<number>();
    const out: { nodes: number[]; edges: number[] }[] = [];
    for (const [start, list] of at) {
      if (passes(start)) continue;
      for (const first of list) {
        if (used.has(first) || !local(first)) continue;
        const nodes = [start];
        const edges: number[] = [];
        let n = start;
        for (let i: number | undefined = first; i !== undefined; ) {
          used.add(i);
          edges.push(i);
          n = this.edges[i].a === n ? this.edges[i].b : this.edges[i].a;
          nodes.push(n);
          const from: number = i;
          i = passes(n) ? at.get(n)!.find((o) => o !== from) : undefined;
        }
        out.push({ nodes, edges });
      }
    }
    return out;
  }

  /** Drops the local edges that meet a roundabout: its only ways in are the main roads. */
  clearRoundabouts(): void {
    const ring = new Set<number>();
    for (const e of this.edges)
      if (this.ways[e.way].roundabout) {
        ring.add(e.a);
        ring.add(e.b);
      }
    for (const e of this.edges) if (this.ways[e.way].rank === 0 && (ring.has(e.a) || ring.has(e.b))) e.alive = false;
    this.edges = this.liveEdges;
  }

  /** Drops each local edge with probability `p` (long blocks, variety); `random` in [0, 1). */
  thin(p: number, random: () => number): void {
    for (const e of this.edges) if (this.ways[e.way].rank === 0 && random() < p) e.alive = false;
    this.edges = this.liveEdges;
  }

  private degrees(): number[] {
    const d = this.nodes.map(() => 0);
    for (const e of this.edges)
      if (e.alive) {
        d[e.a]++;
        d[e.b]++;
      }
    return d;
  }

  /** Removes local dead ends until there are none (removing one can make another). */
  pruneDeadEnds(): void {
    for (;;) {
      const d = this.degrees();
      let removed = 0;
      for (const e of this.edges)
        if (this.ways[e.way].rank === 0 && (d[e.a] === 1 || d[e.b] === 1)) {
          e.alive = false;
          removed++;
        }
      this.edges = this.liveEdges;
      if (!removed) return;
    }
  }

  /** Keeps only the largest connected piece of the network (a district grid that touches no road is dropped). */
  keepLargestComponent(): void {
    const parent = this.nodes.map((_, i) => i);
    const find = (n: number): number => (parent[n] === n ? n : (parent[n] = find(parent[n])));
    for (const e of this.edges) parent[find(e.a)] = find(e.b);
    const size = new Map<number, number>();
    for (const e of this.edges) size.set(find(e.a), (size.get(find(e.a)) ?? 0) + 1);
    let best = -1;
    for (const [root, n] of size) if (best < 0 || n > size.get(best)!) best = root;
    for (const e of this.edges) if (find(e.a) !== best) e.alive = false;
    this.edges = this.liveEdges;
  }

  /**
   * Turns the corners of local streets into bends: where one turns more than `angle` radians away
   * from any junction, up to `cut` meters on each side of the corner (never past halfway to the next
   * corner or junction) are replaced by a curve. A clean-up can leave such corners, where the street
   * that made a junction of them is gone.
   */
  roundCorners(angle: number, cut: number): void {
    const added: Edge[] = [];
    for (const { nodes, edges } of this.localStretches()) {
      const line = roundLine(nodes.map((n) => this.nodes[n]), angle, cut);
      if (!line) continue;
      // the whole stretch is one street from here on
      const way = this.edges[edges[Math.floor(edges.length / 2)]].way;
      for (const i of edges) this.edges[i].alive = false;
      const ids = line.map((p, k) => (k === 0 ? nodes[0] : k === line.length - 1 ? nodes[nodes.length - 1] : this.nodes.push(p) - 1));
      for (let k = 1; k < ids.length; k++) added.push({ a: ids[k - 1], b: ids[k], way, alive: true });
    }
    this.edges = [...this.liveEdges, ...added];
  }

  /** Ends of edges that meet nothing else (should be none once pruned). */
  deadEnds(): P[] {
    const d = this.degrees();
    return this.nodes.filter((_, i) => d[i] === 1);
  }

  /**
   * Merges junctions joined by a stretch of local street shorter than `r` meters into one: two
   * crossings almost on top of each other read as one muddled crossing, with a sliver of a block
   * between them. The stretch between them goes; the merged junction stays where a main road (or
   * the busier of the two) runs, or else halfway between them.
   */
  mergeJunctions(r: number): void {
    for (let pass = 0; pass < 4; pass++) {
      const at = new Map<number, number[]>();
      this.edges.forEach((e, i) => {
        (at.get(e.a) ?? at.set(e.a, []).get(e.a)!).push(i);
        (at.get(e.b) ?? at.set(e.b, []).get(e.b)!).push(i);
      });
      const degree = (n: number) => at.get(n)?.length ?? 0;
      const onMain = (n: number) => (at.get(n) ?? []).some((i) => this.ways[this.edges[i].way].rank > 0);
      const merged = new Map<number, number>();
      const gone = new Set<number>();
      for (const [j, list] of at) {
        if (list.length < 3 || merged.has(j)) continue;
        for (const first of list) {
          if (gone.has(first) || this.ways[this.edges[first].way].rank > 0) continue;
          // walk the street from j through bends to the next node with a crossing
          const chain = [first];
          let n = this.edges[first].a === j ? this.edges[first].b : this.edges[first].a;
          let run = dist(this.nodes[j], this.nodes[n]);
          let prev = first;
          while (degree(n) === 2 && run < r) {
            const o = at.get(n)!.find((i) => i !== prev)!;
            if (this.ways[this.edges[o].way].rank > 0) break;
            chain.push(o);
            const m = this.edges[o].a === n ? this.edges[o].b : this.edges[o].a;
            run += dist(this.nodes[n], this.nodes[m]);
            n = m;
            prev = o;
          }
          if (run >= r || degree(n) < 3 || n === j || merged.has(n)) continue;
          if (onMain(j) && onMain(n)) continue;
          // keep the node on a main road, or the busier one, else meet halfway
          const [keep, drop] = onMain(n) && !onMain(j) ? [n, j] : degree(n) > degree(j) && !onMain(j) ? [n, j] : [j, n];
          if (!onMain(keep) && degree(keep) === degree(drop)) {
            const [a, b] = [this.nodes[keep], this.nodes[drop]];
            this.nodes[keep] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          }
          for (const i of chain) gone.add(i);
          merged.set(drop, keep);
          merged.set(keep, keep);
          break;
        }
      }
      if (!merged.size) return;
      for (const i of gone) this.edges[i].alive = false;
      const keyOf = new Set<string>();
      for (const e of this.edges) {
        if (!e.alive) continue;
        if (merged.has(e.a) && merged.get(e.a) !== e.a) e.a = merged.get(e.a)!;
        if (merged.has(e.b) && merged.get(e.b) !== e.b) e.b = merged.get(e.b)!;
        const k = e.a < e.b ? `${e.a},${e.b}` : `${e.b},${e.a}`;
        if (e.a === e.b || keyOf.has(k)) e.alive = false;
        else keyOf.add(k);
      }
      this.edges = this.liveEdges;
    }
  }

  /**
   * Removes the streets other than way `keep` that meet at `node` (a junction on that way), back to
   * the nearest junction along each: a street that met it there now ends at its previous crossing.
   */
  cutBranches(node: number, keep: number): void {
    const gone = new Set<Edge>();
    const degree = (n: number) => this.edges.filter((e) => !gone.has(e) && (e.a === n || e.b === n)).length;
    for (const e of this.edges) {
      if (gone.has(e) || e.way === keep || (e.a !== node && e.b !== node)) continue;
      gone.add(e);
      // walk away from the junction while what is left is a dead end
      for (let n = e.a === node ? e.b : e.a; degree(n) === 1; ) {
        const next = this.edges.find((x) => !gone.has(x) && (x.a === n || x.b === n))!;
        gone.add(next);
        n = next.a === n ? next.b : next.a;
      }
    }
    for (const e of gone) e.alive = false;
    this.edges = this.liveEdges;
  }

  /**
   * Removes the local streets that come within `reach` m of `line` (where a skyway is too low over
   * them to pass under), then the dead ends that leaves; the streets meeting at the line's first
   * point (the junction the skyway comes down to) stay. Returns the other ways that come that near,
   * which it leaves alone.
   */
  cutNear(line: P[], reach: number): string[] {
    const kept = new Set<string>();
    for (const e of this.edges) {
      const a = this.nodes[e.a];
      const b = this.nodes[e.b];
      if (dist(a, line[0]) < reach + 2 || dist(b, line[0]) < reach + 2) continue;
      let d = Infinity;
      for (let i = 1; i < line.length; i++) {
        d = Math.min(d, segmentDistance(a, b, line[i - 1], line[i]));
        if (d < reach) break;
      }
      if (d >= reach) continue;
      if (this.ways[e.way].rank === 0) e.alive = false;
      else kept.add(this.ways[e.way].name);
    }
    this.edges = this.liveEdges;
    this.pruneDeadEnds();
    return [...kept];
  }

  /** Gives the edges `list` (indices into the edges, as `polylines` lists them) a different way. */
  setWay(list: number[], way: Way): void {
    let w = this.ways.indexOf(way);
    if (w < 0) w = this.ways.push(way) - 1;
    for (const i of list) this.edges[i].way = w;
  }

  /** Nodes where three or more edges meet, with the ways that meet there. */
  junctions(): { node: number; p: P; ways: number[]; edges: [to: number, way: number][] }[] {
    const at = new Map<number, [number, number][]>();
    for (const e of this.edges) {
      (at.get(e.a) ?? at.set(e.a, []).get(e.a)!).push([e.b, e.way]);
      (at.get(e.b) ?? at.set(e.b, []).get(e.b)!).push([e.a, e.way]);
    }
    const out: { node: number; p: P; ways: number[]; edges: [number, number][] }[] = [];
    for (const [node, edges] of at) if (edges.length >= 3) out.push({ node, p: this.nodes[node], ways: [...new Set(edges.map((x) => x[1]))], edges });
    return out;
  }

  /**
   * The network as polylines: chains of edges of the same way, continuing through crossings, as OSM
   * ways do (the crossing is a vertex both streets share).
   */
  polylines(): { way: number; pts: P[]; edges: number[] }[] {
    const at = new Map<number, number[]>();
    this.edges.forEach((e, i) => {
      (at.get(e.a) ?? at.set(e.a, []).get(e.a)!).push(i);
      (at.get(e.b) ?? at.set(e.b, []).get(e.b)!).push(i);
    });
    const used = new Set<number>();
    const out: { way: number; pts: P[]; edges: number[] }[] = [];
    /** The one other edge of the same way through `n` (a street keeps going through its crossings). */
    const next = (n: number, from: number): number | null => {
      const same = at.get(n)!.filter((o) => o !== from && !used.has(o) && this.edges[o].way === this.edges[from].way);
      return same.length === 1 ? same[0] : null;
    };
    this.edges.forEach((e, i) => {
      if (used.has(i)) return;
      used.add(i);
      const chain = [e.a, e.b];
      const list = [i];
      // grow forward from b, then backward from a
      for (let cur = i, n = e.b, o = next(n, cur); o !== null; o = next(n, cur)) {
        used.add(o);
        list.push(o);
        n = this.edges[o].a === n ? this.edges[o].b : this.edges[o].a;
        chain.push(n);
        cur = o;
      }
      for (let cur = i, n = e.a, o = next(n, cur); o !== null; o = next(n, cur)) {
        used.add(o);
        list.push(o);
        n = this.edges[o].a === n ? this.edges[o].b : this.edges[o].a;
        chain.unshift(n);
        cur = o;
      }
      out.push({ way: e.way, pts: chain.map((n) => this.nodes[n]), edges: list });
    });
    return out;
  }
}

/** The shortest distance between segments ab and cd (zero where they cross). */
function segmentDistance(a: P, b: P, c: P, d: P): number {
  if (segmentCross(a, b, c, d)) return 0;
  return Math.min(closestOnSegment(a, c, d).d, closestOnSegment(b, c, d).d, closestOnSegment(c, a, b).d, closestOnSegment(d, a, b).d);
}

/** Meters on each side of a point over which its turn is measured, and the step of the curve that replaces it. */
const TURN = { over: 9, step: 4 };

/** `pts` with its corners of more than `angle` radians bent over up to `cut` meters on each side, or null if it has none. */
export function roundLine(pts: P[], angle: number, cut: number): P[] | null {
  const s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + dist(pts[i - 1], pts[i]));
  const total = s[s.length - 1];
  const point = (d: number): P => {
    let i = 1;
    while (i < s.length - 1 && s[i] < d) i++;
    return lerp(pts[i - 1], pts[i], Math.min(1, Math.max(0, (d - s[i - 1]) / (s[i] - s[i - 1] || 1))));
  };
  const turn = (d: number) => {
    const [a, p, b] = [point(Math.max(0, d - TURN.over)), point(d), point(Math.min(total, d + TURN.over))];
    const t = Math.atan2(b[1] - p[1], b[0] - p[0]) - Math.atan2(p[1] - a[1], p[0] - a[0]);
    return Math.abs(Math.atan2(Math.sin(t), Math.cos(t)));
  };
  // the sharpest point of each corner
  const corners: number[] = [];
  for (let i = 1; i < pts.length - 1; i++) {
    const t = turn(s[i]);
    if (t < angle) continue;
    const last = corners[corners.length - 1];
    if (last !== undefined && s[i] - last < TURN.over * 2) {
      if (t > turn(last)) corners[corners.length - 1] = s[i];
    } else corners.push(s[i]);
  }
  if (!corners.length) return null;
  const out: P[] = [];
  let i = 0;
  corners.forEach((c, k) => {
    const before = k ? (c - corners[k - 1]) / 2 : c * 0.8;
    const after = k + 1 < corners.length ? (corners[k + 1] - c) / 2 : (total - c) * 0.8;
    const r = Math.min(cut, before, after);
    while (s[i] < c - r) out.push(pts[i++]);
    const [a, p, b] = [point(c - r), point(c), point(c + r)];
    const n = Math.max(2, Math.ceil((2 * r) / TURN.step));
    for (let q = 0; q <= n; q++) out.push(lerp(lerp(a, p, q / n), lerp(p, b, q / n), q / n));
    while (i < s.length && s[i] <= c + r) i++;
  });
  out.push(...pts.slice(i));
  // points a hair apart (a curve's end on a vertex, two curves meeting) become one; the ends stay
  return out.filter((p, k) => k === 0 || k === out.length - 1 || (dist(p, out[k - 1]) > 0.5 && dist(p, out[out.length - 1]) > 0.5));
}
