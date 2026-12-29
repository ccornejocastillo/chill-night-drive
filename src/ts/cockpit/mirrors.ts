const SVG_NS = 'http://www.w3.org/2000/svg';

/** Warm street lights mostly, with a few colored signs. */
const SIGN_COLORS = ['#ffd99a', '#ffc070', '#ffe1a3', '#ffd99a', '#b05cff', '#3df0ff', '#ff3dc8'];

interface Light {
  el: SVGEllipseElement;
  /** Lateral offset (m), height (m) and distance behind the car (m). */
  x: number;
  y: number;
  z: number;
  /** Lane dashes are drawn as thin vertical streaks. */
  dash: boolean;
}

export interface MirrorOptions {
  /** Vanishing point inside the mirror, in cockpit-frame pixels. */
  vanish: [number, number];
  /** Projection scale: bigger = lights spread out more. */
  focal: number;
  /** Side mirror: only shows the car's left side, mirrored. */
  side: boolean;
  count: number;
  /** Meters behind up to which a light is at full brightness (6 when absent). */
  bright?: number;
}

/**
 * Fake reflections for a mirror (docs/design.md §5.5): not the real scene, just lights that recede
 * into the vanishing point at the car's speed: lane dashes, street lamps and a few signs. Cheap,
 * vector, and enough to sell the motion.
 */
export class MirrorLights {
  private readonly lights: Light[] = [];

  constructor(
    group: SVGGElement,
    private readonly o: MirrorOptions,
  ) {
    for (let i = 0; i < o.count; i++) {
      const el = document.createElementNS(SVG_NS, 'ellipse');
      group.appendChild(el);
      const light: Light = { el, x: 0, y: 0, z: 0, dash: false };
      this.spawn(light, 2 + Math.random() * 90);
      this.lights.push(light);
    }
  }

  private spawn(l: Light, z: number) {
    const side = () => (this.o.side ? 1 : Math.random() < 0.5 ? -1 : 1);
    const kind = Math.random();
    let color: string;
    if (kind < 0.25) {
      // lane dash right behind the car
      l.x = 0;
      l.y = -1.1;
      l.dash = true;
      color = '#9fb6cc';
    } else if (kind < 0.55) {
      // street lamp
      l.x = side() * (6 + Math.random() * 2);
      l.y = 6.5;
      l.dash = false;
      color = '#ffd99a';
    } else {
      // window or sign further away
      l.x = side() * (10 + Math.random() * 14);
      l.y = 1 + Math.random() * 14;
      l.dash = false;
      color = SIGN_COLORS[(Math.random() * SIGN_COLORS.length) | 0];
    }
    l.z = z;
    l.el.setAttribute('fill', color);
  }

  /** Moves every light away by `speed` m/s × `dt` s and redraws it in perspective. */
  update(dt: number, speed: number) {
    const { vanish, focal, side } = this.o;
    for (const l of this.lights) {
      l.z += speed * dt;
      if (l.z > 95) this.spawn(l, 2 + Math.random() * 3);
      const k = focal / l.z;
      const sx = vanish[0] + (side ? -l.x : l.x) * k;
      const sy = vanish[1] - l.y * k * 0.8;
      const r = Math.max(0.4, (l.dash ? 0.25 : 0.35) * k);
      const opacity = Math.min(1, (this.o.bright ?? 6) / l.z) * (l.dash ? 0.6 : 0.95);
      l.el.setAttribute('cx', sx.toFixed(1));
      l.el.setAttribute('cy', sy.toFixed(1));
      l.el.setAttribute('rx', (l.dash ? r * 0.6 : r).toFixed(2));
      l.el.setAttribute('ry', (l.dash ? r * 2.2 : r).toFixed(2));
      l.el.setAttribute('opacity', opacity.toFixed(2));
    }
  }
}
