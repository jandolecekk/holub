/** Runs the round and connects rules, interface and sound. */
import * as THREE from 'three';
import { Sound } from '../audio/sound.ts';
import type { Input, InputHooks } from '../input.ts';
import type { Action } from '../input/actions.ts';
import { captureInput } from '../input/capture.ts';
import * as life from '../life/index.ts';
import { requestDrop, setCloseUps } from '../life/index.ts';
import type { Controls } from '../pigeon/flight.ts';
import { motion } from '../pigeon/motion.ts';
import type { GameContext, GameSystem } from '../systems.ts';
import { Hud } from '../ui/hud.ts';
import { Menu } from '../ui/menu/index.ts';
import { rank } from '../ui/menu/ranks.ts';
import { drawPaper, WIDE } from '../ui/paper.ts';
import { Screens } from '../ui/screens.ts';
import { SettingsScreen } from '../ui/settings/index.ts';
import { language, texts } from '../ui/texts/index.ts';
import { Tutorial } from '../ui/tutorial.ts';
import { Helper } from './assist.ts';
import { AutoQuality } from './auto-quality.ts';
import { BIRD_LIST } from './birds.ts';
import { Campaign } from './campaign.ts';
import { openMissions } from './career.ts';
import type { ArchivedPage, Mode } from './career-types.ts';
import { emit, on } from './events.ts';
import { FrameLimit } from './frame-limit.ts';
import { FRAME, writeFrontPage } from './newspaper.ts';
import { FRAME_EN, writeEnglishPage } from './newspaper-en.ts';
import { Reporter } from './photo.ts';
import { MISSION_LIST } from './missions.ts';
import { Round } from './round.ts';
import { getOptions, getQuality, memory, reducedMotion, setAutomatic, setOptions, type CameraWishes, type Quality } from './settings.ts';
import { download, share } from './share.ts';
import type { Director } from './stage/director.ts';
import type { Loft } from './stage/loft.ts';
import { alongBridge, bridgeEnds } from './stage/place.ts';

export type Phase = 'loading' | 'title' | 'flying' | 'paused' | 'over';

/** The nearest person ahead who will still be there when a dropping lands. Part 3 may not offer this yet. */
type Ahead = (x: number, z: number, yaw: number, reach: number) => { x: number; z: number } | null;

/** What main.ts lends to the game once everything is loaded. */
export interface Stage {
  renderer: THREE.WebGLRenderer; director: Director; loft: Loft; input: Input;
  resize(): void;
  /** Back to the ledge. */
  sit(): void;
  /** The chase camera starts afresh behind the pigeon. */
  forget(): void;
}
/** The first round waits this long for a first hit before the clock starts anyway. */
const PATIENCE = 24, PATIENT = 3.2;
/** Height of the first glide, about eight metres above the bridge: low enough to aim, high enough to see. */
const GLIDE = 22;

const PIXELS: Record<Quality, number> = { low: 0.75, medium: 1, high: 1.5 };
const DISTANCE = { near: 0.75, normal: 1, far: 1.5 };

class Game implements GameSystem {
  phase: Phase = 'loading';
  round = new Round();
  private context!: GameContext; private stage!: Stage;
  private hud!: Hud; private screens!: Screens; private tutorial!: Tutorial; private settings!: SettingsScreen; private readonly sound = new Sound(); private reporter!: Reporter;
  private menu!: Menu; readonly campaign = new Campaign();
  /** The first flight follows the bridge until the player takes over. */
  private guided = false; private airborne = 0; private sinceBird = 0;
  private secondsLeft = 0; private edition = 0; private quality: Quality | null = null;

  private readonly limit = new FrameLimit(); private readonly auto = new AutoQuality(); private readonly helper = new Helper();
  private lastFrame = 0; private pixels = 0; private lookingBack = false; private coos = 0;
  private aimMark: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null = null;
  /** Before the clock starts a press waits this many seconds for something to hit, so the first one is hardly ever wasted. */
  private patient = 0;
  private readonly ahead: Ahead | null = (life as { targetAhead?: Ahead }).targetAhead ?? null;

  /** Pixels drawn per page pixel. main.ts asks for it on every resize. */
  get pixelRatio() { return Math.min(devicePixelRatio, getOptions().quality === 'auto' ? this.auto.level.pixels : PIXELS[getQuality()]); }
  /** Cuts instead of camera moves, for players who want a still picture. */
  get still() { return reducedMotion() || !getOptions().movingMenu; }
  /** Nothing moves in the pause, nor behind the menus when the player wants a still picture. */
  get paused() { return this.phase === 'paused' || this.phase === 'over' || (this.phase === 'title' && this.still); }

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
      start: () => this.again(), resume: () => this.resume(), home: () => this.home(), pause: () => this.pause(),
      settings: () => this.openSettings(), device: () => stage.input.device,
      share: () => this.sharePage(memory.saved.career.archive[0]), dare: () => this.dare(this.round.score),
    });
    this.settings = new SettingsScreen({
      relearn: () => this.tutorial.forget(),
      wipe: () => { memory.wipe(); stage.loft.use(memory.saved.career.bird); emit('options', { options: getOptions() }); },
      capture: captureInput,
      padName: () => navigator.getGamepads?.().find((pad) => pad?.connected)?.id ?? null,
    });
    this.settings.onClose(() => { if (this.phase === 'title') { this.menu.refresh(); stage.director.show(this.menu.screen ?? 'title'); } });
    this.menu = new Menu({
      fly: (mode) => this.fly(mode),
      show: (screen, look) => {
        // Today's paper is flown by today's bird, so that is the one on the ledge.
        stage.loft.use(screen === 'daily' ? this.campaign.edition().bird : memory.saved.career.bird);
        stage.director.show(screen, look);
        if (look?.bird) stage.director.veil(!this.campaign.unlocked(look.bird));
      },
      openSettings: () => this.openSettings(),
      career: () => memory.saved.career, best: () => memory.saved.best,
      edition: () => this.campaign.edition(), challenge: () => this.campaign.challenge, open: () => openMissions(memory.saved.career),
      birds: BIRD_LIST, missions: MISSION_LIST, unlocked: (id) => this.campaign.unlocked(id),
      chooseBird: (id) => { this.campaign.choose(id); stage.loft.use(memory.saved.career.bird); stage.director.show('birds'); },
      share: (kind, index = 0) => (kind === 'page' ? this.sharePage(memory.saved.career.archive[index]) : this.dare(memory.saved.career.daily.best || memory.saved.best)),
      drawPage: (canvas, page, width) => this.drawPage(canvas, page, width, Math.min(devicePixelRatio, 2)),
      savePage: (page) => void this.picture(page).then((blob) => { if (blob) download(blob, `vecerni-vrkot-${page.date}.png`); }),
    });
    for (const type of ['keydown', 'pointermove', 'pointerdown']) addEventListener(type, () => { if (this.phase === 'title') stage.director.stir(); }, { capture: true, passive: true });
    this.applyOptions();
    this.listen();
    this.home();
  }

  /** Opens over anything. A flight waits in the pause meanwhile. */
  openSettings() { this.pause(); this.settings.open(); }

  steer({ land, lookBack, ...controls }: ReturnType<Input['read']>): Controls {
    const flight = this.context.flight(), { heights } = this.context.city, { climb, turn, wobble } = this.campaign.bird.traits;
    this.lookingBack = lookBack && this.phase === 'flying';
    if (this.phase !== 'flying' || this.stage.director.seated) return { turn: 0, climb: 0, flap: false, dive: false };
    if (this.guided && (Math.abs(controls.turn) > 0.15 || controls.dive || flight.perched || bridgeEnds(flight.x))) this.guided = false;
    // Until then the first flight glides over the crowd on the bridge by itself, at one height.
    if (this.guided) {
      const climb = controls.climb || (flight.y > GLIDE + 1 && flight.x < -20 ? -0.35 : 0);
      return this.helper.assist({ ...controls, climb, turn: this.guide(flight) }, flight, heights, 'full', land);
    }
    if (climb < 1 ? controls.climb > 0 : controls.flap || controls.climb > 0) controls.climb = Math.min(1.25, Math.max(controls.climb * climb, controls.climb + climb - 1));
    controls.turn = Math.min(1.25, Math.max(-1.25, controls.turn * turn + Math.sin(this.airborne * 1.3) * wobble * 0.4));
    return this.helper.assist(controls, flight, heights, getOptions().assist, land);
  }

  /** Over somebody's head if there is somebody, otherwise along the middle of the bridge. */
  private guide({ x, z, yaw }: { x: number; z: number; yaw: number }): number {
    const along = alongBridge(x, z, yaw), person = this.round.waiting && x < -25 ? this.ahead?.(x, z, yaw, 45) : null;
    if (!person) return along;
    const wanted = Math.atan2(person.x - x, -(person.z - z)), off = Math.atan2(Math.sin(wanted - yaw), Math.cos(wanted - yaw));
    return Math.abs(off) > 0.5 ? along : Math.min(0.7, Math.max(-0.7, off * 3));
  }

  private press(action: Action) {
    if (this.phase === 'loading') return;
    const flying = this.phase === 'flying';
    if (action === 'mute') setOptions({ muted: !getOptions().muted });
    else if (action === 'pause') { if (flying) this.pause(); else if (!this.settings.isOpen) this.resume(); }
    else if (!flying) return;
    else if (action === 'drop') { if (this.round.waiting) this.patient ||= PATIENT; else requestDrop(); }
    else if (action === 'restart') this.again();
    else if (action === 'coo') { this.sound.greet(); const words = texts().hud.coo; this.hud.heard(words[this.coos++ % words.length]); }
  }

  update(dt: number) {
    if (this.phase === 'loading') return;
    const flight = this.context.flight();
    this.sound.update(flight, flight.y - this.context.city.heights.ground(flight.x, flight.z));
    this.watchAimMark();
    if (this.phase === 'title') { this.prepareBirds(dt); return; }
    if (this.phase !== 'flying' || this.stage.director.seated) return;
    const { round, campaign } = this, { speed } = campaign.bird.traits;
    this.airborne += dt;
    // A steady push or pull, so a fast bird is faster everywhere and still slows down in a climb.
    if (speed !== 1 && !flight.perched) flight.speed += (speed - 1) * 3 * dt;
    round.update(dt, flight.pitch);
    if (this.patient > 0) {
      this.patient = Math.max(0, this.patient - dt);
      if (this.onTarget || !this.patient || !round.waiting) { this.patient = 0; requestDrop(); }
    }
    if (round.waiting && (this.airborne > PATIENCE || round.ammo === 0)) this.startClock();
    const surprise = campaign.update(round);
    if (surprise && surprise !== 'none') this.hud.proclaim(texts().first[surprise]);
    this.reporter.update(flight, dt);
    this.tutorial.update(flight, round, dt);
    this.hud.update(round);
    const task = round.waiting ? null : campaign.current();
    this.hud.task(task ? texts().missions[task.id].name : '', task?.done ?? 0, task?.steps ?? 0);
    if (round.secondsLeft !== this.secondsLeft) {
      this.secondsLeft = round.secondsLeft;
      if (this.secondsLeft <= 10 && this.secondsLeft > 0) this.sound.tick();
    }
    if (round.over) this.finish();
  }

  /** From the ledge into the air. */
  private fly(mode: Mode) {
    const { director, loft, forget } = this.stage, first = memory.saved.career.rounds === 0 && mode === 'free';
    this.round = this.campaign.begin(mode);
    loft.use(this.campaign.bird.id);
    this.round.waiting = this.guided = first;
    this.airborne = 0; this.secondsLeft = 0; this.patient = 0;
    this.reporter.reset(); this.hud.reset(); this.helper.reset();
    this.tutorial.start();
    this.sound.greet();
    this.menu.close();
    this.enter('flying');
    director.show('title');
    director.takeOff(forget);
    this.grabMouse();
  }

  /** One press from the newspaper back into the air. */
  private again() { this.stage.sit(); this.fly(this.campaign.mode); }

  private startClock() { this.round.waiting = false; this.hud.proclaim(texts().first.clockStarts); }

  /** Models of the other birds are made while the menu stands still, one at a time. */
  private prepareBirds(dt: number) {
    this.sinceBird += dt;
    if (this.sinceBird < 2.5) return;
    this.sinceBird = 0;
    this.stage.loft.prepare();
  }

  private pause() { if (this.phase === 'flying') this.enter('paused'); }
  private resume() { if (this.phase === 'paused') { this.enter('flying'); this.grabMouse(); } }
  private grabMouse() { if (getOptions().mouseSteer && this.stage.input.device !== 'touch') this.stage.input.lockMouse(); }
  private home() { this.stage.sit(); this.stage.loft.use(memory.saved.career.bird); this.enter('title'); this.menu.open('title'); }

  private finish() {
    const { round, campaign } = this, photo = this.reporter.develop(this.context.flight()), record = memory.record(round.score), czech = language() === 'cs';
    const page = (czech ? writeFrontPage : writeEnglishPage)(round, this.edition++), words = texts();
    const gain = campaign.finish(round, { language: czech ? 'cs' : 'en', page, record, photo: shrink(photo) });
    const { index, missing } = rank(round.score), next = words.titles.names[index + 1];
    this.screens.print(
      { page, frame: czech ? FRAME : FRAME_EN, photo, score: round.score, record, date: new Date() },
      { rank: words.titles.names[index], next: missing !== null && next ? words.titles.next(missing, next) : '', gains: [
        ...campaign.completed.map((id) => words.first.missionDone(words.missions[id].name)),
        ...gain.birds.map((id) => words.first.birdUnlocked(words.birds[id].name)),
      ] },
    );
    this.enter('over');
    this.sound.strikeNine();
  }

  private async drawPage(canvas: HTMLCanvasElement, { page, language, score, record, date, photo }: ArchivedPage, width: number, scale: number) {
    const picture = Object.assign(document.createElement('canvas'), { width: 480, height: 320 }), c = picture.getContext('2d')!;
    c.fillStyle = '#8b877e'; c.fillRect(0, 0, 480, 320);
    if (photo) { const image = new Image(); image.src = photo; await image.decode().then(() => c.drawImage(image, 0, 0, 480, 320)).catch(() => {}); }
    drawPaper(canvas, { page, frame: language === 'cs' ? FRAME : FRAME_EN, photo: picture, score, record, date: new Date(`${date}T12:00:00`) }, width, scale);
  }

  private async picture(page: ArchivedPage): Promise<Blob | null> {
    const canvas = document.createElement('canvas');
    await this.drawPage(canvas, page, WIDE, 2);
    return new Promise((done) => canvas.toBlob(done, 'image/png'));
  }

  private async sharePage(page: ArchivedPage | undefined) {
    return page ? share(texts().share.page(page.score, page.page.headline), location.origin + location.pathname, await this.picture(page)) : 'failed';
  }
  private dare(score: number) { return share(texts().share.challenge(score), this.campaign.link(score)); }

  private enter(phase: Phase) {
    this.phase = phase;
    this.stage.input.release(); this.auto.restart();
    this.hud.visible = phase === 'flying' || phase === 'paused';
    this.hud.freeze(phase === 'paused');
    this.screens.show(phase);
    if (phase !== 'loading') this.sound.enter(phase);
  }

  private applyOptions() {
    const options = getOptions(), page = document.documentElement;
    page.style.fontSize = `${options.textSize * 100}%`;
    page.dataset.contrast = options.contrast ? 'on' : 'off';
    page.dataset.motion = reducedMotion() ? 'reduced' : 'full';
    motion.reduced = reducedMotion();
    setCloseUps(options.closeUps);
    this.sound.setMix(options);
    this.screens.refresh(); this.menu.refresh(); this.hud.refresh(); this.tutorial.refresh();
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

  /** The ring is yellow when something would be hit right now. */
  private onTarget = false;
  /** The ring on the ground is drawn by part 3, which shows it again every frame. Nobody aims on the title screen. */
  private watchAimMark() {
    if (!this.aimMark) this.context.scene.traverse((object) => { if (object.userData.playerOnly && object.renderOrder === 6) this.aimMark = object as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; });
    this.onTarget = !!this.aimMark?.visible && this.aimMark.material.color.b < 0.5;
    if (this.aimMark && !(getOptions().landingMark && this.phase !== 'title')) this.aimMark.visible = false;
  }

  private praise(done: ReturnType<Campaign['hit']>) { for (const id of done) this.hud.proclaim(texts().first.missionDone(texts().missions[id].name)); }

  private listen() {
    on('options', () => this.applyOptions());
    on('drop', (event) => {
      if (!canDrop()) return;
      this.round.drop(event);
      this.sound.drop();
      if (this.round.ammo === 0) this.hud.note(texts().hud.empty);
    });
    on('splat', (spot) => { if (this.phase !== 'loading') this.sound.splat(spot, this.context.flight()); });
    on('eat', ({ food }) => { if (this.phase === 'flying') { this.round.eat(); this.sound.eat(); this.praise(this.campaign.eat(food, this.round)); } });
    on('hit', (event) => {
      if (this.phase !== 'flying') return;
      const hit = this.round.hit(event);
      if (!hit) return;
      this.hud.hit(hit, this.round.comboSeconds); this.sound.hit(hit.kind); this.reporter.assign(hit);
      if (this.round.waiting) this.startClock();
      this.praise(this.campaign.hit(hit, this.round));
    });
  }
}

/** A small picture for the archive, because the browser gives us only a few megabytes. */
function shrink(photo: HTMLCanvasElement): string {
  const small = Object.assign(document.createElement('canvas'), { width: 480, height: 320 });
  small.getContext('2d')!.drawImage(photo, 0, 0, 480, 320);
  return small.toDataURL('image/jpeg', 0.62);
}

export { getQuality, type Quality };

export const game = new Game();

/** Part 3 asks this before it lets a dropping go. */
export function canDrop(): boolean { return game.phase === 'flying' && game.round.canDrop; }
