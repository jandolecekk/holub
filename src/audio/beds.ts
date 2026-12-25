import { between, mumble, type Voice } from './instruments.ts';

/** Sounds that lie under everything else for a while. */
export interface Hum { gain: GainNode; filter: BiquadFilterNode }

/** Endless filtered noise, silent until its gain is raised. */
export function hum(voice: Voice, frequency: number, q: number): Hum {
  const { context, noise, bend, out } = voice, source = context.createBufferSource(), filter = context.createBiquadFilter(), gain = context.createGain();
  source.buffer = noise; source.loop = true;
  filter.type = 'bandpass'; filter.frequency.value = frequency; filter.Q.value = q; gain.gain.value = 0;
  bend?.connect(filter.detune);
  source.connect(filter).connect(gain).connect(out); source.start();
  return { gain, filter };
}

/** A few seconds of shower, painted straight into a buffer: hundreds of drops cost nothing while they play. The end runs into the start. */
function shower(context: BaseAudioContext): AudioBuffer {
  const rate = context.sampleRate, length = Math.floor(rate * 6), buffer = context.createBuffer(1, length, rate), data = buffer.getChannelData(0);
  for (let i = 0, soft = 0; i < length; i++) data[i] = (soft += (Math.random() * 2 - 1 - soft) * 0.4) * 0.16;
  const drop = (low: number, high: number, fade: number, level: number) => {
    const from = Math.floor(Math.random() * length), turn = between(low, high) * Math.PI * 2 / rate, loud = level * Math.random() ** 2;
    for (let i = 0; i < fade * rate * 6; i++) data[(from + i) % length] += Math.sin(i * turn) * Math.exp(-i / (fade * rate)) * Math.min(1, i / 12) * loud;
  };
  // Stone answers high and short, a stretched umbrella low and round.
  for (let i = 0; i < 260; i++) drop(1700, 4300, between(0.002, 0.005), 0.32);
  for (let i = 0; i < 110; i++) drop(240, 520, between(0.01, 0.02), 0.36);
  return buffer;
}

export class Rain {
  private readonly voice: Voice; private buffer: AudioBuffer | null = null;
  private falling: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  constructor(voice: Voice) { this.voice = voice; }

  set(on: boolean) {
    if (on === (this.falling !== null)) return;
    const { context, out, bend } = this.voice, now = context.currentTime;
    // After three time constants only a twentieth is missing: 1.5 s in, 3 s out.
    if (on) {
      const source = context.createBufferSource(), gain = context.createGain();
      source.buffer = this.buffer ??= shower(context); source.loop = true;
      gain.gain.setValueAtTime(0, now); gain.gain.setTargetAtTime(0.35, now, 0.5);
      // Some browsers cannot bend a buffer; there the low-pass has to do.
      const { detune } = source as { detune?: AudioParam };
      if (bend && detune) { bend.connect(detune); source.addEventListener('ended', () => bend.disconnect(detune), { once: true }); }
      source.connect(gain).connect(out); source.start();
      this.falling = { source, gain };
    } else {
      const { source, gain } = this.falling!;
      gain.gain.setTargetAtTime(0, now, 1); source.stop(now + 7);
      this.falling = null;
    }
  }
}

/** A handful of people who take turns, close enough to hear and too far to understand. */
export class Crowd {
  private readonly voice: Voice; private readonly gain: GainNode; private loud = 0;
  private readonly people = [104, 122, 148, 186, 212].map((pitch) => ({ pitch, next: 0 }));

  constructor(voice: Voice) {
    this.gain = voice.context.createGain(); this.gain.gain.value = 0; this.gain.connect(voice.out);
    this.voice = { ...voice, out: this.gain };
  }

  set(level: number) {
    if (level === this.loud) return;
    this.loud = level;
    this.gain.gain.setTargetAtTime(level, this.voice.context.currentTime, 0.4);
  }

  /** Lets everybody talk until the given moment. Has to be called again and again. */
  fill(until: number) {
    if (this.loud < 0.01) return;
    const now = this.voice.context.currentTime;
    for (const person of this.people) {
      if (person.next < now) person.next = now + Math.random() * 0.4;
      while (person.next < until) {
        const length = between(0.9, 2.6);
        mumble(this.voice, person.next, length, between(0.16, 0.26), person.pitch * between(0.95, 1.05));
        person.next += length + between(0.15, 0.9);
      }
    }
  }
}

/** Steel wheels: a low rumble and the whine of the motor. Goes quiet by itself when nobody reports the ride any more. */
export class Rails {
  private readonly rumble: Hum; private readonly whine: Hum;
  constructor(voice: Voice) { this.rumble = hum(voice, 110, 1.2); this.whine = hum(voice, 340, 14); }

  roll(now: number, seconds: number) {
    for (const [{ gain }, level] of [[this.rumble, 0.2], [this.whine, 0.22]] as const) {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(level, now, 0.4);
      gain.gain.setTargetAtTime(0, now + seconds, 0.4);
    }
  }
}
