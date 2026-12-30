import type { BellVoice, EngineVoice, TrainVoice } from '../config';
import { seeded } from '../props/random';

// The sounds the game is made of, worked out at load instead of played from files (docs/design.md §5.8).
// Plain arithmetic on arrays, so it is tested on its own.

/** Degrees of crank to a whole cycle of a four-stroke engine. */
const CYCLE = 720;

/**
 * A loop of an engine turning at `rpm`: a burst of the exhaust for each firing, none quite like the last,
 * ringing at the pipe's own notes. The loop is a whole number of cycles, so it has no seam.
 */
export function engineLoop(voice: EngineVoice, rpm: number, rate: number, cycles = 28): Float32Array {
  const random = seeded(voice.fires.length * 1000 + Math.round(rpm));
  const n = Math.round((cycles * 120 * rate) / rpm);
  const out = new Float32Array(n);
  const tail = Math.round(rate * 0.09);
  for (let c = 0; c < cycles; c++)
    voice.fires.forEach((degrees, k) => {
      const at = ((c + degrees / CYCLE) / cycles) * n + (random() - 0.5) * voice.uneven * rate * 0.0012;
      const strong = voice.cylinders[k % voice.cylinders.length] * (1 + (random() - 0.5) * voice.uneven);
      const first = Math.ceil(at);
      let rough = 0;
      for (let i = 0; i < tail; i++) {
        const t = (first + i - at) / rate;
        // it opens in under a millisecond, and dies away
        const open = 1 - Math.exp(-t / 0.0007);
        let s = 0;
        for (const [hz, fade, gain] of voice.pipe) s += gain * Math.exp(-t / fade) * Math.sin(2 * Math.PI * hz * t);
        // the hiss of the gas, mostly low
        rough += (random() * 2 - 1 - rough) * 0.35;
        s += voice.hiss * rough * Math.exp(-t / 0.011);
        out[(((first + i) % n) + n) % n] += strong * open * s;
      }
    });
  return leveled(out, 1.3);
}

/** Noise with more lows than highs, `seconds` long, its ends joined: the wind and the tires. */
export function windLoop(seconds: number, rate: number): Float32Array {
  const random = seeded(77);
  const n = Math.round(seconds * rate);
  const over = Math.round(rate * 0.25);
  const raw = new Float32Array(n + over);
  let slow = 0;
  for (let i = 0; i < raw.length; i++) {
    slow = slow * 0.985 + (random() * 2 - 1) * 0.12;
    raw[i] = slow + (random() * 2 - 1) * 0.06;
  }
  // the end fades into what came before the start
  const out = raw.slice(over);
  for (let i = 0; i < over; i++) {
    const k = i / over;
    out[n - over + i] = out[n - over + i] * Math.sqrt(1 - k) + raw[i] * Math.sqrt(k);
  }
  return leveled(out, 1);
}

/** A level crossing's bell: `strikes` of them, one every `every` s, each dying away over the next ones. The loop has no seam. */
export function bellLoop(voice: BellVoice, rate: number): Float32Array {
  const { every, strikes, notes } = voice;
  const n = Math.round(every * strikes * rate);
  const out = new Float32Array(n);
  const tail = Math.min(n, Math.round(rate * 1.2));
  for (let k = 0; k < strikes; k++) {
    const first = Math.round((k * n) / strikes);
    for (let i = 0; i < tail; i++) {
      const t = i / rate;
      let s = 0;
      for (const [hz, fade, gain] of notes) s += gain * Math.exp(-t / fade) * Math.sin(2 * Math.PI * hz * t);
      // struck by a felt hammer, not a hard one
      out[(first + i) % n] += (1 - Math.exp(-t / 0.002)) * s;
    }
  }
  return leveled(out, 0.6);
}

/** A train going by, one car's length of it over and over: the rumble of its wheels, and each pair of them over a joint of the rails. */
export function trainLoop(voice: TrainVoice, rate: number): Float32Array {
  const { cars, beat, joints, rumble, knock } = voice;
  const n = Math.round(cars * beat * rate);
  const out = windLoop(n / rate, rate).slice(0, n);
  const random = seeded(5);
  for (let i = 0; i < n; i++) out[i] *= rumble;
  const tail = Math.round(rate * 0.22);
  for (let c = 0; c < cars; c++)
    for (const [at, strong] of joints) {
      const first = Math.round((c * beat + at) * rate);
      let rough = 0;
      for (let i = 0; i < tail; i++) {
        const t = i / rate;
        rough += (random() * 2 - 1 - rough) * 0.3;
        let s = rough * Math.exp(-t / 0.02) * 0.9;
        for (const [hz, fade, gain] of knock) s += gain * Math.exp(-t / fade) * Math.sin(2 * Math.PI * hz * t);
        out[(first + i) % n] += strong * (1 - Math.exp(-t / 0.0015)) * s;
      }
    }
  return leveled(out, 1);
}

/** Centered, rounded off (`drive`: how hard) and as loud as every other loop. */
function leveled(a: Float32Array, drive: number): Float32Array {
  const mean = a.reduce((sum, v) => sum + v, 0) / a.length;
  const rms = Math.sqrt(a.reduce((sum, v) => sum + (v - mean) ** 2, 0) / a.length) || 1;
  const shaped = a.map((v) => Math.tanh(((v - mean) / rms) * 0.5 * drive));
  const loud = Math.sqrt(shaped.reduce((sum, v) => sum + v * v, 0) / a.length) || 1;
  return shaped.map((v) => (v / loud) * 0.25);
}
