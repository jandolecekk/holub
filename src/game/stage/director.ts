import * as THREE from 'three';
import type { City } from '../../city/load.ts';
import { FEET, startFlight, type Flight } from '../../pigeon/flight.ts';
import type { PigeonModel } from '../../pigeon/model.ts';
import type { BirdId, LookAt, ScreenId } from '../career-types.ts';
import { buildLedge, buildPile, PILE_HEIGHT } from './ledge.ts';
import type { Loft } from './loft.ts';
import { HEADING, HOME, onStage, TAKE_OFF } from './place.ts';
import { ACTS, forScreen, lens, SHOTS, type Framing, type Shot } from './shots.ts';

const { degToRad, smootherstep } = THREE.MathUtils;
/** How quickly the camera moves to the next screen, per second. */
const PACE = 2.6;
/** Seconds of crouching before the jump, and of the way from the menu's view to the flight's. */
const CROUCH = 0.16, SWOOP = 1.7;
const DOZE_AFTER = 20, GUEST = 1.1;

const ease = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));

/** Directs the one long shot: moves the camera, tells the pigeon where to sit and hands both over to the flight. */
export class Director {
  /** True while the pigeon is on the ledge, where the flight simulation must not run. */
  seated = false;
  private readonly camera: THREE.PerspectiveCamera; private readonly city: City; private readonly loft: Loft;
  private readonly set = new THREE.Group(); private readonly pile = buildPile();
  private flight: Flight = startFlight(0, 0, 0, 0);
  private screen: ScreenId = 'title'; private look: LookAt = {};
  private shot: Shot = forScreen(SHOTS.title, 4, 3); private fresh = true;
  private time = 0; private idle = 0; private crouch = 0; private onFly: (() => void) | null = null;
  private along = 0; private turn = degToRad(ACTS.title.turn); private low = 0; private raised = 0;
  private guest: { model: PigeonModel; flight: Flight; arrived: number } | null = null;
  /** The way from the last menu view to the chase camera. */
  private swoop = 1; private aside = 0; private lift = 0;
  private readonly from = new THREE.Vector3(); private readonly facing = new THREE.Quaternion(); private fromView = 42;

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera, city: City, loft: Loft) {
    this.camera = camera; this.city = city; this.loft = loft;
    const spot = onStage(0.02, 0, -0.1);
    this.pile.position.set(spot.x, spot.y, spot.z); this.pile.rotation.y = -HEADING + 0.35; this.pile.visible = false;
    this.set.add(buildLedge(), this.pile);
    scene.add(this.set);
  }

  /** Puts a pigeon on the ledge and cuts to the menu. */
  sit(): Flight {
    this.flight = { ...startFlight(HOME.x, HOME.y + FEET, HOME.z, HEADING), perched: true, speed: 0, landing: 1 };
    this.seated = true; this.fresh = true; this.swoop = 1; this.idle = 0; this.crouch = 0; this.onFly = null;
    this.set.visible = true;
    return this.flight;
  }

  show(screen: ScreenId, look: LookAt = {}) {
    this.idle = 0;
    if (this.screen !== screen) this.flight.jolt = Math.max(this.flight.jolt, 0.25);
    this.screen = screen; this.look = look;
    this.invite(screen === 'birds' ? look.bird ?? null : null);
  }

  /** Any key wakes a dozing pigeon. */
  stir() { if (this.idle > DOZE_AFTER) this.flight.jolt = 0.5; this.idle = 0; }

  /** Crouch, jump, and from then on it is an ordinary flight. */
  takeOff(then: () => void) { if (!this.onFly) { this.crouch = CROUCH; this.onFly = then; } }

  /** Before the pigeon is drawn. Only while it sits. */
  act(dt: number, still: boolean) {
    const f = this.flight, to = ACTS[this.screen];
    this.time += dt; this.idle += dt;
    f.jolt = Math.max(0, f.jolt - dt * 2.5);
    if (this.onFly) {
      this.crouch -= dt; f.jolt = 0.9;
      this.turn = ease(this.turn, TAKE_OFF - HEADING, 26, dt); f.yaw = HEADING + this.turn;
      if (this.crouch <= 0) this.jump();
      return;
    }
    let turn = to.turn;
    if (this.look.place) { const [x, z] = this.look.place; turn = THREE.MathUtils.radToDeg(Math.atan2(x - f.x, -(z - f.z)) - HEADING); }
    // Now and then it shifts its weight and looks elsewhere, so the picture never freezes.
    const restless = still ? 0 : Math.sin(Math.floor(this.time / 5.5) * 2.4) * 14;
    const wanted = degToRad(((turn + restless + 540) % 360) - 180), off = Math.atan2(Math.sin(wanted - this.turn), Math.cos(wanted - this.turn));
    const swing = still ? off : THREE.MathUtils.clamp(off * 3, -2.6, 2.6) * dt;
    this.turn += Math.abs(swing) > Math.abs(off) ? off : swing;
    const before = this.along;
    this.along = still ? to.along : ease(this.along, to.along, 2.6, dt);
    this.raised = ease(this.raised, this.screen === 'archive' ? PILE_HEIGHT : 0, still ? 1e3 : 9, dt);
    this.pile.visible = this.screen === 'archive' || this.raised > 0.02;
    const asleep = !still && this.screen === 'title' && this.idle > DOZE_AFTER;
    this.low = ease(this.low, asleep ? 1 : to.low, 1.6, dt);
    const spot = onStage(this.along, FEET + this.raised, 0), step = dt > 0 ? Math.abs(this.along - before) / dt : 0;
    f.x = spot.x; f.y = spot.y; f.z = spot.z;
    f.yaw = HEADING + this.turn;
    f.speed = Math.min(1.2, step);
    f.stride += (f.speed * 9 + Math.min(3, Math.abs(swing) / Math.max(dt, 1e-3)) * 2.4) * dt;
    f.jolt = Math.max(f.jolt, this.low * 0.85);
    this.host(dt, still);
  }

  /** After the chase camera has had its say. */
  film(dt: number, still: boolean) {
    const { camera } = this;
    if (!this.seated) {
      if (this.swoop >= 1) return;
      this.swoop = still ? 1 : Math.min(1, this.swoop + dt / SWOOP);
      const t = smootherstep(this.swoop, 0, 1);
      camera.position.lerpVectors(this.from, camera.position, t);
      camera.quaternion.slerpQuaternions(this.facing, camera.quaternion, t);
      camera.fov = this.fromView + (camera.fov - this.fromView) * t;
      this.offset(this.aside * (1 - t), this.lift * (1 - t));
      if (this.swoop >= 1) this.set.visible = false;
      return;
    }
    const to = forScreen(this.aimed(), innerWidth, innerHeight), now = this.fresh || still;
    for (const key of Object.keys(to) as (keyof Shot)[]) this.shot[key] = now ? to[key] : ease(this.shot[key], to[key], PACE, dt);
    this.fresh = false;
    const { right, up, back, yaw, pitch, fov, aside, lift } = this.shot, sway = still ? 0 : 1;
    const spot = onStage(right + Math.sin(this.time * 0.23) * 0.035 * sway, up + Math.sin(this.time * 0.31) * 0.018 * sway, -back);
    camera.position.set(spot.x, spot.y, spot.z);
    camera.rotation.set(degToRad(pitch + Math.sin(this.time * 0.19) * 0.12 * sway), -(HEADING + degToRad(yaw + Math.sin(this.time * 0.17) * 0.2 * sway)), 0, 'YXZ');
    camera.fov = fov;
    this.offset(aside, lift);
  }

  /** Tasks and today's paper look for their place in the real city. */
  private aimed(): Framing {
    const base = SHOTS[this.screen], { place } = this.look;
    if (!place || (this.screen !== 'tasks' && this.screen !== 'daily')) return base;
    const [x, z] = place, eye = onStage(base.right, base.up, -base.back), away = Math.hypot(x - eye.x, z - eye.z);
    let yaw = THREE.MathUtils.radToDeg(Math.atan2(x - eye.x, -(z - eye.z)) - HEADING);
    yaw = ((yaw + 540) % 360) - 180;
    // Behind the camera stands the tower: such places are only hinted at.
    if (Math.abs(yaw) > 55) return { ...base, yaw: base.yaw + Math.sign(yaw) * 14 };
    const pitch = THREE.MathUtils.radToDeg(Math.atan2(this.city.heights.surface(x, z) + 4 - eye.y, away)), share = this.screen === 'daily' ? 0.35 : 1;
    return { ...base, yaw: base.yaw + (yaw - base.yaw) * share, pitch: base.pitch + (pitch - base.pitch) * share, fov: base.fov + (lens(away) - base.fov) * share };
  }

  private offset(aside: number, lift: number) {
    this.aside = aside; this.lift = lift;
    if (Math.abs(aside) + Math.abs(lift) < 0.001) this.camera.clearViewOffset();
    else this.camera.setViewOffset(innerWidth, innerHeight, -aside * innerWidth, lift * innerHeight, innerWidth, innerHeight);
    this.camera.updateProjectionMatrix();
  }

  private jump() {
    const f = this.flight, { camera } = this;
    this.dismiss();
    this.from.copy(camera.position); this.facing.copy(camera.quaternion); this.fromView = camera.fov;
    this.swoop = 0; this.seated = false; this.along = 0; this.raised = this.low = 0; this.pile.visible = false;
    f.yaw = TAKE_OFF; f.perched = false; f.speed = 10; f.pitch = 0.35; f.y += 0.5; f.settle = -0.5; f.landing = 0.5; f.flapping = 1; f.beat = 0.4; f.jolt = 0;
    this.turn = degToRad(ACTS.title.turn);
    this.onFly!(); this.onFly = null;
  }

  /** Another pigeon flies in and sits down next to the player's. */
  private invite(id: BirdId | null) {
    const model = id ? this.loft.model(id) : null;
    if (this.guest?.model === model) return;
    this.dismiss();
    if (!model || model === this.loft.current) return;
    this.guest = { model, flight: { ...startFlight(0, 0, 0, HEADING), speed: 9, landing: 1 }, arrived: 0 };
    model.object.visible = true;
  }
  /** Shows a locked bird as an outline. */
  veil(dark: boolean) { if (this.guest) this.loft.shade(this.guest.model, dark); }
  private dismiss() { if (this.guest) { this.guest.model.object.visible = this.guest.model === this.loft.current; this.guest = null; } }

  private host(dt: number, still: boolean) {
    if (!this.guest) return;
    const { model, flight: g } = this.guest;
    const t = (this.guest.arrived = still ? 1 : Math.min(1, this.guest.arrived + dt / GUEST)), gone = (1 - t) ** 2;
    const spot = onStage(-0.32 + gone * 1.6, FEET + gone * 1.9 + Math.sin(t * Math.PI) * 0.12, gone * 4.2);
    g.x = spot.x; g.y = spot.y; g.z = spot.z;
    g.perched = t >= 1; g.speed = g.perched ? 0 : 9; g.flapping = 1 - t * 0.3; g.beat = g.perched ? 0 : 0.25; g.wing += dt * 24;
    g.yaw = HEADING + Math.PI + 0.5 - t * 1.15; g.pitch = gone * 0.3;
    if (g.perched) { g.jolt = Math.max(0, g.jolt - dt * 2.5); g.pitch = 0; }
    model.update(g, dt);
  }
}
