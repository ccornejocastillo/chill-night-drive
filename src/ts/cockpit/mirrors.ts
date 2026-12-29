import * as THREE from 'three';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Warm street lights mostly, with a few colored signs. */
const SIGN_COLORS = ['#ffd99a', '#ffc070', '#ffe1a3', '#ffd99a', '#b05cff', '#3df0ff', '#ff3dc8'];

interface Light {
  color: string;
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

/** A light as it shows in the mirror: an ellipse, in cockpit-frame pixels. */
interface Spot {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  opacity: number;
}

/**
 * Fake reflections for a mirror (docs/design.md §5.5): not the real scene, just lights that recede
 * into the vanishing point at the car's speed: lane dashes, street lamps and a few signs. Cheap, and
 * enough to sell the motion.
 */
class RecedingLights {
  readonly lights: Light[] = [];

  constructor(private readonly o: MirrorOptions) {
    for (let i = 0; i < o.count; i++) this.lights.push(this.spawn(2 + Math.random() * 90));
  }

  private spawn(z: number): Light {
    const side = () => (this.o.side ? 1 : Math.random() < 0.5 ? -1 : 1);
    const kind = Math.random();
    // lane dash right behind the car
    if (kind < 0.25) return { color: '#9fb6cc', x: 0, y: -1.1, z, dash: true };
    // street lamp
    if (kind < 0.55) return { color: '#ffd99a', x: side() * (6 + Math.random() * 2), y: 6.5, z, dash: false };
    // window or sign further away
    return { color: SIGN_COLORS[(Math.random() * SIGN_COLORS.length) | 0], x: side() * (10 + Math.random() * 14), y: 1 + Math.random() * 14, z, dash: false };
  }

  /** Moves every light away by `meters`. */
  move(meters: number) {
    for (const l of this.lights) {
      l.z += meters;
      if (l.z > 95) Object.assign(l, this.spawn(2 + Math.random() * 3));
    }
  }

  /** The light in perspective. */
  spot(l: Light): Spot {
    const { vanish, focal, side, bright } = this.o;
    const k = focal / l.z;
    const r = Math.max(0.4, (l.dash ? 0.25 : 0.35) * k);
    return {
      cx: vanish[0] + (side ? -l.x : l.x) * k,
      cy: vanish[1] - l.y * k * 0.8,
      rx: l.dash ? r * 0.6 : r,
      ry: l.dash ? r * 2.2 : r,
      opacity: Math.min(1, (bright ?? 6) / l.z) * (l.dash ? 0.6 : 0.95),
    };
  }
}

/** The lights in a drawn mirror, as ellipses in an SVG group. */
export class MirrorLights {
  private readonly receding: RecedingLights;
  private readonly els: SVGEllipseElement[];

  constructor(group: SVGGElement, o: MirrorOptions) {
    this.receding = new RecedingLights(o);
    this.els = this.receding.lights.map(() => group.appendChild(document.createElementNS(SVG_NS, 'ellipse')));
  }

  /** Moves every light away by `speed` m/s × `dt` s and redraws it. */
  update(dt: number, speed: number) {
    this.receding.move(speed * dt);
    this.receding.lights.forEach((l, i) => {
      const s = this.receding.spot(l);
      const el = this.els[i];
      el.setAttribute('fill', l.color);
      el.setAttribute('cx', s.cx.toFixed(1));
      el.setAttribute('cy', s.cy.toFixed(1));
      el.setAttribute('rx', s.rx.toFixed(2));
      el.setAttribute('ry', s.ry.toFixed(2));
      el.setAttribute('opacity', s.opacity.toFixed(2));
    });
  }
}

/** The scene's color grading turns pale yellows cyan: redder ones that come out of it as warm as the drawn mirrors' lights. */
const BEFORE_GRADING: Record<string, string> = { '#ffd99a': '#ff9c74', '#ffc070': '#ff8a5c', '#ffe1a3': '#ffa684' };

/** Pixels of a solid mirror's picture to one of the cockpit's frame. */
const DETAIL = 2;

/** The same lights in a solid mirror: a small picture for its glass, drawn again only while moving. */
export class MirrorPicture {
  readonly map: THREE.CanvasTexture;
  private readonly receding: RecedingLights;
  private readonly g: CanvasRenderingContext2D;

  /**
   * @param frame what the glass covers of the cockpit's frame: left, top, right, bottom
   * @param back paints the glass without its lights, in the frame's pixels
   */
  constructor(
    o: MirrorOptions,
    private readonly frame: readonly [number, number, number, number],
    private readonly back: (g: CanvasRenderingContext2D) => void,
  ) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round((frame[2] - frame[0]) * DETAIL);
    canvas.height = Math.round((frame[3] - frame[1]) * DETAIL);
    this.g = canvas.getContext('2d')!;
    this.receding = new RecedingLights(o);
    this.map = new THREE.CanvasTexture(canvas);
    this.map.colorSpace = THREE.SRGBColorSpace;
    this.map.generateMipmaps = false;
    this.map.minFilter = THREE.LinearFilter;
    this.draw();
  }

  /** Moves every light away by `speed` m/s × `dt` s. */
  update(dt: number, speed: number) {
    const meters = speed * dt;
    if (meters <= 0) return;
    this.receding.move(meters);
    this.draw();
  }

  private draw() {
    const { g, frame } = this;
    g.setTransform(DETAIL, 0, 0, DETAIL, -frame[0] * DETAIL, -frame[1] * DETAIL);
    g.globalAlpha = 1;
    this.back(g);
    for (const l of this.receding.lights) {
      const s = this.receding.spot(l);
      g.globalAlpha = s.opacity;
      g.fillStyle = BEFORE_GRADING[l.color] ?? l.color;
      g.beginPath();
      g.ellipse(s.cx, s.cy, s.rx, s.ry, 0, 0, Math.PI * 2);
      g.fill();
    }
    this.map.needsUpdate = true;
  }
}
