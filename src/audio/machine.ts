import type { Options } from '../game/options.ts';
import { Crowd, hum, Rails, Rain, type Hum } from './beds.ts';
import { makeNoise, type Voice } from './instruments.ts';
import { Budget } from './limits.ts';
import { Organ } from './organ.ts';
import { SHOTS, type ShotName } from './shots.ts';

/** Each has its own volume. */
export const CHANNELS = ['music', 'city', 'pigeon', 'voices'] as const;
export type Channel = (typeof CHANNELS)[number];
export type Mix = Pick<Options, 'volume' | 'muted' | 'muteHidden' | Channel>;

/** All nodes that stay. Works on any context, so bench/audio-check.ts can measure exactly what the game plays. */
export interface Machine {
  context: BaseAudioContext; master: GainNode; world: GainNode; veil: BiquadFilterNode; bend: ConstantSourceNode;
  far: Record<Channel, Voice>; near: Record<Channel, Voice>;
  organ: Organ; rain: Rain; crowd: Crowd; rails: Rails; wind: Hum; street: Hum;
}

/** Ears hear in steps, so the slider is squared. */
export const loudness = (share: number) => share * share;
export const masterLevel = (mix: Mix) => (mix.muted ? 0 : loudness(mix.volume));

/** Hz of the low-pass over the world: wide open, and in slow motion. */
const OPEN = 20000, VEILED = 900;

export function buildMachine(context: BaseAudioContext, mix: Mix): Machine {
  const master = context.createGain(), world = context.createGain(), veil = context.createBiquadFilter(), limiter = context.createDynamicsCompressor(), bend = context.createConstantSource();
  master.gain.value = masterLevel(mix);
  veil.type = 'lowpass'; veil.frequency.value = OPEN; veil.Q.value = -3;
  bend.offset.value = 0; bend.start();
  world.connect(veil).connect(master); master.connect(limiter); ceiling(context, limiter).connect(context.destination);
  const noise = makeNoise(context), budget = new Budget();
  const voices = (to: AudioNode) => Object.fromEntries(CHANNELS.map((channel) => {
    const out = context.createGain();
    out.gain.value = loudness(mix[channel]); out.connect(to);
    // Slow motion must not put the organ out of tune.
    return [channel, { context, out, noise, budget, bend: channel === 'music' ? null : bend, pitch: 1, level: 1 }];
  })) as unknown as Record<Channel, Voice>;
  const far = voices(world), near = voices(master);
  return {
    context, master, world, veil, bend, far, near, organ: new Organ(near.music),
    rain: new Rain(far.city), crowd: new Crowd(far.voices), rails: new Rails(far.city), wind: hum(far.city, 400, 0.6), street: hum(far.city, 190, 0.5),
  };
}

/** The limiter lets the first milliseconds of a bang through. This leaves everything under 0.7 alone and bends the rest so it never reaches 0.94. */
function ceiling(context: BaseAudioContext, from: AudioNode): AudioNode {
  const REACH = 4, KNEE = 0.7, ROOM = 0.24, inward = context.createGain(), shaper = context.createWaveShaper(), curve = new Float32Array(8001);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / 4000 - 1) * REACH, size = Math.abs(x);
    curve[i] = size < KNEE ? x : Math.sign(x) * (KNEE + ROOM * Math.tanh((size - KNEE) / ROOM));
  }
  inward.gain.value = 1 / REACH; shaper.curve = curve;
  return from.connect(inward).connect(shaper);
}

export function strike({ far, near }: Pick<Machine, 'far' | 'near'>, name: ShotName, at: number, amount = 1) {
  const { place, channel, steady, make } = SHOTS[name], voice = { far, near }[place][channel];
  make(steady ? voice : { ...voice, pitch: vary(), level: vary() }, at, amount);
}
const vary = () => 0.96 + Math.random() * 0.08;

/** `rush` is the speed, `low` how close the street is, both 0 to 1. */
export function blow({ wind, street }: Machine, now: number, rush: number, low: number, perched: boolean) {
  wind.gain.gain.setTargetAtTime(perched ? 0.015 : 0.03 + rush * rush * 0.12, now, 0.15);
  wind.filter.frequency.setTargetAtTime(260 + rush * 1500, now, 0.15);
  street.gain.gain.setTargetAtTime(0.025 + low * low * 0.13, now, 0.4);
}

/** At a quarter of the speed everything sounds an octave lower. A true tape would give two, and little would be left to hear. */
export function slowDown({ bend, veil }: Machine, now: number, rate: number) {
  const depth = Math.min(1, -Math.log2(Math.min(1, Math.max(0.05, rate))) / 2);
  bend.offset.setTargetAtTime(depth ? -1200 * depth : 0, now, 0.12);
  veil.frequency.setTargetAtTime(OPEN * (VEILED / OPEN) ** depth, now, 0.12);
}
