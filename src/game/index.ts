/** Runs the round and connects rules, interface and sound. */
import * as THREE from 'three';
import { Sound } from '../audio/sound.ts';
import type { Input, InputHooks } from '../input.ts';
import type { Action } from '../input/actions.ts';
import { captureInput } from '../input/capture.ts';
import { requestDrop, setCloseUps } from '../life/index.ts';
import type { Controls } from '../pigeon/flight.ts';
import { motion } from '../pigeon/motion.ts';
import type { GameContext, GameSystem } from '../systems.ts';
import { Hud } from '../ui/hud.ts';
import { Screens } from '../ui/screens.ts';
import { SettingsScreen } from '../ui/settings/index.ts';
import { language, texts } from '../ui/texts/index.ts';
import { Tutorial } from '../ui/tutorial.ts';
import { Helper } from './assist.ts';
import { AutoQuality } from './auto-quality.ts';
import { emit, on } from './events.ts';
import { FrameLimit } from './frame-limit.ts';
import { FRAME, writeFrontPage } from './newspaper.ts';
import { FRAME_EN, writeEnglishPage } from './newspaper-en.ts';
import { Reporter } from './photo.ts';
import { Round } from './round.ts';
import { getOptions, getQuality, memory, reducedMotion, setAutomatic, setOptions, type CameraWishes, type Quality } from './settings.ts';

export type Phase = 'loading' | 'title' | 'flying' | 'paused' | 'over';

/** What main.ts lends to the game once everything is loaded. */
export interface Stage { renderer: THREE.WebGLRenderer; camera: THREE.PerspectiveCamera; input: Input; resize(): void; respawn(): void }

const PIXELS: Record<Quality, number> = { low: 0.75, medium: 1, high: 1.5 };
const DISTANCE = { near: 0.75, normal: 1, far: 1.5 };

class Game implements GameSystem {
  phase: Phase = 'loading';
  round = new Round();
  private context!: GameContext; private stage!: Stage;
  private hud!: Hud; private screens!: Screens; private tutorial!: Tutorial; private settings!: SettingsScreen; private readonly sound = new Sound(); private reporter!: Reporter;
  private secondsLeft = 0; private edition = 0; private quality: Quality | null = null;

  private readonly limit = new FrameLimit(); private readonly auto = new AutoQuality(); private readonly helper = new Helper();
  private lastFrame = 0; private pixels = 0; private lookingBack = false; private coos = 0;
  private aimMark: THREE.Object3D | null = null;

  /** Pixels drawn per page pixel. main.ts asks for it on every resize. */
  get pixelRatio() { return Math.min(devicePixelRatio, getOptions().quality === 'auto' ? this.auto.level.pixels : PIXELS[getQuality()]); }
  /** Nothing moves in the pause, nor behind the menus when the player wants a still picture. */
  get paused() { return this.phase === 'paused' || ((this.phase === 'title' || this.phase === 'over') && !(getOptions().movingMenu && !reducedMotion())); }

  /** For the chase camera, once it can use them. */
  get cameraWishes(): CameraWishes {
    const { cameraDistance, shake, tilt } = getOptions(), reduced = reducedMotion();
    return { distance: DISTANCE[cameraDistance], shake: reduced ? 0 : shake, tilt: reduced ? 0 : tilt, lookBack: this.lookingBack, reduced };
  }

  /** What the devices need to know and whom they tell. */
  readonly inputHooks: InputHooks = {
    options: getOptions,
    flying: () => this.phase === 'flying',
    press: (action) => this.press(action),
    holding: (_action, share) => { if (this.phase !== 'loading') this.hud.holding(share); },
  };

  /** Should this animation frame be drawn? Also watches how fast frames come. */
  due(now: number): boolean {
    const { frameLimit, quality } = getOptions();
    if (!this.limit.due(now, frameLimit)) return false;
    const took = now - this.lastFrame;
    this.lastFrame = now;
    if (quality !== 'auto' || this.phase !== 'flying') return true;
    if (this.auto.sample(took, 1000 / (frameLimit || 60))) this.applyQuality();
    return true;
  }

  attach(context: GameContext): GameSystem { this.context = context; return this; }

  open(stage: Stage) {
    this.stage = stage;
    this.reporter = new Reporter(stage.renderer, this.context.scene, this.context.city);
    this.hud = new Hud(); this.tutorial = new Tutorial(() => stage.input.device);
    this.screens = new Screens({
      start: () => this.start(), resume: () => this.resume(), home: () => this.home(), pause: () => this.pause(),
      settings: () => this.openSettings(), device: () => stage.input.device,
    });
    this.settings = new SettingsScreen({
      relearn: () => this.tutorial.forget(),
      wipe: () => { memory.wipe(); emit('options', { options: getOptions() }); },
      capture: captureInput,
      padName: () => navigator.getGamepads?.().find((pad) => pad?.connected)?.id ?? null,
    });
    this.applyOptions();
    addEventListener('resize', () => this.frame());
    this.listen();
    this.home();
  }

  /** Opens over anything. A flight waits in the pause meanwhile. */
  openSettings() { this.pause(); this.settings.open(); }

  /** Outside a round the pigeon circles over the city on its own. */
  steer({ land, lookBack, ...controls }: ReturnType<Input['read']>): Controls {
    const flight = this.context.flight();
    this.lookingBack = lookBack && this.phase === 'flying';
    if (this.phase === 'flying') return this.helper.assist(controls, flight, this.context.city.heights, getOptions().assist, land);
    const { y } = flight;
    return { turn: 0.08, climb: 0, flap: y < 66, dive: false };
  }

  private press(action: Action) {
    if (this.phase === 'loading') return;
    const flying = this.phase === 'flying';
    if (action === 'mute') setOptions({ muted: !getOptions().muted });
    else if (action === 'pause') { if (flying) this.pause(); else if (!this.settings.isOpen) this.resume(); }
    else if (!flying) return;
    else if (action === 'drop') requestDrop();
    else if (action === 'restart') this.start();
    else if (action === 'coo') { this.sound.greet(); const words = texts().hud.coo; this.hud.heard(words[this.coos++ % words.length]); }
  }

  update(dt: number) {
    if (this.phase === 'loading') return;
    const flight = this.context.flight();
    this.sound.update(flight, flight.y - this.context.city.heights.ground(flight.x, flight.z));
    this.hideAimMark();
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
    this.stage.respawn(); this.helper.reset();
    this.tutorial.start();
    this.sound.greet();
    this.enter('flying');
    this.grabMouse();
  }

  private pause() { if (this.phase === 'flying') this.enter('paused'); }
  private resume() { if (this.phase === 'paused') { this.enter('flying'); this.grabMouse(); } }
  private grabMouse() { if (getOptions().mouseSteer && this.stage.input.device !== 'touch') this.stage.input.lockMouse(); }
  private home() { this.stage.respawn(); this.enter('title'); }

  private finish() {
    const { round } = this, photo = this.reporter.develop(this.context.flight()), record = memory.record(round.score);
    this.screens.print({ page: (language() === 'cs' ? writeFrontPage : writeEnglishPage)(round, this.edition++), frame: language() === 'cs' ? FRAME : FRAME_EN, photo, score: round.score, record, date: new Date() });
    this.enter('over');
    this.sound.strikeNine();
  }

  private enter(phase: Phase) {
    this.phase = phase;
    this.stage.input.release(); this.auto.restart();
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

  private applyOptions() {
    const options = getOptions(), page = document.documentElement;
    page.style.fontSize = `${options.textSize * 100}%`;
    page.dataset.contrast = options.contrast ? 'on' : 'off';
    page.dataset.motion = reducedMotion() ? 'reduced' : 'full';
    motion.reduced = reducedMotion();
    setCloseUps(options.closeUps);
    this.sound.setMix(options);
    this.screens.refresh(); this.hud.refresh(); this.tutorial.refresh();
    this.applyQuality();
  }

  private applyQuality() {
    setAutomatic(this.auto.level.quality);
    const quality = getQuality();
    if (this.pixelRatio !== this.pixels) { this.pixels = this.pixelRatio; this.stage.resize(); }
    if (quality === this.quality) return;
    this.quality = quality;
    this.castShadows();
    emit('quality', { quality });
  }

  private castShadows() {
    this.context.scene.traverse((object) => { if (object instanceof THREE.DirectionalLight) object.castShadow = getQuality() !== 'low'; });
  }

  /** The ring on the ground is drawn by part 3, which shows it again every frame. Nobody aims on the title screen. */
  private hideAimMark() {
    if (getOptions().landingMark && this.phase !== 'title') return;
    if (!this.aimMark) this.context.scene.traverse((object) => { if (object.userData.playerOnly && object.renderOrder === 6) this.aimMark = object; });
    if (this.aimMark) this.aimMark.visible = false;
  }

  private listen() {
    on('options', () => this.applyOptions());
    on('drop', (event) => {
      if (!canDrop()) return;
      this.round.drop(event);
      this.sound.drop();
      if (this.round.ammo === 0) this.hud.note(texts().hud.empty);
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
