import { GATES, SOUND, TRAINS, type VehicleName, VEHICLES } from '../config';
import type { Engine } from '../drive/engine';
import { bellLoop, engineLoop, trainLoop, windLoop } from './loops';

/** One vehicle's sound: the engine, at two speeds that cross over, through its muffler; and the air and the tires. */
class Voice {
  readonly out: GainNode;
  private readonly layers: { rpm: number; source: AudioBufferSourceNode; gain: GainNode }[];
  private readonly tone: BiquadFilterNode;
  private readonly engine: GainNode;
  private readonly wind: GainNode;
  private readonly air: BiquadFilterNode;

  constructor(
    private readonly context: BaseAudioContext,
    private readonly vehicle: VehicleName,
    wind: AudioBuffer,
  ) {
    const { voice, layers } = SOUND.vehicles[vehicle];
    this.out = context.createGain();
    this.engine = context.createGain();
    this.engine.gain.value = 0;
    this.tone = context.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.Q.value = 0.6;
    this.tone.connect(this.engine).connect(this.out);
    this.layers = layers.map((rpm) => {
      const source = loop(context, bufferOf(context, engineLoop(voice, rpm, context.sampleRate)));
      const gain = context.createGain();
      source.connect(gain).connect(this.tone);
      source.start();
      return { rpm, source, gain };
    });
    this.air = context.createBiquadFilter();
    this.air.type = 'lowpass';
    this.wind = context.createGain();
    this.wind.gain.value = 0;
    const blow = loop(context, wind);
    blow.connect(this.air).connect(this.wind).connect(this.out);
    blow.start();
  }

  update(engine: Engine, speed: number, at = this.context.currentTime) {
    const { muffled, open, idle, pull, wind } = SOUND.vehicles[this.vehicle];
    const to = (p: AudioParam, v: number, slow = 0.03) => p.setTargetAtTime(v, at, slow);
    const [low, high] = this.layers;
    const mix = Math.max(0, Math.min(1, (engine.rpm - low.rpm) / (high.rpm - low.rpm)));
    for (const l of this.layers) to(l.source.playbackRate, Math.max(0.05, engine.rpm / l.rpm), 0.015);
    to(low.gain.gain, Math.cos((mix * Math.PI) / 2));
    to(high.gain.gain, Math.sin((mix * Math.PI) / 2));
    // pulling, it is louder and brighter; coasting, it hums
    const revs = engine.rpm / high.rpm;
    to(this.tone.frequency, muffled + (open - muffled) * Math.min(1, 0.65 * engine.load + 0.35 * revs));
    // (nothing until it turns)
    const turning = Math.min(1, engine.rpm / 500);
    to(this.engine.gain, turning * (idle + (pull - idle) * Math.min(1, 0.7 * engine.load + 0.3 * revs)));
    const fast = Math.min(1.2, Math.abs(speed) / VEHICLES[this.vehicle].handling.topSpeed);
    to(this.wind.gain, wind * fast ** 1.7, 0.12);
    to(this.air.frequency, 220 + 1500 * fast, 0.12);
  }
}

const bufferOf = (context: BaseAudioContext, samples: Float32Array): AudioBuffer => {
  const b = context.createBuffer(1, samples.length, context.sampleRate);
  b.getChannelData(0).set(samples);
  return b;
};

const loop = (context: BaseAudioContext, buffer: AudioBuffer): AudioBufferSourceNode => {
  const s = context.createBufferSource();
  s.buffer = buffer;
  s.loop = true;
  return s;
};

/** What is heard of the world: a level crossing's bell and a train, 0 to 1, and the side the train is on, -1 to 1. */
export interface Around {
  bell: number;
  train: number;
  pan: number;
}

const SILENT: Around = { bell: 0, train: 0, pan: 0 };

/** The vehicles' voices on an audio context, one heard at a time. */
export class EngineMix {
  readonly out: GainNode;
  private readonly voices: Record<VehicleName, Voice>;
  private readonly bell: GainNode;
  private readonly train: GainNode;
  private readonly side: StereoPannerNode;

  constructor(private readonly context: BaseAudioContext) {
    this.out = context.createGain();
    this.out.gain.value = 0;
    const wind = bufferOf(context, windLoop(5, context.sampleRate));
    this.voices = { car: new Voice(context, 'car', wind), motorcycle: new Voice(context, 'motorcycle', wind) };
    for (const v of Object.values(this.voices)) {
      v.out.gain.value = 0;
      v.out.connect(this.out);
    }
    // the level crossings' bell, softened by the air
    this.bell = context.createGain();
    this.bell.gain.value = 0;
    const air = context.createBiquadFilter();
    air.type = 'lowpass';
    air.frequency.value = 2600;
    const ring = loop(context, bufferOf(context, bellLoop(SOUND.bell, context.sampleRate)));
    ring.connect(air).connect(this.bell).connect(this.out);
    ring.start();
    // the train goes by on one side
    this.train = context.createGain();
    this.train.gain.value = 0;
    this.side = context.createStereoPanner();
    const wheels = loop(context, bufferOf(context, trainLoop(SOUND.train, context.sampleRate)));
    wheels.connect(this.train).connect(this.side).connect(this.out);
    wheels.start();
    this.out.connect(context.destination);
  }

  update(vehicle: VehicleName, engine: Engine, speed: number, volume: number, around: Around = SILENT, at = this.context.currentTime) {
    for (const [name, v] of Object.entries(this.voices)) v.out.gain.setTargetAtTime(name === vehicle ? 1 : 0, at, 0.05);
    this.voices[vehicle].update(engine, speed, at);
    const { outside } = SOUND.vehicles[vehicle];
    this.bell.gain.setTargetAtTime(around.bell * GATES.bell.volume * outside, at, 0.15);
    this.train.gain.setTargetAtTime(around.train * TRAINS.sound.volume * outside, at, 0.1);
    this.side.pan.setTargetAtTime(around.pan, at, 0.1);
    this.out.gain.setTargetAtTime(volume, at, 0.08);
  }
}

const KEY = 'chill-night-drive.sound';

/**
 * The game's sound (docs/design.md §5.8). Browsers allow it only after the player has touched the page, so
 * nothing is made until the first key, click or touch. It is silent while the game is paused or its tab is
 * hidden, and the player can turn it off, which is remembered.
 */
export class EngineSound {
  on: boolean;
  private context: AudioContext | null = null;
  private mix: EngineMix | null = null;
  /** Milliseconds, on the page's clock, since when it has been silent; 0 while it is not. */
  private quiet = 0;

  constructor() {
    this.on = stored() !== 'off';
    const wake = () => {
      if (!this.context && typeof AudioContext !== 'undefined') {
        this.context = new AudioContext();
        this.mix = new EngineMix(this.context);
      }
      if (this.context) for (const e of GESTURES) removeEventListener(e, wake, true);
    };
    for (const e of GESTURES) addEventListener(e, wake, true);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void this.context?.suspend();
    });
  }

  toggle() {
    this.on = !this.on;
    try {
      localStorage.setItem(KEY, this.on ? 'on' : 'off');
    } catch {
      // no storage (a private window, blocked cookies): it is not remembered
    }
  }

  /** Every frame, also while the game stands still (`playing` false): then it fades out and stops working. */
  update(now: number, playing: boolean, vehicle: VehicleName, engine: Engine, speed: number, around: Around = SILENT) {
    const { context, mix } = this;
    if (!context || !mix) return;
    const heard = playing && this.on;
    if (heard) {
      this.quiet = 0;
      if (context.state === 'suspended') void context.resume();
    } else {
      this.quiet ||= now;
      // the fade is over: nothing is worked out while nothing is heard
      if (now - this.quiet > 600) {
        if (context.state === 'running') void context.suspend();
        return;
      }
    }
    mix.update(vehicle, engine, speed, heard ? SOUND.volume : 0, around);
  }
}

const GESTURES = ['pointerdown', 'pointerup', 'keydown', 'touchend'] as const;

function stored(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
