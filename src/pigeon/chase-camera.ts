import * as THREE from 'three';
import type { Flight, Surroundings } from './flight.ts';
import { motion } from './motion.ts';
import { clearShare } from './sight.ts';

const { clamp, lerp } = THREE.MathUtils;
const ease = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
/** Extra climb and swing tried in turn when a wall is in the way: up, to the sides, then almost overhead. */
const DETOURS: [lift: number, swing: number][] = [[0, 0], [0.35, 0], [0.2, 0.7], [0.2, -0.7], [0.8, 0], [0.4, 1.5], [0.4, -1.5], [1.15, 0]];

export class ChaseCamera {
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.1, 12000);
  private readonly aim = new THREE.Vector3(); private readonly wantedAim = new THREE.Vector3();
  private readonly anchor = new THREE.Vector3(); private readonly wanted = new THREE.Vector3(); private readonly smooth = new THREE.Vector3();
  private started = false; private time = 0;
  private swing = 0; private lift = 0; private reach = 1; private detour = 0; private patience = 0; private idle = 0; private fov = 60; private heading = 0; private focus = 5;

  update(f: Flight, world: Surroundings, dt: number) {
    this.time += dt;
    const { anchor, wanted, smooth, camera } = this, now = !this.started;
    const resting = f.perched && f.speed < 0.2;
    this.idle = resting ? this.idle + dt : 0;
    // Once settled, drift round to a three-quarter view that shows the face.
    const portrait = this.idle > 1.2 ? 1.05 : 0;

    anchor.set(f.x, f.y + (f.perched ? 0.35 : 0.4), f.z);
    const distance = f.perched ? 2.5 : 2.55 + Math.min(f.speed, 32) * 0.015 - f.landing * 0.3;
    const slope = f.perched ? 0.3 : 0.42 - f.pitch * (f.pitch < 0 ? 0.7 : 0.6);

    // A dizzy pigeon spins round; the camera watches from where it was and follows later.
    const turned = Math.atan2(Math.sin(f.yaw - this.heading), Math.cos(f.yaw - this.heading));
    this.heading = now ? f.yaw : this.heading + turned * (1 - Math.exp(-(f.dazed > 0 ? 1.2 : 14) * dt));

    this.chooseDetour(world, distance, slope, portrait, dt);
    const [lift, swing] = DETOURS[this.detour];
    this.lift = now ? lift : ease(this.lift, lift, 5, dt);
    this.swing = now ? swing : ease(this.swing, swing || portrait, swing ? 5 : portrait ? 1.1 : 4, dt);
    this.place(wanted, this.heading, distance, slope + this.lift, this.swing);
    if (now) smooth.copy(wanted); else smooth.lerp(wanted, 1 - Math.exp(-(f.perched ? 6 : 10) * dt));

    // Whatever the smoothing did, the camera itself never ends up behind a wall.
    const share = clearShare(world, anchor.x, anchor.y, anchor.z, smooth.x, smooth.y, smooth.z);
    this.reach = now || share < this.reach ? share : ease(this.reach, share, 3, dt);
    camera.position.copy(anchor).lerp(smooth, this.reach);
    // Squeezed against a steep roof there is no room at all: look from just above it.
    camera.position.y = Math.max(camera.position.y, world.surface(camera.position.x, camera.position.z, camera.position.y) + 0.3);

    const sin = Math.sin(this.heading), cos = Math.cos(this.heading), fast = clamp((f.speed - 16) / 24, 0, 1), focus = f.perched ? 0.35 : f.dazed > 0 ? 0.6 : lerp(5 - fast * 2, 1.2, f.landing) * this.reach;
    this.focus = now ? focus : ease(this.focus, focus, f.dazed > 0 ? 10 : 4, dt);
    const ahead = this.focus, pitch = f.pitch * 0.65;
    this.wantedAim.set(f.x + sin * ahead, f.y + (f.perched ? 0.12 : 0.3) + Math.sin(pitch) * ahead, f.z - cos * ahead);
    this.aim.lerp(this.wantedAim, now ? 1 : 1 - Math.exp(-12 * dt));
    camera.lookAt(this.aim);
    camera.rotateZ(-f.roll * 0.18);
    this.feelSpeed(f, dt);
    this.started = true;
  }

  reset() { this.started = false; this.detour = 0; this.idle = 0; }

  private place(out: THREE.Vector3, yaw: number, distance: number, elevation: number, swing: number) {
    const angle = yaw + swing, level = Math.cos(elevation) * distance;
    return out.set(this.anchor.x - Math.sin(angle) * level, this.anchor.y + Math.sin(elevation) * distance, this.anchor.z + Math.cos(angle) * level);
  }

  /** Keeps the current view while it works, and changes it only after a moment, so it never flickers. */
  private chooseDetour(world: Surroundings, distance: number, slope: number, portrait: number, dt: number) {
    const free = (i: number) => {
      const [lift, swing] = DETOURS[i], p = this.place(this.wanted, this.heading, distance, slope + lift, swing || portrait);
      return clearShare(world, this.anchor.x, this.anchor.y, this.anchor.z, p.x, p.y, p.z);
    };
    this.patience -= dt;
    if (this.patience > 0 && this.started && this.reach > 0.35) return;
    this.patience = 0.12;
    if (this.detour !== 0 && free(0) > 0.95) { this.detour = 0; this.patience = 0.4; return; }
    if (free(this.detour) > 0.7) return;
    let best = this.detour, share = free(best) + 0.1;
    for (let i = 0; i < DETOURS.length; i++) {
      const s = free(i);
      if (s > share) { best = i; share = s; }
      if (s > 0.95) break;
    }
    if (best !== this.detour) { this.detour = best; this.patience = 0.4; }
  }

  private feelSpeed(f: Flight, dt: number) {
    const { camera, time } = this, fast = clamp((f.speed - 16) / 24, 0, 1);
    const fov = motion.reduced ? 60 : (f.perched ? 50 : 58 + fast * 16 + f.near * 5);
    this.fov = motion.reduced ? fov : ease(this.fov, fov, f.perched ? 2.5 : 4, dt);
    camera.fov = this.fov;
    camera.updateProjectionMatrix();
    if (motion.reduced) return;
    const shake = fast * fast * 0.0035 + f.near * 0.007 + f.jolt * f.jolt * 0.035;
    if (shake < 0.0003) return;
    camera.rotateX(shake * (Math.sin(time * 47) + Math.sin(time * 71 + 1)) * 0.5);
    camera.rotateY(shake * (Math.sin(time * 53 + 2) + Math.sin(time * 83)) * 0.5);
    camera.rotateZ(shake * Math.sin(time * 39) * 0.6 + lerp(0, 0.03, f.near) * f.nearSide);
  }
}
