import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { reliefTile, toned } from './relief';

describe('reliefTile', () => {
  const n = 256;
  const tile = reliefTile(n);
  const channel = (c: number) => Array.from({ length: n * n }, (_, k) => tile[k * 4 + c]);

  it('averages out to the middle, so the street far away keeps its brightness', () => {
    for (const c of [0, 1, 2]) {
      const values = channel(c);
      expect(Math.abs(values.reduce((a, b) => a + b, 0) / values.length - 128)).toBeLessThan(2);
    }
  });

  it('is uneven, with cracks darker than anything round them', () => {
    const tone = channel(2);
    expect(tone.filter((t) => Math.abs(t - 128) > 20).length / tone.length).toBeGreaterThan(0.2);
    const dark = tone.filter((t) => t < 20).length / tone.length;
    expect(dark).toBeGreaterThan(0.0005);
    expect(dark).toBeLessThan(0.03);
  });

  it('repeats without a seam: the steps across its edges are like those inside', () => {
    const step = (x: number) => {
      let sum = 0;
      for (let y = 0; y < n; y++) sum += Math.abs(tile[(y * n + x) * 4 + 2] - tile[(y * n + ((x + 1) % n)) * 4 + 2]);
      return sum / n;
    };
    const inside = [20, 90, 160, 220].map(step);
    expect(step(n - 1)).toBeLessThan(Math.max(...inside) * 1.4);
  });

  it('is the same at every load', () => {
    expect(reliefTile(64)).toEqual(reliefTile(64));
  });
});

describe('toned', () => {
  const key = (gain: number) => toned(new THREE.MeshLambertMaterial(), gain).customProgramCacheKey();

  it('gives each gain a shader of its own, and the same gain the same one', () => {
    expect(key(0.4)).not.toBe(key(0.5));
    expect(key(0.4)).toBe(key(0.4));
  });
});
