import { describe, expect, it } from 'vitest';
import { Network, type Way } from './network';
import { junctionControls } from './traffic';

const main = (name: string, extra: Partial<Way> = {}): Way => ({ name, lanes: 2, width: 8, oneway: false, maxspeed: 50, main: true, rank: 2, sidewalks: 'none', ...extra });

describe('junctionControls', () => {
  it('lights a junction of two main roads', () => {
    const net = new Network();
    net.addLine([[-200, 0], [200, 0]], main('East'));
    net.addLine([[0, -200], [0, 200]], main('North'));
    net.splitCrossings();
    expect(junctionControls(net, () => true).signals.length).toBeGreaterThan(0);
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
