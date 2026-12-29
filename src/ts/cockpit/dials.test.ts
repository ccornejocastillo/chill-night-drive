import { describe, expect, it } from 'vitest';
import { dialAngle } from './dials';

describe('dialAngle', () => {
  const dial = { max: 140, from: -120, to: 100 };

  it('goes from one end of the scale to the other', () => {
    expect(dialAngle(dial, 0)).toBe(-120);
    expect(dialAngle(dial, 70)).toBeCloseTo(-10);
    expect(dialAngle(dial, 140)).toBe(100);
  });

  it('stops at the ends', () => {
    expect(dialAngle(dial, -5)).toBe(-120);
    expect(dialAngle(dial, 200)).toBe(100);
  });
});
