import type { Budget } from './limits.ts';

/** Every sound is made here from oscillators and noise. No recordings. */
export interface Voice {
  context: BaseAudioContext; out: AudioNode; noise: AudioBuffer; budget: Budget;
  /** Pitch in cents that slow motion moves. Music has none. */
  bend: ConstantSourceNode | null;
  /** Both near 1, a little different for every sound. */
  pitch: number; level: number;
}

export function makeNoise(context: BaseAudioContext): AudioBuffer {
  const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate), data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

export const between = (low: number, high: number) => low + Math.random() * (high - low);
const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];

/** Lets slow motion bend a sound that is already playing. The link is cut at the end, or a long flight would collect thousands. */
function bends({ bend }: Voice, source: AudioScheduledSourceNode, ...params: AudioParam[]) {
  if (!bend) return;
  for (const param of params) bend.connect(param);
  source.addEventListener('ended', () => { for (const param of params) bend.disconnect(param); }, { once: true });
}

/** A gain that jumps up and fades out. */
function envelope({ context, out, level: share }: Voice, at: number, level: number, attack: number, length: number): GainNode {
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(level * share, at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  gain.connect(out);
  return gain;
}

export function tone(voice: Voice, at: number, from: number, to: number, length: number, level: number, type: OscillatorType = 'sine', attack = 0.005) {
  const { context, budget, pitch } = voice;
  if (!budget.take(at, at + length, level, context.currentTime)) return;
  const osc = context.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from * pitch, at);
  osc.frequency.exponentialRampToValueAtTime(to * pitch, at + length);
  bends(voice, osc, osc.detune);
  osc.connect(envelope(voice, at, level, attack, length));
  osc.start(at); osc.stop(at + length + 0.02);
}

export function puff(voice: Voice, at: number, from: number, to: number, length: number, level: number, type: BiquadFilterType = 'lowpass', q = 0.8, attack = 0.005) {
  const source = voice.context.createBufferSource(), filter = voice.context.createBiquadFilter();
  // Thunder is longer than the noise.
  source.buffer = voice.noise; source.loop = true;
  filter.type = type; filter.Q.value = q;
  filter.frequency.setValueAtTime(from * voice.pitch, at);
  filter.frequency.exponentialRampToValueAtTime(to * voice.pitch, at + length);
  bends(voice, source, filter.detune);
  source.connect(filter).connect(envelope(voice, at, level, attack, length));
  source.start(at, Math.random()); source.stop(at + length + 0.02);
}

export const wingbeat = (v: Voice, at: number, effort: number) => {
  puff(v, at, 900, 220, 0.13, 0.32 * effort, 'bandpass', 0.7, 0.03);
  puff(v, at + 0.07, 2600, 1400, 0.05, 0.05 * effort, 'highpass');
};

/** Many wings at once: thick at first, then the last ones to leave. */
export function flock(v: Voice, at: number, near: number) {
  for (let i = 0; i < 26; i++) {
    const start = at + Math.random() ** 1.7 * 1.3, high = between(700, 1500);
    puff(v, start, high, high * 0.3, between(0.07, 0.13), between(0.12, 0.3) * near, 'bandpass', 0.8, 0.02);
  }
  puff(v, at, 1800, 500, 1.1, 0.09 * near, 'bandpass', 0.5, 0.08);
}

/** Hrú, hrúú, hru: a low whistle with a throaty flutter. */
export function coo(v: Voice, at: number, level = 0.2) {
  let start = at;
  for (const [length, low, high] of [[0.28, 330, 400], [0.62, 370, 480], [0.3, 400, 330]]) {
    const { context, budget, pitch } = v;
    if (!budget.take(start, start + length, level, context.currentTime, 2)) return;
    const osc = context.createOscillator(), flutter = context.createOscillator(), depth = context.createGain(), throat = context.createGain();
    osc.frequency.setValueAtTime(low * pitch, start);
    osc.frequency.linearRampToValueAtTime(high * pitch, start + length * 0.45);
    osc.frequency.linearRampToValueAtTime(low * 0.94 * pitch, start + length);
    flutter.frequency.value = 27; depth.gain.value = 0.4; throat.gain.value = 0.6;
    bends(v, osc, osc.detune, flutter.detune);
    flutter.connect(depth).connect(throat.gain);
    osc.connect(throat).connect(envelope(v, start, level, 0.07, length + 0.08));
    for (const node of [osc, flutter]) { node.start(start); node.stop(start + length + 0.1); }
    start += length + 0.07;
  }
}

export const splat = (v: Voice, at: number, level = 1) => {
  puff(v, at, 2400, 240, 0.16, 0.33 * level);
  puff(v, at + 0.05, 1500, 500, 0.12, 0.14 * level, 'bandpass', 3);
  tone(v, at, 190, 62, 0.13, 0.22 * level);
};

export const release = (v: Voice, at: number) => tone(v, at, 620, 260, 0.12, 0.13, 'triangle');

/** A church bell: its partials do not sit on a harmonic scale. */
export function bell(v: Voice, at: number, pitch = 196, level = 0.3) {
  for (const [ratio, share, length] of [[0.5, 0.5, 5], [1, 1, 4], [1.19, 0.6, 2.8], [1.5, 0.35, 2.2], [2, 0.6, 1.8], [2.74, 0.3, 1], [3.76, 0.18, 0.6]]) {
    tone(v, at, pitch * ratio, pitch * ratio * 0.999, length, level * share * 0.4);
  }
}

/** The gong under the floor of a tram. */
function gong(v: Voice, at: number, pitch: number, level: number) {
  for (const [ratio, share, length] of [[1, 1, 1.1], [2.76, 0.4, 0.45], [5.4, 0.2, 0.1]]) tone(v, at, pitch * ratio, pitch * ratio * 0.998, length, level * share, 'sine', 0.002);
}
export const tramBell = (v: Voice, at: number) => { for (const [i, pitch] of [[0, 1175], [0.19, 932], [0.52, 1175], [0.71, 932]]) gong(v, at + i, pitch, 0.13); };
export const goodbye = (v: Voice, at: number) => gong(v, at, 1175, 0.15);

/** Two axles over a gap in the rail. */
export const joint = (v: Voice, at: number) => {
  for (const [i, share] of [[0, 1], [0.13, 0.75]]) {
    puff(v, at + i, 420, 130, 0.09, 0.4 * share, 'lowpass', 1);
    puff(v, at + i, 1900, 1200, 0.03, 0.07 * share, 'bandpass', 2);
  }
};

export const tick = (v: Voice, at: number) => tone(v, at, 1500, 1200, 0.04, 0.1, 'square');

export function peck(v: Voice, at: number) {
  for (let i = 0; i < 3; i++) puff(v, at + i * 0.09, 3200, 1800, 0.035, 0.35, 'bandpass', 4);
  tone(v, at + 0.3, 420, 640, 0.13, 0.13);
}

export const rustle = (v: Voice, at: number) => {
  for (let i = 0, start = at; i < 6; i++, start += between(0.03, 0.09)) puff(v, start, between(2600, 4800), between(1800, 3000), between(0.04, 0.1), between(0.1, 0.24), 'bandpass', 1.2, 0.012);
};

/** Cloth pulled tight, one umbrella after another. */
export function umbrellas(v: Voice, at: number, near: number) {
  for (let i = 0; i < 12; i++) {
    const start = at + i * 0.085 + Math.random() * 0.06, share = near * between(0.6, 1), low = between(150, 230);
    puff(v, start, between(700, 1100), 220, 0.1, 0.36 * share, 'lowpass', 1);
    tone(v, start, low, low * 0.6, 0.08, 0.16 * share);
  }
}

/** First two resonances of a mouth, in Hz. */
const VOWELS = [[320, 900], [430, 1150], [560, 1350], [640, 1150], [480, 1650], [360, 1850]] as const;

/** Somebody talks, too far away for words: a buzz through a mouth that keeps changing shape. */
export function mumble(v: Voice, at: number, length: number, level: number, pitch: number) {
  const { context, budget } = v;
  if (!budget.take(at, at + length, level, context.currentTime)) return;
  const osc = context.createOscillator(), mouth = context.createGain(), low = context.createBiquadFilter(), high = context.createBiquadFilter(), soft = context.createGain();
  osc.type = 'sawtooth'; soft.gain.value = 0.3;
  osc.frequency.setValueAtTime(pitch * v.pitch, at);
  low.type = high.type = 'bandpass'; low.Q.value = 4; high.Q.value = 7;
  mouth.gain.setValueAtTime(0, at);
  const end = at + length - 0.1;
  for (let start = at; start < end;) {
    const syllable = Math.min(between(0.13, 0.28), end + 0.1 - start), [first, second] = pick(VOWELS);
    // The voice sinks towards the end of a sentence.
    osc.frequency.setTargetAtTime(pitch * v.pitch * (between(0.94, 1.14) - 0.12 * (start - at) / length), start, 0.06);
    low.frequency.setTargetAtTime(first, start, 0.04); high.frequency.setTargetAtTime(second, start, 0.04);
    mouth.gain.linearRampToValueAtTime(level * v.level * between(0.5, 1), start + syllable * 0.35);
    mouth.gain.linearRampToValueAtTime(level * v.level * 0.08, start + syllable);
    start += syllable;
  }
  mouth.gain.linearRampToValueAtTime(0, at + length + 0.05);
  bends(v, osc, osc.detune, low.detune, high.detune);
  osc.connect(low).connect(mouth); osc.connect(high).connect(soft).connect(mouth); mouth.connect(v.out);
  osc.start(at); osc.stop(at + length + 0.08);
}

/** Three alarms, about three seconds each: two notes in turn, a rising whoop, and the horn. [pitch, glides to, sounds for, comes every, times] */
const ALARMS: [number, number, number, number, number][][] = [
  [[740, 740, 0.24, 0.5, 6], [587, 587, 0.24, 0.5, 6]],
  [[430, 860, 0.4, 0.5, 6]],
  [[392, 390, 0.3, 0.55, 6], [494, 492, 0.3, 0.55, 6]],
];

export function alarm(v: Voice, at: number, near: number, kind = Math.floor(Math.random() * ALARMS.length)) {
  const { context } = v, dull = context.createBiquadFilter(), away = context.createGain();
  dull.frequency.value = 1700;
  // The pigeon flies on, so the car falls behind while it still howls.
  away.gain.setValueAtTime(near, at); away.gain.linearRampToValueAtTime(near * 0.4, at + 3.1);
  dull.connect(away).connect(v.out);
  const from = { ...v, out: dull };
  ALARMS[kind].forEach(([pitch, to, length, every, times], part) => {
    for (let i = 0; i < times; i++) howl(from, at + i * every + (kind === 0 ? part * 0.25 : 0), pitch, to, length);
  });
}

/** Holds its level until the end; `tone` would ping. */
function howl(v: Voice, at: number, from: number, to: number, length: number) {
  const { context, budget, pitch, level } = v;
  if (!budget.take(at, at + length, 0.1, context.currentTime)) return;
  const osc = context.createOscillator(), gain = context.createGain();
  osc.type = 'square';
  osc.frequency.setValueAtTime(from * pitch, at); osc.frequency.exponentialRampToValueAtTime(to * pitch, at + length);
  gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(0.1 * level, at + 0.015);
  gain.gain.setValueAtTime(0.1 * level, at + length - 0.03); gain.gain.linearRampToValueAtTime(0, at + length);
  bends(v, osc, osc.detune);
  osc.connect(gain).connect(v.out); osc.start(at); osc.stop(at + length + 0.02);
}

/** Bells across the river and the first notes of the march. */
export function weddingBells(v: Voice, at: number) {
  for (const [i, pitch] of [[0, 392], [0.55, 494], [1.1, 440], [1.65, 587]]) {
    for (const [ratio, share, length] of [[0.5, 0.4, 1.8], [1, 1, 2], [1.19, 0.4, 1.2], [2, 0.5, 0.9]]) tone(v, at + i, pitch * ratio, pitch * ratio * 0.999, length, 0.09 * share);
  }
}
export const weddingMarch = (v: Voice, at: number) => { for (const [i, pitch, length] of [[0, 392, 0.4], [0.45, 523, 0.3], [0.72, 523, 0.14], [0.88, 523, 0.9]]) tone(v, at + i, pitch, pitch, length, 0.13, 'triangle', 0.025); };

/** The pea in a guide's whistle makes it tremble. */
export function whistle(v: Voice, at: number) {
  for (const [i, length] of [[0, 0.16], [0.26, 0.42]]) {
    const { context, budget, pitch } = v, start = at + i;
    if (!budget.take(start, start + length, 0.1, context.currentTime, 2)) return;
    const osc = context.createOscillator(), pea = context.createOscillator(), depth = context.createGain();
    osc.frequency.value = 1950 * pitch; pea.frequency.value = 34; depth.gain.value = 90;
    pea.connect(depth).connect(osc.frequency);
    bends(v, osc, osc.detune);
    osc.connect(envelope(v, start, 0.1, 0.02, length));
    for (const node of [osc, pea]) { node.start(start); node.stop(start + length + 0.02); }
  }
}
export const tourMurmur = (v: Voice, at: number) => { for (const [i, pitch, length] of [[0.7, 118, 1.8], [0.9, 205, 1.4], [1.5, 165, 1.6], [2, 135, 1.3]]) mumble(v, at + i, length, 0.3, pitch); };

/** Far thunder has lost its crack: only the roll is left. */
export function thunder(v: Voice, at: number) {
  for (const [i, length, level] of [[0, 1.6, 0.5], [0.5, 2.6, 0.7], [1.7, 2.8, 0.45]]) puff(v, at + i * between(0.8, 1.2), 190, 60, length, level, 'lowpass', 0.7, between(0.15, 0.4));
}

/** A short answer from whatever was hit, never quite the same twice. */
export const reactions = {
  tram: (v: Voice, at: number) => { const every = between(0.13, 0.19), times = pick([2, 3, 3, 4]); for (let i = 0; i < times; i++) for (const p of [1180, 2790]) tone(v, at + i * every, p, p, 0.35, 0.11); },
  car: alarm,
  statue: (v: Voice, at: number) => { tone(v, at, 940, 930, between(0.55, 0.85), 0.13); tone(v, at, 940 * between(1.55, 1.66), 1500, between(0.3, 0.5), 0.08); },
  tourist: (v: Voice, at: number) => {
    const person = pick([0.8, 1, 1.25]), top = between(500, 600) * person, turn = between(0.13, 0.2);
    tone(v, at, 330 * person, top, turn, 0.13, 'triangle', 0.03); tone(v, at + turn, top * 0.97, 250 * person, between(0.26, 0.4), 0.13, 'triangle', 0.03);
  },
  terrace: (v: Voice, at: number) => { for (const i of [0, between(0.04, 0.08), between(0.12, 0.18), between(0.22, 0.3)]) { const p = between(2100, 3200); tone(v, at + i, p, p, 0.3, 0.07); } },
  wedding: (v: Voice, at: number) => { const last = pick([523, 523, 494, 587]); for (const [i, p] of [[0, 392], [0.2, 392], [0.32, 392], [0.44, last]]) tone(v, at + i, p, p, 0.28, 0.14, 'triangle', 0.02); },
};
