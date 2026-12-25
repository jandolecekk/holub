import * as THREE from 'three';
import { DAZE, type Flight, type Surroundings } from './flight.ts';
import { motion } from './motion.ts';
import { clearShare, HEADROOM, MARGIN, standShare } from './sight.ts';
import { cameraTuning as tuning } from './tuning.ts';

const { clamp, lerp, degToRad } = THREE.MathUtils;
/** Everything turns around a point this far above the pigeon, which is still in the open when the pigeon hugs a roof. */
const ABOVE = 0.35;
/** Hardest bank and steepest dive of the flight, see flight.ts. */
const BANK = 0.95, CRUISE = 15, TOP = 42;
/** Higher than this the camera would look straight down and lose its sense of direction. */
const ZENITH = 1.5;
/** Extra climb and swing to choose from when a wall is in the way: up, a little aside, far round, and down under a bridge. */
const DETOURS: [lift: number, swing: number][] = [
  [0, 0], [0.2, 0], [0.4, 0], [0.65, 0], [0.95, 0], [1.2, 0], [0.1, 0.35], [0.1, -0.35], [0.45, 0.35], [0.45, -0.35], [0.2, 0.8], [0.2, -0.8], [0.6, 0.8], [0.6, -0.8], [0.4, 1.5], [0.4, -1.5], [0.8, 1.5], [0.8, -1.5], [0.4, 2.3], [0.4, -2.3], [-0.25, 0], [-0.5, 0],
];

/**
 * A critically damped spring: the fastest way to a goal without swinging past it. Solved exactly for a goal
 * that moves evenly during the frame, so 30 and 120 frames per second trace the same path.
 */
class Spring {
  value = 0; speed = 0; private goal = 0;

  set(value: number) { this.value = this.goal = value; this.speed = 0; }

  step(goal: number, rate: number, dt: number): number {
    if (dt <= 0) return this.value;
    const drift = (goal - this.goal) / dt, behind = (2 * drift) / rate;
    const offset = this.value - this.goal + behind, slip = this.speed - drift, fade = Math.exp(-rate * dt), pull = slip + rate * offset;
    this.value = goal - behind + (offset + pull * dt) * fade;
    this.speed = drift + (slip - rate * pull * dt) * fade;
    this.goal = goal;
    return this.value;
  }
}

/**
 * Hangs behind the pigeon on a stick. The stick moves with the pigeon exactly, so the bird is steady in the picture at
 * any speed; only surprises (a take-off, a wall, a hop onto a ledge) are swallowed by springs. Position and view both
 * come from the same few springs, so nothing can jump when the pigeon sits down, dives or leaves a roof.
 */
export class ChaseCamera {
  readonly camera = new THREE.PerspectiveCamera(tuning.fieldOfView, 1, 0.1, 12000);
  /** While true the camera swings round and shows the pigeon from the front. */
  lookBack = false;
  private started = false; private time = 0; private idle = 0;
  private x = 0; private y = 0; private z = 0; private vx = 0; private vy = 0; private vz = 0;
  /** How far the stick trails behind the pigeon after a sudden change of speed. */
  private readonly lagX = new Spring(); private readonly lagY = new Spring(); private readonly lagZ = new Spring();
  /** 0 flying to 1 sitting, 0 awake to 1 dizzy, 0 cruising to 1 at top speed. */
  private readonly seat = new Spring(); private readonly daze = new Spring(); private readonly pace = new Spring();
  private readonly heading = new Spring(); private readonly tip = new Spring(); private readonly bank = new Spring(); private readonly fov = new Spring();
  private readonly lift = new Spring(); private readonly swing = new Spring(); private readonly turnedAway = new Spring(); private readonly reach = new Spring();
  private readonly above = new Spring();
  private detour = 0; private patience = 0; private portrait = 0;
  /** The stick of this frame. */
  private readonly origin = new THREE.Vector3(); private readonly ahead = new THREE.Vector3(); private readonly spot = new THREE.Vector3();
  private distance = 0; private elevation = 0;

  constructor() { this.camera.rotation.order = 'YXZ'; }

  update(f: Flight, world: Surroundings, dt: number) {
    this.time += dt;
    // Also covers a pigeon that was put somewhere else without a reset.
    const now = !this.started || Math.hypot(f.x - this.x, f.z - this.z) > 12, { origin } = this;
    if (now) this.settle(f);
    else this.follow(f, dt);
    this.x = f.x; this.y = f.y + f.settle; this.z = f.z;
    // Right under a bridge there may be no air above the pigeon.
    const roof = this.y + ABOVE * 2;
    this.above.step(world.surface(f.x, f.z, roof) > roof ? 0 : ABOVE, 10, dt);
    if (now) this.above.set(ABOVE);
    if (world.surface(f.x, f.z, this.y + this.above.value) > this.y + this.above.value) this.above.set(0);
    origin.set(this.x, this.y + this.above.value, this.z);

    const seat = this.seat.value, pitch = this.tip.value;
    this.distance = lerp(tuning.distance + this.pace.value * tuning.pullBackDistance, tuning.perchedDistance, seat);
    // In a dive it climbs above the path, so the back and the place it dives at are both in the picture.
    this.elevation = degToRad(tuning.elevation) - pitch * (pitch < 0 ? 0.95 : 0.3) * (1 - seat);

    this.chooseDetour(world, now, dt);
    // No room for the portrait after all: stay with the detour instead of wavering between the two.
    if (this.detour !== 0) this.portrait = 0;
    const [lift, swing] = DETOURS[this.detour];
    if (now) { this.lift.set(lift); this.swing.set(swing); this.turnedAway.set(0); }
    else {
      this.lift.step(lift, Math.abs(lift) > Math.abs(this.lift.value) ? 9 : 3.5, dt);
      this.swing.step(swing, Math.abs(swing) > Math.abs(this.swing.value) ? 7 : 3.5, dt);
      // Once settled, drift round to a three-quarter view that shows the face.
      const resting = this.idle > 1.2;
      if (!resting) this.portrait = 0;
      else if (this.idle - dt <= 1.2) this.portrait = this.portraitSide(world);
      this.turnedAway.step(this.lookBack ? Math.PI : this.portrait, this.lookBack ? 10 : resting ? 1.4 : 5, dt);
    }

    this.place(this.spot, 1, 0, 0);
    const room = this.stand(world, this.spot, MARGIN + 0.1, HEADROOM + 0.1);
    if (now) this.reach.set(room);
    else this.reach.step(Math.max(room, 0.25), room < this.reach.value ? 14 : 2.5, dt);
    this.reach.value = clamp(this.reach.value, 0, 1);
    this.stayOut(world);
    this.look(f);
    this.started = true;
  }

  reset() { this.started = false; this.detour = 0; this.idle = 0; this.patience = 0; }

  /** Straight to where the springs would end up. */
  private settle(f: Flight) {
    for (const lag of [this.lagX, this.lagY, this.lagZ, this.daze]) lag.set(0);
    this.velocity(f);
    this.seat.set(f.perched ? 1 : 0); this.pace.set(speedShare(f)); this.heading.set(f.yaw); this.tip.set(f.pitch); this.bank.set(f.roll);
    this.fov.set(this.wantedView(f));
  }

  private follow(f: Flight, dt: number) {
    if (dt <= 0) return;
    const { vx, vy, vz } = this, rate = tuning.stiffness;
    this.velocity(f);
    // A change of speed pushes the stick back like a weight on a spring: a steady speed, however high, does not.
    const give = -1 / (rate * rate * dt);
    this.lagX.step((this.vx - vx) * give, rate, dt); this.lagZ.step((this.vz - vz) * give, rate, dt); this.lagY.step((this.vy - vy) * give, rate, dt);
    // Whatever height the speed cannot explain was a hop onto a ledge or a bump in the roof. The camera takes it slowly.
    // The simulation runs in steps of its own, so a frame may hold a little more or less of it than dt.
    const rise = f.y + f.settle - this.y, span = dt + 0.01, up = Math.max(0, vy, this.vy) * span + 0.01, down = Math.min(0, vy, this.vy) * span - 2.2 * span;
    this.lagY.value -= rise - clamp(rise, down, up);

    const dizzy = f.dazed > 0;
    this.idle = f.perched && f.speed < 0.2 ? this.idle + dt : 0;
    this.seat.step(f.perched ? 1 : 0, 4.5, dt); this.daze.step(dizzy ? 1 : 0, dizzy ? 12 : 2.5, dt); this.pace.step(speedShare(f), 2.5, dt);
    // A dizzy pigeon spins round; the camera watches from where it was and follows later.
    // In a turn the goal is a little ahead, by as much as the spring stays behind.
    this.heading.step(f.yaw + (dizzy ? 0 : (f.roll * 3.2) / rate), lerp(rate, 1.2, clamp(this.daze.value, 0, 1)), dt);
    this.tip.step(f.pitch, 5, dt); this.bank.step(dizzy ? 0 : f.roll, 8, dt);
    this.fov.step(this.wantedView(f), 3.5, dt);
  }

  private velocity(f: Flight) {
    const level = Math.cos(f.pitch) * f.speed;
    if (f.dazed > 0) { this.vx = f.knockX; this.vz = f.knockZ; this.vy = -4 * (1 - f.dazed / DAZE); }
    else { this.vx = Math.sin(f.yaw) * level; this.vz = -Math.cos(f.yaw) * level; this.vy = f.perched ? 0 : Math.sin(f.pitch) * f.speed; }
  }

  private wantedView(f: Flight) { return f.perched ? tuning.perchedFieldOfView : tuning.fieldOfView + (speedShare(f) + f.near * 0.3) * tuning.pullBackView; }

  /** End of the stick, or a share of it. */
  private place(out: THREE.Vector3, reach: number, lift: number, swing: number) {
    const angle = this.heading.value + this.turnedAway.value + this.swing.value + swing, height = Math.min(ZENITH, this.elevation + this.lift.value + lift);
    return this.at(out, this.origin, reach, height, angle);
  }

  private at(out: THREE.Vector3, from: THREE.Vector3, reach: number, height: number, angle: number) {
    const level = Math.cos(height) * this.distance;
    return out.set(
      from.x + (soft(this.lagX.value) - Math.sin(angle) * level) * reach,
      from.y + (soft(this.lagY.value) + Math.sin(height) * this.distance) * reach,
      from.z + (soft(this.lagZ.value) + Math.cos(angle) * level) * reach,
    );
  }

  private stand(world: Surroundings, to: THREE.Vector3, margin = MARGIN, headroom = HEADROOM) { const o = this.origin; return standShare(world, o.x, o.y, o.z, to.x, to.y, to.z, margin, headroom); }

  /** The side with enough room to see the face from, in radians round the pigeon, or 0. Chosen once per rest. */
  private portraitSide(world: Surroundings): number {
    if (this.detour !== 0) return 0;
    for (const side of [1.05, -1.05]) if (this.stand(world, this.at(this.spot, this.origin, 1, this.elevation, this.heading.value + side), MARGIN + 0.1, HEADROOM + 0.1) === 1) return side;
    return 0;
  }

  /** How bad a detour is: walls in the way now and a moment later, and how far it is from the usual view. */
  private cost(world: Surroundings, i: number): number {
    const [lift, swing] = DETOURS[i], { origin, ahead, spot } = this, height = Math.min(ZENITH, this.elevation + lift), angle = this.heading.value + (swing || this.turnedAway.value);
    let cost = Math.abs(lift) + Math.abs(swing) * 0.9 + (i === this.detour ? 0 : 0.12);
    this.at(spot, origin, 1, height, angle);
    cost += 3 * (1 - clearShare(world, origin.x, origin.y, origin.z, spot.x, spot.y, spot.z, MARGIN + 0.1));
    ahead.set(origin.x + this.vx * 0.22, origin.y + this.vy * 0.22, origin.z + this.vz * 0.22);
    if (world.surface(ahead.x, ahead.z, ahead.y) > ahead.y) return cost;
    this.at(spot, ahead, 1, height, angle);
    return cost + 2 * (1 - clearShare(world, ahead.x, ahead.y, ahead.z, spot.x, spot.y, spot.z, MARGIN + 0.1));
  }

  /** Goes round a wall at once, but comes back only after a moment, so it never flickers. */
  private chooseDetour(world: Surroundings, now: boolean, dt: number) {
    this.patience -= dt;
    const current = this.cost(world, this.detour);
    if (this.detour === 0 && current < 0.02) return;
    let best = this.detour, least = current;
    for (let i = 0; i < DETOURS.length; i++) { const cost = i === this.detour ? current : this.cost(world, i); if (cost < least) { best = i; least = cost; } }
    if (best === this.detour) return;
    const [lift, swing] = DETOURS[this.detour], blocked = current - Math.abs(lift) - Math.abs(swing) * 0.9 > 0.3;
    if (!now && !blocked && this.patience > 0) return;
    this.detour = best; this.patience = 0.35;
  }

  /**
   * The springs are usually out of a wall in time. When not, take the smallest step into the open: up, aside or closer,
   * and carry on smoothly from there.
   */
  private stayOut(world: Surroundings) {
    const { spot, reach, lift, swing } = this, r = reach.value;
    this.place(spot, r, 0, 0);
    const room = this.stand(world, spot);
    if (room >= 1) return;
    const long = this.distance * r;
    // Closer than a metre and a bit the wings fill the picture, so that costs extra.
    let least = long * (1 - room) + 3 * Math.max(0, 1.3 - long * room), up = 0, aside = 0, share = room;
    const tryOut = (lifted: number, swung: number, far: number) => {
      const move = far * (long + 1.6);
      if (move >= least) return true;
      this.place(spot, r, lifted, swung);
      if (this.stand(world, spot) < 1) return false;
      least = move; up = lifted; aside = swung; share = 1;
      return true;
    };
    const top = ZENITH - this.elevation - lift.value;
    for (const [dl, ds] of WAYS_OUT) for (let k = 1; k <= 30; k++) {
      const a = k * 0.05;
      if (dl * a > top || tryOut(dl * a, ds * a, a)) break;
    }
    if (up) { lift.value += up; lift.speed = 0; }
    if (aside) { swing.value += aside; swing.speed = 0; }
    if (share < 1) { reach.value = r * share; reach.speed = Math.min(0, reach.speed); }
    this.place(spot, reach.value, 0, 0);
  }

  private look(f: Flight) {
    const { camera, spot, time } = this, far = this.distance * this.reach.value, height = Math.min(ZENITH, this.elevation + this.lift.value), seat = this.seat.value;
    camera.position.copy(spot);
    const calm = motion.reduced, bank = this.bank.value / BANK, climb = Math.max(0, this.tip.value);
    // Seen from the side, the view still leans towards where the pigeon is going.
    const yaw = this.heading.value + this.turnedAway.value + this.swing.value - clamp(this.swing.value * 0.3, -0.25, 0.25) + bank * degToRad(tuning.turnLead);
    const down = Math.atan2(Math.sin(height) * far + this.above.value, Math.cos(height) * far) - degToRad(tuning.framing) * (1 - seat * 0.5) - climb * 0.12;
    camera.rotation.set(-down, -yaw, calm ? 0 : -bank * degToRad(tuning.tilt));
    camera.fov = calm ? tuning.fieldOfView : this.fov.value;
    camera.updateProjectionMatrix();
    if (calm) return;
    const fast = speedShare(f), shake = tuning.shake * (fast * fast * 0.006 + f.near * 0.01 + f.jolt * f.jolt * 0.05);
    if (shake < 0.0003) return;
    camera.rotateX(shake * (Math.sin(time * 47) + Math.sin(time * 71 + 1)) * 0.5);
    camera.rotateY(shake * (Math.sin(time * 53 + 2) + Math.sin(time * 83)) * 0.5);
    camera.rotateZ(shake * Math.sin(time * 39) * 0.6);
  }
}

const WAYS_OUT = [[1, 0], [0, 1], [0, -1], [0.7, 0.7], [0.7, -0.7], [-1, 0]] as const;
const speedShare = (f: Flight) => clamp((f.speed - CRUISE) / (TOP - CRUISE), 0, 1);
/** Small shifts pass unchanged, large ones never take the pigeon out of the picture. */
const soft = (lag: number) => Math.tanh(lag / 0.9) * 0.9;
