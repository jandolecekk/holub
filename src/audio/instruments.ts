/** Every sound is made here from oscillators and noise. No recordings. */
export interface Voice { context: AudioContext; out: AudioNode; noise: AudioBuffer }

export function makeNoise(context: AudioContext): AudioBuffer {
  const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate), data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

/** A gain that jumps up and fades out. */
function envelope({ context, out }: Voice, at: number, level: number, attack: number, length: number): GainNode {
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(level, at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  gain.connect(out);
  return gain;
}

export function tone(voice: Voice, at: number, from: number, to: number, length: number, level: number, type: OscillatorType = 'sine', attack = 0.005) {
  const osc = voice.context.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + length);
  osc.connect(envelope(voice, at, level, attack, length));
  osc.start(at); osc.stop(at + length + 0.02);
}

export function puff(voice: Voice, at: number, from: number, to: number, length: number, level: number, type: BiquadFilterType = 'lowpass', q = 0.8, attack = 0.005) {
  const source = voice.context.createBufferSource(), filter = voice.context.createBiquadFilter();
  source.buffer = voice.noise;
  filter.type = type; filter.Q.value = q;
  filter.frequency.setValueAtTime(from, at);
  filter.frequency.exponentialRampToValueAtTime(to, at + length);
  source.connect(filter).connect(envelope(voice, at, level, attack, length));
  source.start(at, Math.random()); source.stop(at + length + 0.02);
}

export const wingbeat = (v: Voice, at: number, effort: number) => {
  puff(v, at, 900, 220, 0.13, 0.32 * effort, 'bandpass', 0.7, 0.03);
  puff(v, at + 0.07, 2600, 1400, 0.05, 0.05 * effort, 'highpass');
};

/** Hrú, hrúú, hru: a low whistle with a throaty flutter. */
export function coo(v: Voice, at: number, level = 0.2) {
  let start = at;
  for (const [length, low, high] of [[0.28, 330, 400], [0.62, 370, 480], [0.3, 400, 330]]) {
    const osc = v.context.createOscillator(), flutter = v.context.createOscillator(), depth = v.context.createGain(), throat = v.context.createGain();
    osc.frequency.setValueAtTime(low, start);
    osc.frequency.linearRampToValueAtTime(high, start + length * 0.45);
    osc.frequency.linearRampToValueAtTime(low * 0.94, start + length);
    flutter.frequency.value = 27; depth.gain.value = 0.4; throat.gain.value = 0.6;
    flutter.connect(depth).connect(throat.gain);
    osc.connect(throat).connect(envelope(v, start, level, 0.07, length + 0.08));
    for (const node of [osc, flutter]) { node.start(start); node.stop(start + length + 0.1); }
    start += length + 0.07;
  }
}

export const splat = (v: Voice, at: number, level = 1) => {
  puff(v, at, 2400, 240, 0.16, 0.75 * level);
  puff(v, at + 0.05, 1500, 500, 0.12, 0.28 * level, 'bandpass', 3);
  tone(v, at, 190, 62, 0.13, 0.5 * level);
};

export const release = (v: Voice, at: number) => tone(v, at, 620, 260, 0.12, 0.13, 'triangle');

/** A church bell: its partials do not sit on a harmonic scale. */
export function bell(v: Voice, at: number, pitch = 196, level = 0.3) {
  for (const [ratio, share, length] of [[0.5, 0.5, 5], [1, 1, 4], [1.19, 0.6, 2.8], [1.5, 0.35, 2.2], [2, 0.6, 1.8], [2.74, 0.3, 1], [3.76, 0.18, 0.6]]) {
    tone(v, at, pitch * ratio, pitch * ratio * 0.999, length, level * share * 0.4);
  }
}

export const tick = (v: Voice, at: number) => tone(v, at, 1500, 1200, 0.04, 0.1, 'square');

export function peck(v: Voice, at: number) {
  for (let i = 0; i < 3; i++) puff(v, at + i * 0.09, 3200, 1800, 0.035, 0.35, 'bandpass', 4);
  tone(v, at + 0.3, 420, 640, 0.13, 0.13);
}

/** A short answer from whatever was hit. */
export const reactions = {
  tram: (v: Voice, at: number) => { for (const i of [0, 1, 2]) for (const p of [1180, 2790]) tone(v, at + i * 0.16, p, p, 0.35, 0.11); },
  car: (v: Voice, at: number) => { for (let i = 0; i < 4; i++) { tone(v, at + i * 0.3, 880, 870, 0.14, 0.07, 'square'); tone(v, at + i * 0.3 + 0.15, 660, 655, 0.14, 0.07, 'square'); } },
  statue: (v: Voice, at: number) => { tone(v, at, 940, 930, 0.7, 0.13); tone(v, at, 1510, 1500, 0.4, 0.08); },
  tourist: (v: Voice, at: number) => { tone(v, at, 330, 560, 0.16, 0.13, 'triangle', 0.03); tone(v, at + 0.17, 540, 250, 0.32, 0.13, 'triangle', 0.03); },
  terrace: (v: Voice, at: number) => { for (const [i, p] of [[0, 2300], [0.06, 3100], [0.15, 2700]]) tone(v, at + i, p, p, 0.3, 0.07); },
  wedding: (v: Voice, at: number) => { for (const [i, p] of [[0, 392], [0.2, 392], [0.32, 392], [0.44, 523]]) tone(v, at + i, p, p, 0.28, 0.14, 'triangle', 0.02); },
};
