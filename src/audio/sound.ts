import type { TargetKind } from '../game/events.ts';
import type { Flight } from '../pigeon/flight.ts';
import { bell, coo, makeNoise, peck, puff, reactions, release, splat, tick, tone, wingbeat, type Voice } from './instruments.ts';
import { Organ } from './organ.ts';

export type Scene = 'title' | 'flying' | 'paused' | 'over';
interface Spot { x: number; y: number; z: number }

interface Machine {
  context: AudioContext; master: GainNode; world: GainNode; voice: Voice; indoor: Voice; organ: Organ;
  wind: { gain: GainNode; filter: BiquadFilterNode }; street: GainNode;
}

/** All game sound. Silent and free until the first click or key press. */
export class Sound {
  private machine: Machine | null = null;
  private scene: Scene = 'title';
  private volume = 1; private muted = false;
  private wing = 0; private nextMix = 0; private nextCoo = 0; private nextStreet = 0;
  private bells: number[] = [];

  constructor() {
    // Browsers ignore some keys, Escape for one, so keep trying until sound really runs.
    const wake = () => {
      this.start();
      const context = this.machine?.context;
      if (!context) return;
      void context.resume().then(() => { if (context.state === 'running') for (const type of ['pointerup', 'keydown']) removeEventListener(type, wake, true); });
    };
    for (const type of ['pointerup', 'keydown']) addEventListener(type, wake, true);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void this.machine?.context.suspend(); else void this.machine?.context.resume();
    });
  }

  setVolume(volume: number, muted: boolean) {
    this.volume = volume; this.muted = muted;
    const { machine } = this;
    machine?.master.gain.setTargetAtTime(this.level(), machine.context.currentTime, 0.03);
  }

  enter(scene: Scene) {
    this.scene = scene;
    this.bells.forEach(clearTimeout); this.bells = [];
    const { machine } = this;
    if (!machine) return;
    machine.world.gain.setTargetAtTime({ title: 0.35, flying: 1, paused: 0.08, over: 0.3 }[scene], machine.context.currentTime, 0.2);
    if (scene === 'title') machine.organ.play(); else machine.organ.stop();
  }

  /** Nine o'clock: the round is over. */
  strikeNine() {
    for (let i = 0; i < 9; i++) this.bells.push(window.setTimeout(() => this.indoors((v, at) => bell(v, at, 174, 0.34)), i * 1250));
  }

  update(f: Flight, height: number) {
    const { machine } = this;
    if (!machine || this.scene === 'paused') return;
    const now = machine.context.currentTime, beat = Math.floor(f.wing / (Math.PI * 2));
    if (beat !== this.wing) {
      this.wing = beat;
      if (!f.perched && f.flapping > 0.25) wingbeat(machine.voice, now, f.flapping);
    }
    if (now < this.nextMix) return;
    this.nextMix = now + 0.1;
    const rush = Math.min(1, f.speed / 42), low = Math.max(0, 1 - height / 90);
    machine.wind.gain.gain.setTargetAtTime(f.perched ? 0.015 : 0.03 + rush * rush * 0.42, now, 0.15);
    machine.wind.filter.frequency.setTargetAtTime(260 + rush * 1500, now, 0.15);
    machine.street.gain.setTargetAtTime(0.025 + low * low * 0.13, now, 0.4);
    if (f.perched && now > this.nextCoo) { this.nextCoo = now + 3 + Math.random() * 4; coo(machine.voice, now); }
    if (now > this.nextStreet) {
      // Far below: a tram bell, a voice, a passing car.
      this.nextStreet = now + 5 + Math.random() * 9;
      const pick = Math.random(), level = 0.25 + low * 0.75;
      if (pick < 0.4) for (const i of [0, 0.2]) tone(machine.voice, now + i, 1250, 1245, 0.4, 0.03 * level);
      else if (pick < 0.7) puff(machine.voice, now, 180, 420, 2.4, 0.1 * level, 'bandpass', 1, 1);
      else tone(machine.voice, now, 300, 240, 0.3, 0.025 * level, 'triangle', 0.05);
    }
  }

  drop() { this.outdoors(release); }
  eat() { this.outdoors(peck); }
  splat(spot: Spot, listener: Spot) { const near = nearness(spot, listener); this.outdoors((v, at) => splat(v, at, near)); }
  hit(kind: TargetKind) { this.outdoors((v, at) => reactions[kind](v, at + 0.12)); }
  tick() { this.indoors(tick); }
  greet() { this.indoors((v, at) => coo(v, at, 0.26)); }

  private outdoors(play: (voice: Voice, at: number) => void) { if (this.machine) play(this.machine.voice, this.machine.context.currentTime); }
  private indoors(play: (voice: Voice, at: number) => void) { if (this.machine) play(this.machine.indoor, this.machine.context.currentTime); }
  private level() { return this.muted ? 0 : this.volume * this.volume; }

  private start() {
    if (this.machine || !('AudioContext' in window)) return;
    const context = new AudioContext(), master = context.createGain(), world = context.createGain(), limiter = context.createDynamicsCompressor();
    master.gain.value = this.level();
    world.connect(master); master.connect(limiter).connect(context.destination);
    const noise = makeNoise(context), voice = { context, out: world, noise }, indoor = { context, out: master, noise };
    const hum = (frequency: number, q: number) => {
      const source = context.createBufferSource(), filter = context.createBiquadFilter(), gain = context.createGain();
      source.buffer = noise; source.loop = true;
      filter.type = 'bandpass'; filter.frequency.value = frequency; filter.Q.value = q; gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(world); source.start();
      return { gain, filter };
    };
    this.machine = { context, master, world, voice, indoor, organ: new Organ(indoor), wind: hum(400, 0.6), street: hum(190, 0.5).gain };
    this.enter(this.scene);
  }
}

const nearness = (a: Spot, b: Spot) => 1 / (1 + Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) / 45);
