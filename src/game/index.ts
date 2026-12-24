/** Runs the round and connects rules, interface and sound. */
import * as THREE from 'three';
import { Sound } from '../audio/sound.ts';
import type { Controls } from '../pigeon/flight.ts';
import type { GameContext, GameSystem } from '../systems.ts';
import { Hud } from '../ui/hud.ts';
import { Screens } from '../ui/screens.ts';
import { Tutorial } from '../ui/tutorial.ts';
import { emit, on } from './events.ts';
import { writeFrontPage } from './newspaper.ts';
import { Reporter } from './photo.ts';
import { Round } from './round.ts';
import { getQuality, memory, type Quality } from './settings.ts';

export type Phase = 'loading' | 'title' | 'flying' | 'paused' | 'over';

/** What main.ts lends to the game once everything is loaded. */
export interface Stage { renderer: THREE.WebGLRenderer; camera: THREE.PerspectiveCamera; resize(): void; respawn(): void }

const PIXELS: Record<Quality, number> = { low: 0.75, medium: 1, high: 1.5 };

class Game implements GameSystem {
  phase: Phase = 'loading';
  round = new Round();
  private context!: GameContext; private stage!: Stage;
  private hud!: Hud; private screens!: Screens; private tutorial!: Tutorial; private sound!: Sound; private reporter!: Reporter;
  private secondsLeft = 0; private edition = 0; private quality = getQuality();

  /** Pixels drawn per page pixel. main.ts asks for it on every resize. */
  get pixelRatio() { return Math.min(devicePixelRatio, PIXELS[getQuality()]); }
  get paused() { return this.phase === 'paused'; }

  attach(context: GameContext): GameSystem { this.context = context; return this; }

  open(stage: Stage) {
    this.stage = stage;
    this.reporter = new Reporter(stage.renderer, this.context.scene, this.context.city);
    this.hud = new Hud(); this.sound = new Sound(); this.tutorial = new Tutorial(memory);
    this.screens = new Screens(memory, {
      start: () => this.start(), resume: () => this.resume(), home: () => this.home(), pause: () => this.pause(),
      relearn: () => this.tutorial.forget(), settings: () => this.applySettings(),
    });
    this.applySettings();
    addEventListener('resize', () => this.frame());
    this.listen();
    this.home();
    if (import.meta.env.DEV && new URLSearchParams(location.search).has('fake')) {
      void import('./dev-events.ts').then(({ fakeEvents }) => fakeEvents(this.context, canDrop));
    }
  }

  /** Outside a round the pigeon circles over the city on its own. */
  steer(controls: Controls): Controls {
    if (this.phase === 'flying') return controls;
    const { y } = this.context.flight();
    return { turn: 0.08, climb: 0, flap: y < 66, dive: false };
  }

  /** The R key. */
  restart() { if (this.phase === 'flying' || this.phase === 'paused') this.start(); }

  update(dt: number) {
    if (this.phase === 'loading') return;
    const flight = this.context.flight();
    this.sound.update(flight, flight.y - this.context.city.heights.ground(flight.x, flight.z));
    if (this.phase !== 'flying') return;
    const { round } = this;
    round.update(dt, flight.pitch);
    this.reporter.update(flight, dt);
    this.tutorial.update(flight, round, dt);
    this.hud.update(round);
    if (round.secondsLeft !== this.secondsLeft) {
      this.secondsLeft = round.secondsLeft;
      if (this.secondsLeft <= 10 && this.secondsLeft > 0) this.sound.tick();
    }
    if (round.over) this.finish();
  }

  private start() {
    this.round = new Round();
    this.reporter.reset(); this.hud.reset();
    this.stage.respawn();
    this.tutorial.start();
    this.sound.greet();
    this.enter('flying');
  }

  private pause() { if (this.phase === 'flying') this.enter('paused'); }
  private resume() { if (this.phase === 'paused') this.enter('flying'); }
  private home() { this.stage.respawn(); this.enter('title'); }

  private finish() {
    const { round } = this, photo = this.reporter.develop(this.context.flight()), record = memory.record(round.score);
    this.screens.print({ page: writeFrontPage(round, this.edition++), photo, score: round.score, record, date: new Date() });
    this.enter('over');
    this.sound.strikeNine();
  }

  private enter(phase: Phase) {
    this.phase = phase;
    this.hud.visible = phase === 'flying' || phase === 'paused';
    this.hud.freeze(phase === 'paused');
    this.screens.show(phase);
    this.frame();
    if (phase !== 'loading') this.sound.enter(phase);
  }

  /** On the title screen the pigeon flies beside the title, on a phone above it. */
  private frame() {
    const { camera } = this.stage, wide = innerWidth > 800;
    if (this.phase === 'title') camera.setViewOffset(innerWidth, innerHeight, wide ? innerWidth * -0.24 : 0, wide ? 0 : innerHeight * 0.21, innerWidth, innerHeight);
    else camera.clearViewOffset();
  }

  private applySettings() {
    const { volume, muted, quality } = memory.saved;
    this.sound.setVolume(volume, muted);
    this.stage.resize();
    this.context.scene.traverse((object) => { if (object instanceof THREE.DirectionalLight) object.castShadow = quality !== 'low'; });
    if (quality === this.quality) return;
    this.quality = quality;
    emit('quality', { quality });
  }

  private listen() {
    on('drop', (event) => {
      if (!canDrop()) return;
      this.round.drop(event);
      this.sound.drop();
      if (this.round.ammo === 0) this.hud.note('Došla zásoba. Najdi něco k snědku.');
    });
    on('splat', (spot) => { if (this.phase !== 'loading') this.sound.splat(spot, this.context.flight()); });
    on('eat', () => { if (this.phase === 'flying') { this.round.eat(); this.sound.eat(); } });
    on('hit', (event) => {
      if (this.phase !== 'flying') return;
      const hit = this.round.hit(event);
      if (!hit) return;
      this.hud.hit(hit); this.sound.hit(hit.kind); this.reporter.assign(hit);
    });
  }
}

export { getQuality, type Quality };

export const game = new Game();

/** Part 3 asks this before it lets a dropping go. */
export function canDrop(): boolean { return game.phase === 'flying' && game.round.canDrop; }
