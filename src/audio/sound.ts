import type { StreetSurprise, TargetKind } from '../game/events.ts';
import type { Flight } from '../pigeon/flight.ts';
import { Gate } from './limits.ts';
import { blow, buildMachine, CHANNELS, loudness, masterLevel, slowDown, strike, type Machine, type Mix } from './machine.ts';
import type { ShotName } from './shots.ts';

export type Scene = 'title' | 'flying' | 'paused' | 'over';
interface Spot { x: number; y: number; z: number }

const SURPRISES: Record<StreetSurprise, ShotName[]> = { wedding: ['weddingBells', 'weddingMarch'], tour: ['whistle', 'tourMurmur'], shower: ['thunder'] };

/** All game sound. Silent and free until the first click or key press. */
export class Sound {
  private machine: Machine | null = null; private context: AudioContext | null = null;
  private scene: Scene = 'title';
  private mix: Mix = { volume: 1, muted: false, muteHidden: true, music: 1, city: 1, pigeon: 1, voices: 1 };
  private readonly gate = new Gate();
  private beats = 0; private nextMix = 0; private nextCoo = 0; private nextStreet = 0;
  // Remembered, so they are right even when the first click comes later.
  private raining = false; private people = 0; private rate = 1;
  private bells: number[] = [];

  constructor() {
    // Browsers ignore some keys, Escape for one, and Firefox lets sound start with `click` but not yet with `pointerup`.
    // An iPhone stops it again for every phone call. So any touch of the controls wakes it, for as long as the page is open.
    const wake = () => {
      this.start();
      if (this.context && this.context.state !== 'running') this.context.resume().catch(() => {});
    };
    for (const type of ['pointerup', 'click', 'keydown']) addEventListener(type, wake, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.mix.muteHidden) void this.context?.suspend(); else void this.context?.resume();
    });
  }

  setMix(mix: Mix) {
    this.mix = mix;
    const { machine } = this;
    if (!machine) return;
    const now = machine.context.currentTime;
    machine.master.gain.setTargetAtTime(masterLevel(mix), now, 0.03);
    for (const channel of CHANNELS) for (const { out } of [machine.far[channel], machine.near[channel]]) (out as GainNode).gain.setTargetAtTime(loudness(mix[channel]), now, 0.03);
  }

  enter(scene: Scene) {
    this.scene = scene;
    this.bells.forEach(clearTimeout); this.bells = [];
    if (scene === 'title' || scene === 'over') this.slow(1);
    const { machine } = this;
    if (!machine) return;
    machine.world.gain.setTargetAtTime({ title: 0.35, flying: 1, paused: 0.08, over: 0.3 }[scene], machine.context.currentTime, 0.2);
    if (scene === 'title') machine.organ.play(); else machine.organ.stop();
  }

  /** Nine o'clock: the round is over. */
  strikeNine() {
    for (let i = 0; i < 9; i++) this.bells.push(window.setTimeout(() => this.play('nine'), i * 1250));
  }

  /** `wings.beats` counts the beats the player has seen, so ear and eye agree. */
  update(f: Flight, height: number, wings: { beats: number; strength: number }) {
    const beat = wings.beats > this.beats, { machine } = this;
    this.beats = wings.beats;
    if (!machine || this.scene === 'paused') return;
    if (beat) this.play('wing', Math.min(1, wings.strength));
    const now = machine.context.currentTime;
    if (now < this.nextMix) return;
    this.nextMix = now + 0.1;
    const low = Math.max(0, 1 - height / 90);
    blow(machine, now, Math.min(1, f.speed / 42), low, f.perched);
    machine.crowd.set(this.people); machine.crowd.fill(now + 0.5);
    if (f.perched && now > this.nextCoo) { this.nextCoo = now + 3 + Math.random() * 4; this.play('rest'); }
    if (now > this.nextStreet) {
      this.nextStreet = now + 5 + Math.random() * 9;
      const pick = Math.random();
      this.play(pick < 0.4 ? 'farTram' : pick < 0.7 ? 'farCar' : 'farVoice', 0.25 + low * 0.75);
    }
  }

  drop() { this.play('drop'); }
  eat() { this.play('eat'); }
  splat(spot: Spot, listener: Spot) { this.play('splat', nearness(spot, listener)); }
  /** Give both places and a car alarm is quieter from far away. */
  hit(kind: TargetKind, spot?: Spot, listener?: Spot) { this.play(kind, spot && listener ? nearness(spot, listener) : 1, 0.12); }
  tick() { this.play('tick'); }
  greet() { this.play('greet'); }
  flock(spot: Spot, listener: Spot) { this.play('flock', nearness(spot, listener)); }
  umbrellas(spot: Spot, listener: Spot) { this.play('umbrellas', nearness(spot, listener)); }
  letter(state: 'taken' | 'delivered' | 'lost') { this.play('rustle'); this.play(state); }
  surprise(kind: StreetSurprise) { for (const name of SURPRISES[kind]) this.play(name); }

  rain(on: boolean) { this.raining = on; this.machine?.rain.set(on); }
  /** 0 nobody, 1 in the middle of them. */
  crowd(level: number) { this.people = Math.min(1, Math.max(0, level)); }

  /** Pass on every `ride` event: the wheels stop by themselves when they no longer come. */
  ride({ seconds, over }: { seconds: number; over: boolean }) {
    const { machine } = this;
    if (!machine) return;
    const now = machine.context.currentTime;
    if (over) { machine.rails.roll(now, 0.05); this.play('goodbye'); return; }
    if (seconds < 1) this.play('tramBell');
    machine.rails.roll(now, 2.2 / this.rate);
    this.play('joint', 1, (0.2 + Math.random() * 0.15) / this.rate);
  }

  /** 1 is normal, 0.25 slow motion. */
  slow(rate: number) {
    if (rate === this.rate) return;
    this.rate = Math.max(0.05, rate);
    if (this.machine) slowDown(this.machine, this.machine.context.currentTime, this.rate);
  }

  private play(name: ShotName, amount = 1, delay = 0) {
    const { machine } = this;
    if (!machine || amount < 0.01) return;
    const now = machine.context.currentTime;
    if (this.gate.allows(name, now)) strike(machine, name, now + delay, amount);
  }

  private start() {
    if (this.machine || !('AudioContext' in window)) return;
    this.context = new AudioContext();
    this.machine = buildMachine(this.context, this.mix);
    this.machine.rain.set(this.raining);
    slowDown(this.machine, this.context.currentTime, this.rate);
    this.enter(this.scene);
  }
}

const nearness = (a: Spot, b: Spot) => 1 / (1 + Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) / 45);
