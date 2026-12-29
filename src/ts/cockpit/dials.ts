import * as THREE from 'three';

// Pictures for the solid cockpits (docs/design.md §5.5): the gauges' faces and what the mirrors show.

/** A gauge: its scale, the angles of its ends (degrees clockwise from straight up), and how often it has a mark, a long one and a number. */
export interface Dial {
  max: number;
  from: number;
  to: number;
  tick: number;
  long: number;
  label: number;
  /** From here on the marks are red. */
  red?: number;
  /** The size of the numbers, of a face 512 across. */
  size?: number;
}

/** The angle of the value `v` on a dial, degrees clockwise from straight up. */
export const dialAngle = (d: Pick<Dial, 'max' | 'from' | 'to'>, v: number) => d.from + (d.to - d.from) * Math.max(0, Math.min(1, v / d.max));

/** A gauge's face: green marks and numbers on black. */
export function dialTexture(d: Dial): THREE.CanvasTexture {
  const n = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#0d141a';
  g.fillRect(0, 0, n, n);
  g.translate(n / 2, n / 2);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `600 ${d.size ?? 50}px 'Space Grotesk', system-ui, sans-serif`;
  const has = (v: number, every: number) => Math.abs(v / every - Math.round(v / every)) < 1e-6;
  for (let k = 0; k * d.tick <= d.max + 1e-6; k++) {
    const v = k * d.tick;
    const a = (dialAngle(d, v) * Math.PI) / 180;
    const [sin, cos] = [Math.sin(a), Math.cos(a)];
    const long = has(v, d.long);
    const red = d.red !== undefined && v >= d.red;
    g.strokeStyle = red ? '#c23340' : long ? '#49c894' : '#2c7a5c';
    g.lineWidth = long ? 10 : 6;
    g.beginPath();
    g.moveTo(sin * (long ? 194 : 208), -cos * (long ? 194 : 208));
    g.lineTo(sin * 234, -cos * 234);
    g.stroke();
    if (has(v, d.label)) {
      g.fillStyle = '#9fe8d0';
      g.fillText(String(v), sin * 146, -cos * 146);
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/** A night street going away, dim, for a mirror `aspect` times as wide as it is high. */
export function mirrorTexture(aspect = 1): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  const [w, h] = [Math.round(256 * aspect), 256];
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d')!;
  const [m, horizon] = [w / 2, h * 0.52];
  const sky = g.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, '#22344c');
  sky.addColorStop(1, '#4a6380');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, horizon);
  g.fillStyle = '#222d3a';
  g.fillRect(0, horizon, w, h);
  // the blocks on both sides, lower towards the end of the street
  g.fillStyle = '#141d29';
  for (const side of [-1, 1])
    for (const [x, wide, high] of [[0.09, 0.07, 0.12], [0.16, 0.1, 0.2], [0.26, 0.13, 0.3], [0.39, 0.12, 0.42]])
      g.fillRect(m + side * x * w - (side < 0 ? wide * w : 0), horizon - high * h, wide * w, high * h + 2);
  // the road, its lines and the lamps
  g.fillStyle = '#33414f';
  g.beginPath();
  g.moveTo(m - 5, horizon);
  g.lineTo(m + 5, horizon);
  g.lineTo(m + w * 0.34, h);
  g.lineTo(m - w * 0.34, h);
  g.fill();
  g.strokeStyle = '#8fa3b5';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(m, horizon + 6);
  g.lineTo(m - w * 0.03, h);
  g.stroke();
  for (const [x, y, r, color] of [[-0.08, 0.42, 3, '#cfe6ee'], [0.08, 0.41, 3, '#cfe6ee'], [-0.16, 0.32, 5, '#cfe6ee'], [0.17, 0.3, 5, '#cfe6ee'], [-0.022, 0.55, 3.5, '#e8eef2'], [-0.01, 0.55, 3.5, '#e8eef2']] as const) {
    g.fillStyle = color;
    g.beginPath();
    g.arc(m + x * w, y * h, r, 0, Math.PI * 2);
    g.fill();
  }
  // the glass itself: a pale band across
  g.fillStyle = 'rgba(150, 180, 205, 0.07)';
  g.beginPath();
  g.moveTo(w * 0.18, 0);
  g.lineTo(w * 0.36, 0);
  g.lineTo(w * 0.24, h);
  g.lineTo(w * 0.06, h);
  g.fill();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}
