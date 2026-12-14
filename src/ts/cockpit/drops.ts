import { RAIN } from '../config';

interface Drop {
  x: number;
  y: number;
  r: number;
  /** Seconds since it landed. */
  age: number;
  /** How long it stays before it runs off or dries, seconds. */
  life: number;
  /** Whether it is heavy enough to run down the glass. */
  runs: boolean;
}

/** A water drop at night, drawn once: a dark lens with a bright rim at the bottom, where the light refracts. */
function dropSprite(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (!g) return c;
  const body = g.createRadialGradient(32, 28, 4, 32, 32, 30);
  body.addColorStop(0, 'rgba(40,60,90,0.25)');
  body.addColorStop(0.7, 'rgba(60,90,130,0.35)');
  body.addColorStop(0.9, 'rgba(140,190,230,0.35)');
  body.addColorStop(1, 'rgba(140,190,230,0)');
  g.fillStyle = body;
  g.beginPath();
  g.arc(32, 32, 30, 0, Math.PI * 2);
  g.fill();
  // the rim: light from the street seen through the bottom of the drop
  const rim = g.createRadialGradient(32, 42, 2, 32, 40, 22);
  rim.addColorStop(0, 'rgba(190,235,255,0.8)');
  rim.addColorStop(1, 'rgba(190,235,255,0)');
  g.fillStyle = rim;
  g.beginPath();
  g.ellipse(32, 44, 16, 9, 0, 0, Math.PI * 2);
  g.fill();
  // a small glint at the top
  g.fillStyle = 'rgba(230,248,255,0.85)';
  g.beginPath();
  g.arc(24, 20, 4, 0, Math.PI * 2);
  g.fill();
  return c;
}

/**
 * Drops on the windshield (docs/design.md §7, Phase 5.2): a 2D canvas between the 3D view and the
 * cockpit illustration, so the car's frame and dashboard cover the drops outside the glass. Drops
 * land at random, more the harder it rains; the heavy ones run down when the car is slow, and above `RAIN.blowSpeed` the
 * airflow pushes them up and off the glass.
 */
export class WindshieldDrops {
  private readonly g: CanvasRenderingContext2D | null;
  private readonly sprite = dropSprite();
  private drops: Drop[] = [];
  private toLand = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.g = canvas.getContext('2d');
  }

  /** Matches the 3D canvas's place and size (call after every resize). */
  layout(rect: DOMRect) {
    const dpr = Math.min(2, devicePixelRatio || 1);
    Object.assign(this.canvas.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
    this.canvas.width = Math.round(rect.width * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
  }

  /** `dt` is 0 while paused; `speed` in m/s; `intensity` how hard it rains, 0–1. */
  update(dt: number, speed: number, intensity: number) {
    // nothing to draw: dry, and the last drops are gone
    this.canvas.hidden = intensity === 0 && this.drops.length === 0;
    if (this.canvas.hidden || !this.g) return;
    const { width: w, height: h } = this.canvas;
    const unit = h / 768; // the cockpit frame's pixel, so drops keep their size at any resolution
    // land new drops on the upper part of the frame, where the glass is
    this.toLand += dt * RAIN.dropsPerSecond * intensity;
    while (this.toLand >= 1 && this.drops.length < RAIN.maxDrops) {
      this.toLand--;
      const r = (3.5 + Math.random() ** 3 * 10) * unit;
      this.drops.push({ x: Math.random() * w, y: Math.random() * h * 0.62, r, age: 0, life: 3 + Math.random() * 6, runs: r > 9 * unit });
    }
    if (this.toLand >= 1) this.toLand = 0;
    const blow = Math.max(0, speed - RAIN.blowSpeed) * RAIN.blowRate * unit;
    for (const d of this.drops) {
      d.age += dt;
      if (blow > 0) {
        // airflow: up the glass and a little outwards, the bigger ones faster
        d.y -= blow * (d.r / (7 * unit)) * dt;
        d.x += (d.x < w / 2 ? -1 : 1) * blow * 0.25 * dt;
      } else if (d.runs && d.age > 0.6) d.y += RAIN.runSpeed * unit * dt * (0.6 + Math.random() * 0.8);
    }
    this.drops = this.drops.filter((d) => d.age < d.life && d.y > -d.r && d.y < h * 0.7);

    const g = this.g;
    g.clearRect(0, 0, w, h);
    for (const d of this.drops) {
      // dry ones fade in their last second; running ones are drawn a bit taller
      g.globalAlpha = Math.min(1, d.life - d.age, d.age * 8);
      const tall = d.runs && blow === 0 && d.age > 0.6 ? 1.35 : 1;
      g.drawImage(this.sprite, d.x - d.r, d.y - d.r * tall, d.r * 2, d.r * 2 * tall);
    }
    g.globalAlpha = 1;
  }
}
