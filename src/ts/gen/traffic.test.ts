import { describe, expect, it } from 'vitest';
import { closestOnSegment } from './geom';
import { Network, type Way } from './network';
import { junctionControls } from './traffic';

const main = (name: string, extra: Partial<Way> = {}): Way => ({ name, lanes: 2, width: 8, oneway: false, maxspeed: 50, main: true, rank: 2, sidewalks: 'none', ...extra });

describe('junctionControls', () => {
  it('lights a junction of two main roads', () => {
    const net = new Network();
    net.addLine([[-200, 0], [200, 0]], main('East'));
    net.addLine([[0, -200], [0, 200]], main('North'));
    net.splitCrossings();
    expect(junctionControls(net, () => true).signals.length).toBe(4);
  });

  it('lights an arm that bends near the junction, round the bend, and not one that meets another junction at once', () => {
    const net = new Network();
    net.addLine([[-200, 0], [0, 0], [6, 0], [6, 200]], main('East'));
    net.addLine([[0, -200], [0, 0]], main('North'));
    const { signals, cross } = junctionControls(net, () => true);
    expect(signals.length).toBe(3);
    // 9 m from the junction (half the other street and 5 m), and 1.5 m more for its poles to clear the bend: 6 m east and 4.5 m round it, heading back
    expect(signals).toContainEqual([6, 4.5, -1.571, 8, 0]);
    expect(cross).toContainEqual([6, 1.5, -1.571, 8, 0, 0]);

    net.addLine([[6, 200], [0, 10]], main('West'));
    net.addLine([[0, 10], [0, 0]], main('Lane'));
    net.addLine([[0, 10], [-200, 60]], main('Lane'));
    expect(junctionControls(net, () => true).signals.every(([x, z]) => !(x === 0 && z > 0 && z < 10))).toBe(true);
  });

  it('moves a light and its crossing back where its pole would stand on the other street', () => {
    // two streets at 30°: 9 m from the junction, a pole 5 m aside is on the other one
    const net = new Network();
    const a = Math.PI / 6;
    const ends: [[number, number], [number, number]][] = [[[-200, 0], [200, 0]], [[-200 * Math.cos(a), -200 * Math.sin(a)], [200 * Math.cos(a), 200 * Math.sin(a)]]];
    ends.forEach((line, i) => net.addLine(line, main(`Street ${i}`)));
    net.splitCrossings();
    const { signals, cross } = junctionControls(net, () => true);
    expect(signals.length).toBe(4);
    signals.forEach(([x, z, into, width], i) => {
      for (const side of [1, -1]) {
        const pole: [number, number] = [x - side * Math.sin(into) * (width / 2 + 1), z + side * Math.cos(into) * (width / 2 + 1)];
        for (const [p, q] of ends) expect(closestOnSegment(pole, p, q).d).toBeGreaterThan(4);
      }
      // still 3 m behind its crossing
      expect(Math.hypot(x - cross[i][0], z - cross[i][1])).toBeCloseTo(3, 0);
    });
  });

  it('leaves a roundabout without lights or crossings', () => {
    const net = new Network();
    const ring: [number, number][] = Array.from({ length: 13 }, (_, k) => [25 * Math.cos((-k * Math.PI) / 6), 25 * Math.sin((-k * Math.PI) / 6)]);
    net.addLine(ring, main('Circle', { oneway: true, roundabout: true }));
    net.addLine([[25, 0], [200, 0]], main('East'));
    net.addLine([[0, -25], [0, -200]], main('North'));
    net.addLine([[-25, 0], [-200, 0]], main('West'));
    const { signals, cross } = junctionControls(net, () => true);
    expect(signals).toEqual([]);
    expect(cross).toEqual([]);
  });
});
