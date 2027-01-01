import { BIGMAP } from '../config';
import { type CityData, ELEVATED, type Place } from '../types';
import { avenues, type Box, type Letter, letters } from './avenueNames';
import { placeNames } from './placeNames';

// The big map (docs/design.md §5.7): the whole city, north up, with its districts, coves and
// landmarks named, its main avenues too, and the car on it. Click a name, or any street, to travel there (fast travel).

/** A point on a street to travel to, with the street's direction there. */
export interface Stop {
  x: number;
  z: number;
  heading: number;
}

/**
 * The point on a street nearest to (x, z), within `reach` meters, with the street's heading.
 * Null if there is none that close.
 */
export function nearestStreet(city: Pick<CityData, 'roads'>, x: number, z: number, reach: number): Stop | null {
  let best: Stop | null = null;
  let bestD = reach;
  for (const [, f, , , , , , deck] of city.roads) {
    // never onto an elevated road: the car would land under it, on the street below
    if (deck === ELEVATED) continue;
    for (let i = 0; i + 3 < f.length; i += 2) {
      const [ax, az, bx, bz] = [f[i], f[i + 1], f[i + 2], f[i + 3]];
      const dx = bx - ax;
      const dz = bz - az;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      const px = ax + dx * t;
      const pz = az + dz * t;
      const d = Math.hypot(px - x, pz - z);
      if (d < bestD) {
        bestD = d;
        best = { x: px, z: pz, heading: Math.atan2(dz, dx) };
      }
    }
  }
  return best;
}

const font = (weight: number, size: number) => `${weight} ${size}px "Space Grotesk", sans-serif`;

export class BigMap {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly hint: HTMLElement;
  private readonly places: Place[];
  /** World bounds shown, and the current world → screen mapping (CSS pixels). */
  private readonly bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  private scale = 1;
  private ox = 0;
  private oz = 0;
  private car = { x: 0, z: 0, heading: 0 };
  private hover: Place | null = null;
  private readonly avenues: ReturnType<typeof avenues>;
  /** The avenues' names, as they fit in the window: each letter and where it goes. */
  private streetNames: { name: string; at: Letter[] }[] = [];
  /** The places with a name on the map, and where it goes. */
  private names: { place: Place; at: Box }[] = [];
  /** The places that are lakes. */
  private onLakes: Place[] = [];
  /** Called with where to travel; the map closes. */
  onTravel: (stop: Stop) => void = () => {};
  /** Called when the map closes (by travel or not). */
  onClose: () => void = () => {};

  constructor(
    private readonly el: HTMLElement,
    private readonly city: CityData,
  ) {
    const canvas = el.querySelector('canvas');
    const hint = el.querySelector<HTMLElement>('.hint');
    const ctx = canvas?.getContext('2d');
    if (!canvas || !hint || !ctx) throw new Error('bigmap: canvas or hint missing');
    this.canvas = canvas;
    this.ctx = ctx;
    this.hint = hint;
    this.places = city.places ?? [];
    this.avenues = avenues(city);
    let [minX, maxX, minZ, maxZ] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [, f] of city.roads)
      for (let i = 0; i + 1 < f.length; i += 2) {
        minX = Math.min(minX, f[i]);
        maxX = Math.max(maxX, f[i]);
        minZ = Math.min(minZ, f[i + 1]);
        maxZ = Math.max(maxZ, f[i + 1]);
      }
    const m = BIGMAP.margin;
    this.bounds = { minX: minX - m, maxX: maxX + m, minZ: minZ - m, maxZ: maxZ + m };
    canvas.addEventListener('pointermove', (e) => {
      this.hover = this.placeAt(e.offsetX, e.offsetY);
      this.draw();
    });
    canvas.addEventListener('click', (e) => this.pick(e.offsetX, e.offsetY));
    el.addEventListener('keydown', (e) => {
      // (`N` closes it too: that is the panel's shortcut, ui/hud.ts)
      if (e.key === 'Escape') {
        e.preventDefault();
        this.close();
      }
    });
  }

  get isOpen(): boolean {
    return !this.el.hidden;
  }

  /** Opens the map with the car at (x, z, heading). */
  open(car: { x: number; z: number; heading: number }) {
    this.car = car;
    this.hover = null;
    this.el.hidden = false;
    this.layout();
    this.say('Click a place or a street to travel there · N or Esc to close');
    this.canvas.focus();
  }

  close() {
    if (this.el.hidden) return;
    this.el.hidden = true;
    this.onClose();
  }

  private say(text: string) {
    this.hint.textContent = text;
  }

  /** Fits the city into the window, north up. Call it when the window changes while the map is open. */
  layout() {
    const w = innerWidth;
    const h = innerHeight;
    const dpr = Math.min(devicePixelRatio, 2);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const b = this.bounds;
    const pad = BIGMAP.padding;
    this.scale = Math.min((w - 2 * pad) / (b.maxX - b.minX), (h - 2 * pad - 30) / (b.maxZ - b.minZ));
    this.ox = (w - (b.maxX - b.minX) * this.scale) / 2 - b.minX * this.scale;
    this.oz = (h - (b.maxZ - b.minZ) * this.scale) / 2 - b.minZ * this.scale;
    this.namePlaces();
    this.nameAvenues();
    this.draw();
  }

  /** Finds room for the places' names, clear of each other, of the lakes, of the coves' dots and of the car. */
  private namePlaces() {
    // a lake has its own name on it, the first to be placed: the place nearest to its middle
    const lakes = this.city.water.filter((_, i) => (this.city.waterLevel?.[i] ?? 0) > 0).map((f): Box => {
      const [xs, zs] = [0, 1].map((k) => f.filter((_, i) => i % 2 === k));
      const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
      return { x: this.sx((x0 + x1) / 2), y: this.sz((z0 + z1) / 2), w: ((x1 - x0) / 2) * this.scale, h: ((z1 - z0) / 2) * this.scale };
    });
    const off = (l: Box, [, x, z]: Place) => Math.hypot(this.sx(x) - l.x, this.sz(z) - l.y);
    this.onLakes = this.places.length ? lakes.map((l) => this.places.reduce((a, b) => (off(l, b) < off(l, a) ? b : a))) : [];
    const places = [...this.onLakes, ...this.places.filter((p) => p[3] !== 'beach' && !this.onLakes.includes(p))];
    this.ctx.font = font(700, 12);
    const wanted = places.map(([name, x, z, kind]): Box => ({ x: this.sx(x), y: this.sz(z) - (kind === 'cove' ? 13 : 0), w: this.ctx.measureText(name).width / 2 + 4, h: 8 }));
    const dots = places.filter((p) => p[3] === 'cove').map(([, x, z]): Box => ({ x: this.sx(x), y: this.sz(z), w: 4, h: 4 }));
    const taken = [...dots, { x: this.sx(this.car.x), y: this.sz(this.car.z), w: 10, h: 10 }];
    const first = placeNames(wanted.slice(0, this.onLakes.length), taken);
    const at = [...first, ...placeNames(wanted.slice(this.onLakes.length), [...taken, ...lakes, ...first])];
    this.names = places.map((place, i) => ({ place, at: at[i] }));
  }

  /** Finds room for the avenues' names, clear of the places' and of each other. */
  private nameAvenues() {
    const { ctx } = this;
    const { size, spacing } = BIGMAP.avenues;
    const taken: Box[] = this.names.map(({ at }) => at);
    for (const [, x, z, kind] of this.places) if (kind === 'cove') taken.push({ x: this.sx(x), y: this.sz(z), w: 6, h: 6 });
    ctx.font = font(500, size);
    this.streetNames = [];
    for (const { name, line } of this.avenues) {
      const onScreen = line.map((v, i) => (i % 2 ? this.sz(v) : this.sx(v)));
      const at = letters(onScreen, [...name].map((l) => ctx.measureText(l).width + spacing), size, taken);
      if (!at) continue;
      this.streetNames.push({ name, at });
      for (const { x, y } of at) taken.push({ x, y, w: size / 2, h: size / 2 });
    }
  }

  private sx = (x: number) => x * this.scale + this.ox;
  private sz = (z: number) => z * this.scale + this.oz;

  private path(f: number[], close: boolean) {
    const { ctx } = this;
    ctx.beginPath();
    for (let i = 0; i + 1 < f.length; i += 2) {
      if (i === 0) ctx.moveTo(this.sx(f[i]), this.sz(f[i + 1]));
      else ctx.lineTo(this.sx(f[i]), this.sz(f[i + 1]));
    }
    if (close) ctx.closePath();
  }

  private subpath(f: number[]) {
    for (let i = 0; i + 1 < f.length; i += 2) {
      if (i === 0) this.ctx.moveTo(this.sx(f[i]), this.sz(f[i + 1]));
      else this.ctx.lineTo(this.sx(f[i]), this.sz(f[i + 1]));
    }
    this.ctx.closePath();
  }

  private draw() {
    const { ctx, city } = this;
    const c = BIGMAP.colors;
    // the sea all round, the land on it (a city without its outline: land everywhere, its water on it)
    const land = city.land ?? [];
    ctx.fillStyle = land.length ? c.water : c.land;
    ctx.fillRect(0, 0, innerWidth, innerHeight);
    ctx.fillStyle = c.land;
    for (const f of land) {
      this.path(f, true);
      ctx.fill();
    }
    ctx.fillStyle = c.park;
    for (const [, f] of city.parks) {
      this.path(f, true);
      ctx.fill();
    }
    // the water on top (a lake may be in a park; the sea's pieces too), as one path so they leave no seams
    ctx.fillStyle = c.water;
    ctx.beginPath();
    for (const f of city.water) this.subpath(f);
    ctx.fill();
    ctx.fillStyle = c.beach;
    for (const f of city.beach) {
      this.path(f, true);
      ctx.fill();
    }
    ctx.lineCap = ctx.lineJoin = 'round';
    // streets, then main roads, then elevated roads over both
    for (const pass of [0, 1, 2])
      for (const [w, f, , , , m, , deck] of city.roads) {
        const main = Boolean(m);
        if ((deck === ELEVATED ? 2 : Number(main)) !== pass) continue;
        ctx.strokeStyle = main ? c.main : c.street;
        ctx.lineWidth = Math.max(main ? 1.6 : 0.7, w * this.scale);
        this.path(f, false);
        ctx.stroke();
      }
    // the dirt tracks, dashed
    ctx.strokeStyle = c.track;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([2, 2.5]);
    for (const [, , f] of city.tracks ?? []) {
      this.path(f, false);
      ctx.stroke();
    }
    // the railway: a line with its sleepers
    for (const [, f] of city.rails ?? []) {
      this.path(f, false);
      ctx.setLineDash([]);
      ctx.strokeStyle = c.rail;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.setLineDash([3, 5]);
      ctx.strokeStyle = c.sleeper;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.strokeStyle = c.pier;
    for (const [w, f, bridge] of city.foot) {
      if (!bridge) continue;
      ctx.lineWidth = Math.max(1.5, w * this.scale);
      this.path(f, false);
      ctx.stroke();
    }
    // the avenues' names, along them, each on a break in its line
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = font(500, BIGMAP.avenues.size);
    for (const { name, at } of this.streetNames) {
      ctx.strokeStyle = c.land;
      ctx.lineWidth = BIGMAP.avenues.size + 1;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      const [first, last] = [at[0], at[at.length - 1]];
      const past = BIGMAP.avenues.size * 0.8;
      ctx.moveTo(first.x - Math.cos(first.angle) * past, first.y - Math.sin(first.angle) * past);
      for (const { x, y } of at) ctx.lineTo(x, y);
      ctx.lineTo(last.x + Math.cos(last.angle) * past, last.y + Math.sin(last.angle) * past);
      ctx.stroke();
      ctx.fillStyle = c.avenue;
      [...name].forEach((letter, k) => {
        ctx.save();
        ctx.translate(at[k].x, at[k].y);
        ctx.rotate(at[k].angle);
        ctx.fillText(letter, 0, 0);
        ctx.restore();
      });
    }
    // the places' names
    for (const { place, at } of this.names) {
      const [name, x, z, kind] = place;
      const hot = place === this.hover;
      const px = this.sx(x);
      const pz = this.sz(z);
      if (kind === 'cove') {
        ctx.fillStyle = c.cove;
        ctx.beginPath();
        ctx.arc(px, pz, hot ? 6 : 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.font = font(kind === 'district' ? 700 : 600, hot ? 15 : 12);
      ctx.lineWidth = 3;
      ctx.strokeStyle = c.halo;
      ctx.strokeText(name, at.x, at.y);
      ctx.fillStyle = hot ? c.hover : kind === 'cove' || this.onLakes.includes(place) ? c.cove : kind === 'landmark' ? c.landmark : c.label;
      ctx.fillText(name, at.x, at.y);
    }
    // the car: an arrow pointing where it goes
    const { x, z, heading } = this.car;
    ctx.save();
    ctx.translate(this.sx(x), this.sz(z));
    ctx.rotate(heading + Math.PI / 2);
    ctx.fillStyle = c.car;
    ctx.strokeStyle = c.halo;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -11);
    ctx.lineTo(7, 8);
    ctx.lineTo(0, 4);
    ctx.lineTo(-7, 8);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }

  /** The named place whose label is under (px, pz), if any. */
  private placeAt(px: number, pz: number): Place | null {
    let best: Place | null = null;
    let bestD = BIGMAP.pickRadius;
    for (const { place, at } of this.names) {
      // (a cove's, between its name and its dot)
      const d = Math.hypot(at.x - px, at.y + (place[3] === 'cove' ? 7 : 0) - pz);
      if (d < bestD) [best, bestD] = [place, d];
    }
    return best;
  }

  /** Travels to the place under the pointer, or to the street nearest to the point clicked. */
  private pick(px: number, pz: number) {
    const place = this.placeAt(px, pz);
    const x = place ? place[1] : (px - this.ox) / this.scale;
    const z = place ? place[2] : (pz - this.oz) / this.scale;
    // a place may lie off the streets (a pier's end, a park): look farther for its street
    const stop = nearestStreet(this.city, x, z, place ? BIGMAP.placeReach : BIGMAP.clickReach);
    if (!stop) {
      this.say('No street there');
      return;
    }
    this.close();
    this.onTravel(stop);
  }
}
