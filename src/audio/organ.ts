import type { Voice } from './instruments.ts';

/** A barrel organ waltz for the title screen, written for this game. Notes are [MIDI pitch, beats]. */
const TUNE: [number, number][][] = [
  [[74, 1], [77, 1], [81, 1]], [[82, 0.5], [81, 0.5], [77, 2]], [[79, 1], [82, 1], [86, 1]], [[85, 1], [81, 1], [76, 1]],
  [[77, 1.5], [76, 0.5], [74, 1]], [[77, 1], [74, 1], [70, 1]], [[73, 1], [76, 1], [79, 1]], [[77, 0.5], [76, 0.5], [74, 2]],
  [[81, 1], [84, 1], [81, 1]], [[79, 1], [76, 1], [72, 1]], [[77, 1], [81, 1], [84, 1]], [[85, 2], [81, 1]],
  [[82, 1], [79, 1], [74, 1]], [[81, 1], [77, 1], [74, 1]], [[76, 1], [73, 1], [76, 1]], [[74, 3]],
];
const CHORDS = { Dm: [50, 62, 65, 69], Gm: [43, 62, 67, 70], A: [45, 61, 64, 67], Bb: [46, 62, 65, 70], F: [41, 60, 65, 69], C: [48, 60, 64, 67] };
const HARMONY: (keyof typeof CHORDS)[] = ['Dm', 'Dm', 'Gm', 'A', 'Dm', 'Bb', 'A', 'Dm', 'F', 'C', 'F', 'A', 'Gm', 'Dm', 'A', 'Dm'];
const BEAT = 60 / 126, AHEAD = 0.5;

export class Organ {
  private readonly voice: Voice; private readonly pipe: PeriodicWave;
  private timer = 0; private bar = 0; private next = 0;
  private gain: GainNode | null = null;

  constructor(voice: Voice) {
    this.voice = voice;
    this.pipe = voice.context.createPeriodicWave(new Float32Array(8), new Float32Array([0, 1, 0.45, 0.3, 0.12, 0.14, 0.05, 0.04]));
  }

  play() {
    if (this.timer) return;
    const { context, out } = this.voice;
    this.gain = context.createGain(); this.gain.gain.value = 0.5; this.gain.connect(out);
    this.bar = 0; this.next = context.currentTime + 0.15;
    this.timer = window.setInterval(() => this.schedule(), 120);
  }

  stop() {
    if (!this.timer) return;
    clearInterval(this.timer); this.timer = 0;
    const { gain } = this, now = this.voice.context.currentTime;
    gain!.gain.setTargetAtTime(0, now, 0.25);
    setTimeout(() => gain!.disconnect(), 1500);
  }

  private schedule() {
    const now = this.voice.context.currentTime;
    if (this.next < now) this.next = now + 0.1; // the tab was asleep
    for (; this.next < now + AHEAD; this.next += BEAT * 3, this.bar = (this.bar + 1) % TUNE.length) {
      let beat = 0;
      for (const [pitch, length] of TUNE[this.bar]) { this.note(pitch, this.next + beat * BEAT, length * BEAT * 0.9, 0.11); beat += length; }
      const [bass, ...chord] = CHORDS[HARMONY[this.bar]];
      this.note(bass, this.next, BEAT * 0.8, 0.13);
      for (const at of [1, 2]) for (const pitch of chord) this.note(pitch, this.next + at * BEAT, BEAT * 0.4, 0.028);
    }
  }

  private note(pitch: number, at: number, length: number, level: number) {
    const { context } = this.voice, gain = context.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + 0.025);
    gain.gain.setValueAtTime(level, at + length);
    gain.gain.linearRampToValueAtTime(0, at + length + 0.06);
    gain.connect(this.gain!);
    // Two pipes slightly apart give the fairground wobble.
    for (const cents of [-6, 7]) {
      const osc = context.createOscillator();
      osc.setPeriodicWave(this.pipe);
      osc.frequency.value = 440 * 2 ** ((pitch - 69) / 12); osc.detune.value = cents;
      osc.connect(gain); osc.start(at); osc.stop(at + length + 0.08);
    }
  }
}
