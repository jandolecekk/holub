import * as THREE from 'three';
import { billGeometry, cereGeometry, clawGeometry, eyeGeometry, footGeometry, limb, skullGeometry, Torso } from './body.ts';
import { DAZE, FEET, type Flight } from './flight.ts';
import { plumageMaterial } from './plumage.ts';
import { eyeTexture } from './textures.ts';
import { BLUE_BAR, type PigeonVariant } from './variants.ts';
import { Flapper, spring } from './wingbeat.ts';
import { Wings, type WingPose } from './wings.ts';

/** The model is in metres of a real rock dove (34 cm long, 67 cm span), drawn bigger so it reads well from the camera. */
const SCALE = 2.6;
/** Body height when standing, relative to the simulated middle, and where the legs leave it. */
const STAND = -0.036, HIP = -0.068;
/** Reach of a beat in radians, in fast level flight and in a hard climb. */
const EASY = 0.62, HARD = 1;
/** Wings start to close at this dive angle and are shut at the second one, in radians. The simulation dives at up to 1.15. */
const CLOSE = 0.7, SHUT = 1;
/** Dives are drawn this much flatter than they are, so the camera sees a pigeon and not a ball with a beak. */
const FLATTER = 0.36;
/** Seconds to put the wings away after landing, and to have them open again. */
const FOLDING = 0.4, OPENING = 0.13;

const { lerp, clamp, smoothstep } = THREE.MathUtils;
const ease = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
/** The same number for the same moment, so glances look random but need no memory. */
const chance = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

export class PigeonModel {
  readonly object = new THREE.Group();
  readonly wings: Wings;
  private readonly body = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly eyes: THREE.Mesh[] = [];
  private readonly lids: THREE.Mesh[] = [];
  private readonly legs: { hip: THREE.Group; foot: THREE.Group; side: number }[] = [];
  private readonly torso: Torso;
  private readonly pose: WingPose = { fold: 0, sweep: 0, phase: 0, beat: 0, reach: EASY, raise: 0.1, turn: 0, load: 0, spread: 0, flutter: 0, time: 0, fan: 0, rudder: 0, elevator: 0, puff: 0 };
  private readonly build = new THREE.Vector3(1, 1, 1);
  private stand = 0; private time = 0; private squash = 0;
  private readonly flapper = new Flapper();
  /** What the last frame saw, to notice a restart, a touchdown and how fast things change. */
  private last: Flight | null = null; private wing = 0; private rolled = 0; private pitched = 0; private wasPerched = false;
  private readonly roll = { x: 0, v: 0 }; private readonly pitch = { x: 0, v: 0 }; private readonly crouch = { x: 0, v: 0 };
  private rollRate = 0; private pitchRate = 0; private steer = 0; private rudder = 0; private pull = 0; private effort = 0;
  private flare = 0; private sweep = 0; private shut = 0; private closed = 0; private grounded = 0; private fan = 0; private gear = 0;
  private readonly carried = new THREE.Quaternion(); private readonly gaze = new THREE.Quaternion(); private readonly angles = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly look = { x: 0, y: 0, z: 0 };

  constructor(variant: PigeonVariant = BLUE_BAR) {
    const { plumage: look } = variant;
    this.wings = new Wings(look); this.torso = new Torso(look);
    const plumage = plumageMaterial(look), torso = new THREE.Mesh(this.torso.geometry, plumage);
    torso.frustumCulled = false;
    const horn = new THREE.MeshStandardMaterial({ color: look.bill, roughness: 0.42 }), cere = new THREE.MeshStandardMaterial({ color: look.cere, roughness: 0.95 });
    const skin = new THREE.MeshStandardMaterial({ color: 0x7d7a80, roughness: 0.8 }), eye = new THREE.MeshPhysicalMaterial({ map: eyeTexture(look.iris), roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.03 });
    this.head.add(new THREE.Mesh(skullGeometry(look), plumage), new THREE.Mesh(billGeometry(), horn), new THREE.Mesh(cereGeometry(), cere));
    for (const side of [-1, 1]) {
      const ball = new THREE.Mesh(eyeGeometry(side), eye), lid = new THREE.Mesh(new THREE.SphereGeometry(0.0051, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateZ(side * -Math.PI / 2), skin);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0041, 0.0004, 8, 28).rotateY(Math.PI / 2), skin);
      for (const part of [ball, lid]) part.position.set(side * 0.0119, 0.0022, -0.0075);
      ring.position.set(side * 0.0146, 0.0022, -0.0077); ring.rotation.set(0, side * 0.12, side * 0.1);
      this.eyes.push(ball); this.lids.push(lid); this.head.add(ball, lid, ring);
    }

    const scales = new THREE.MeshStandardMaterial({ color: look.legs, roughness: 0.62 }), down = new THREE.MeshStandardMaterial({ color: look.belly, roughness: 0.95 });
    for (const side of [-1, 1]) {
      const hip = new THREE.Group(), foot = new THREE.Group();
      hip.position.set(side * 0.0165, HIP, 0.008);
      hip.add(new THREE.Mesh(limb([[0, 0.016, -0.004, 0.0135], [0, 0.002, 0.001, 0.0115], [0, -0.014, 0.006, 0.0075], [0, -0.026, 0.0095, 0.0036]]), down));
      hip.add(new THREE.Mesh(limb([[0, -0.022, 0.009, 0.0024], [0, -0.03, 0.0105, 0.0027], [0, -0.045, 0.0055, 0.0019], [0, -0.0612, 0, 0.0024]]), scales));
      foot.add(new THREE.Mesh(footGeometry(), scales), new THREE.Mesh(clawGeometry(), horn)); hip.add(foot);
      this.object.add(hip); this.legs.push({ hip, foot, side });
    }
    this.body.add(torso, this.head, this.wings.object);
    this.object.add(this.body);
    this.object.traverse((part) => { if (part instanceof THREE.Mesh) { part.castShadow = true; part.receiveShadow = true; } });
    const { size, width, depth } = variant.build;
    // Feet stay on the simulated ground: only the body gets broader or deeper, the legs keep their length.
    this.object.scale.setScalar(SCALE * size);
    this.build.set(width, depth, 1);
    this.object.rotation.order = 'YXZ';
  }

  /** The beat as it is drawn, so the wings can be heard when they are seen. */
  get wingbeat(): { beats: number; strength: number } { return this.flapper; }

  update(f: Flight, dt: number) {
    if (f !== this.last) this.begin(f);
    this.time += dt;
    const { time, pose, flapper } = this, dazed = f.dazed / DAZE, walking = f.perched ? clamp(f.speed / 0.8, 0, 1) : 0;
    this.stand = ease(this.stand, f.perched ? 1 : 0, f.perched ? 9 : 14, dt);
    this.squash = dazed > 0.82 ? 1 : ease(this.squash, f.perched ? f.jolt * 0.6 : 0, 9, dt);
    this.feel(f, dt);
    const { stand, steer, pull, sweep, shut } = this, air = 1 - stand, flare = this.flare * air, flat = this.squash * air;

    // The wings answer the button at once but rest between bursts; the simulated phase only sets the pace.
    const moved = f.wing - this.wing;
    this.wing = f.wing;
    flapper.update(dt, moved > 0 && moved < 3 ? moved * (1 + flare * 0.45) : 0, f.perched ? 0 : f.beat, f.pitch, f.speed, !f.perched && (dazed > 0 || flare > 0.3));
    const effort = Math.max(smoothstep(f.pitch, 0.28, 0.62), 1 - smoothstep(f.speed, 9, 16));
    this.effort = ease(this.effort, effort, 6, dt);
    pose.phase = flapper.phase; pose.beat = flapper.strength * air * (1 - flat) * (1 - shut);
    pose.reach = lerp(EASY, HARD, this.effort) * (1 - flare * 0.5);

    // The simulation keeps the feet on the ground, the slope tilts what stands on them. Springs give the body weight.
    const stiff = dazed > 0 ? 34 : 17, roll = spring(this.roll, f.roll, stiff, 0.72, dt), tilt = spring(this.pitch, f.pitch, stiff, 0.8, dt), crouch = spring(this.crouch, 0, 13, 0.62, dt);
    const drawn = tilt * (1 - FLATTER * smoothstep(-tilt, 0.2, 1.1));
    this.object.position.set(f.x, f.y + f.settle, f.z);
    this.object.rotation.set(drawn + Math.atan(f.slopeAhead) * 0.55 * stand, -f.yaw, -roll + Math.atan(f.slopeRight) * 0.55 * stand);

    // The push down lifts the body, which is highest just after the wings reach the bottom.
    const heave = Math.sin(flapper.phase - 0.5) * -0.012 * pose.beat * pose.reach, nod = Math.sin(flapper.phase - 1.1) * -0.06 * pose.beat * pose.reach;
    // Once the wings are away, one small shuffle settles them.
    const settling = clamp((this.grounded - 0.5) / 0.42, 0, 1), shuffle = Math.sin(settling * Math.PI) ** 2;
    const step = Math.sin(f.stride), sink = crouch * 0.018 * stand;
    this.body.rotation.set(0.62 * flare + nod + stand * (0.42 + walking * -0.14) + this.squash * 0.25 - crouch * 0.12 * stand, 0, step * 0.07 * walking + shuffle * Math.sin(settling * Math.PI * 4) * 0.06);
    this.body.position.set(0, STAND * stand + Math.abs(Math.cos(f.stride)) * 0.004 * walking - this.squash * 0.016 * stand - sink + heave, 0);
    this.body.scale.set(1 + flat * 0.25, 1 + flat * 0.25 + Math.sin(time * 2.2) * 0.012 * stand, 1 - flat * 0.4).multiply(this.build);

    const away = smoothstep(this.closed, 0, 1) * (1 - smoothstep(dazed, 0.05, 0.35) * 0.35) - shuffle * 0.07;
    pose.fold = Math.max(away, shut * 0.96);
    pose.sweep = Math.max(sweep, shut) * (1 - flare); pose.turn = steer * air * (1 - shut);
    pose.raise = 0.15 + flare * 0.42 + pull * 0.24 + clamp(f.pitch, 0, 0.6) * 0.12 - sweep * 0.08 + flat * 0.4;
    pose.load = Math.max(pull, Math.abs(roll) * 0.35) * air; pose.spread = Math.max(flare, pull * 0.4);
    pose.flutter = (0.12 + smoothstep(f.speed, 14, 34) * 0.88) * air; pose.time = time;
    pose.fan = this.fan * (1 - stand * 0.95);
    pose.rudder = this.rudder * air;
    pose.elevator = lerp(clamp(f.pitch * 0.12, -0.12, 0.12) * (1 - shut) - flare * 0.42 + pull * 0.2, 0.16, stand) - nod * 1.8;
    pose.puff = clamp(dazed * 0.9 + f.jolt * 0.2 + shuffle * 0.2, 0, 0.8);
    this.wings.pose(pose);

    this.poseHead(f, walking, flare, dazed, heave, nod, drawn, dt);
    this.poseLegs(f, walking, flare, crouch * stand);
    this.object.updateMatrixWorld();
  }

  /** A new flight starts settled, without swinging over from the old one. */
  private begin(f: Flight) {
    this.last = f; this.wasPerched = f.perched; this.wing = f.wing;
    this.stand = this.closed = this.gear = f.perched ? 1 : 0; this.grounded = f.perched ? 9 : 0;
    this.roll.x = this.rolled = f.roll; this.pitch.x = this.pitched = f.pitch;
    this.roll.v = this.pitch.v = this.crouch.x = this.crouch.v = this.rollRate = this.pitchRate = this.steer = this.rudder = this.pull = this.flare = this.sweep = this.shut = this.fan = this.effort = this.squash = 0;
    this.flapper.reset();
  }

  /** What the bird is up to, eased: how it steers, brakes, dives and pulls out. */
  private feel(f: Flight, dt: number) {
    if (!(dt > 0)) return;
    this.rollRate = ease(this.rollRate, (f.roll - this.rolled) / dt, 25, dt); this.rolled = f.roll;
    this.pitchRate = ease(this.pitchRate, (f.pitch - this.pitched) / dt, 25, dt); this.pitched = f.pitch;
    const airborne = !f.perched, steady = airborne && f.dazed === 0 ? 1 : 0;
    if (f.perched && !this.wasPerched) this.crouch.v += 15 + f.jolt * 18;
    this.wasPerched = f.perched;
    this.grounded = airborne ? 0 : this.grounded + dt;
    this.closed = clamp(this.closed + (airborne ? -dt / OPENING : dt / FOLDING), 0, 1);

    // Roll follows the player with a delay; adding its rate gives back where the bird wants to go before the body gets there.
    this.steer = ease(this.steer, clamp(f.roll + this.rollRate / 5.5, -1, 1) * steady, 14, dt);
    this.rudder = ease(this.rudder, this.steer * -0.5, 5, dt);
    // Taking off starts with the brakes still on in the simulation, but a flapping bird is not landing.
    this.flare = ease(this.flare, f.beat > 0 || f.dazed > 0 ? 0 : f.landing * steady, f.beat > 0 ? 14 : 9, dt);

    // Legs that have reached the ground carry the bird at once.
    this.gear = ease(this.gear, f.perched ? 1 : this.flare, f.perched ? 30 : 14, dt);

    const down = -f.pitch, brave = (1 - f.landing) * steady, fast = smoothstep(f.speed, 15, 23);
    const shut = smoothstep(down, CLOSE, SHUT) * fast * brave, sweep = Math.max(smoothstep(down, 0.1, 0.8) * 0.85 * brave, smoothstep(f.speed, 15, 34) * 0.2);
    // Closing takes a moment, opening is a snap.
    this.shut = ease(this.shut, shut, shut > this.shut ? 6.5 : 13, dt);
    this.sweep = ease(this.sweep, sweep, sweep > this.sweep ? 7 : 11, dt);
    const pull = clamp((this.pitchRate - 0.6) / 2.6, 0, 1) * smoothstep(f.speed, 17, 27) * steady;
    this.pull = ease(this.pull, pull, pull > this.pull ? 18 : 3.5, dt);
    const fan = 0.1 + this.flare * 1.1 + this.pull * 0.9 + Math.abs(this.steer) * 0.5 + (1 - smoothstep(f.speed, 9, 17)) * 0.45 + Math.max(0, f.pitch) * 0.3 - smoothstep(f.speed, 18, 32) * 0.08;
    this.fan = ease(this.fan, clamp(fan, 0, 1) * (1 - this.shut), 10, dt);
  }

  /** Tip of a wing in world space. */
  wingTip(side: 0 | 1, out: THREE.Vector3) { return this.wings.object.localToWorld(out.copy(this.wings.tips[side])); }

  private poseHead(f: Flight, walking: number, flare: number, dazed: number, heave: number, sway: number, drawn: number, dt: number) {
    const { stand, time, look, head, shut } = this, air = 1 - stand;
    // Walking: the head waits in place while the body moves on, then snaps forward.
    const phase = (f.stride / Math.PI) % 1, bob = phase < 0.7 ? 1 - (phase / 0.7) * 2 : ((phase - 0.7) / 0.3) * 2 - 1;
    // Standing: a new pointless stare every second or so, and now and then a sideways tilt of deep thought.
    const glance = Math.floor(time * 0.9), idle = stand * (1 - walking) * (dazed > 0 ? 0 : 1), turn = chance(glance), tilt = chance(glance + 40);
    const nod = Math.max(0, Math.sin(time * 5.2)) ** 3 * (chance(glance + 80) > 0.45 ? 1 : 0);
    // Flying: eyes go into the turn before the body does, and down to where it wants to land or what it skims over.
    const low = f.perched ? 0 : f.near * (1 - Math.min(1, Math.abs(f.nearSide)));
    look.y = ease(look.y, (turn - 0.5) * 2.3 * idle - this.steer * 0.42 * air, lerp(12, 18, stand), dt);
    look.z = ease(look.z, (tilt > 0.68 ? (turn > 0.5 ? 0.65 : -0.65) : 0) * idle, 16, dt);
    look.x = ease(look.x, (tilt < 0.16 ? -0.35 : 0) * idle - (0.28 * flare + 0.16 * low) * air, lerp(8, 16, stand), dt);
    const dizzy = Math.min(1, dazed * 2), spin = time * 9;

    // The head is placed level with the world and then brought into the leaning body.
    const lean = this.body.rotation.x * Math.max(stand, flare * 0.6), cos = Math.cos(lean), sin = Math.sin(lean);
    const up = lerp(0.0175 + flare * 0.022, 0.083, stand) + Math.sin(spin) * 0.004 * dizzy;
    const ahead = lerp(0.114 - flare * 0.018 - shut * 0.004, 0.058, stand) + bob * 0.0135 * walking + nod * 0.012 * idle - this.squash * 0.02;
    // The neck takes up the bobbing of the body, so the eyes stay still in the air.
    const still = (heave + sway * ahead) * -0.9 * air;
    head.position.set(Math.cos(spin) * 0.009 * dizzy, up * cos - ahead * sin + still, -ahead * cos - up * sin);
    // Undo how the body is carried and look at the horizon instead. A neck cannot do all of it, and a dive needs the bill in the wind.
    const { object, body, angles } = this;
    this.carried.setFromEuler(angles.set(object.rotation.x, 0, object.rotation.z)).multiply(body.quaternion).invert();
    angles.set(drawn * lerp(0.22, 0.92, shut) * air - 0.06 * stand + look.x + Math.cos(spin) * 0.2 * dizzy, look.y, object.rotation.z * 0.18 * air + look.z + Math.sin(spin) * 0.35 * dizzy);
    head.quaternion.copy(this.carried).multiply(this.gaze.setFromEuler(angles));
    this.torso.follow(head, stand);

    // Dizzy eyes roll, each at its own pace; the lids droop with them.
    const blink = Math.max(Math.sin(time * 1.3) > 0.992 ? 1 : 0, dizzy * 0.42);
    this.eyes.forEach((eye, i) => {
      const side = i ? 1 : -1, swirl = spin * 1.4 + i * 2.4;
      eye.rotation.set(0, side * -0.1 + Math.cos(swirl) * 0.4 * dizzy, Math.sin(swirl) * 0.4 * dizzy);
      this.lids[i].rotation.z = side * Math.PI * lerp(0.8, 0, blink);
    });
  }

  private poseLegs(f: Flight, walking: number, flare: number, crouch: number) {
    const { stand } = this, away = smoothstep(1 - this.gear, 0, 0.8), slope = f.slopeAhead * 0.5 * stand, pace = walking * stand, bent = Math.max(0, crouch) * 0.55;
    for (const { hip, foot, side } of this.legs) {
      const swing = Math.sin(f.stride + (side > 0 ? Math.PI : 0)), lift = Math.max(0, Math.cos(f.stride + (side > 0 ? Math.PI : 0)));
      // Standing feet touch down exactly at the bottom of the simulated pigeon.
      const shin = lerp(-0.0615, -(FEET / this.object.scale.y) - HIP + 0.0016, stand);
      // Trailing back under the tail in flight, reaching forward to land.
      hip.rotation.set(-1.4 * away + 0.95 * flare * (1 - stand) + swing * 0.5 * pace + bent, 0, side * 0.1 * flare);
      // Legs bend to take the landing: the hip comes down and back while the foot stays where it is.
      hip.position.y = HIP + 0.042 * away + lift * 0.009 * pace + shin * (1 - Math.cos(bent));
      hip.position.z = 0.008 - shin * Math.sin(bent);
      foot.position.y = shin;
      foot.rotation.x = -1.1 * away - 0.6 * flare - swing * 0.5 * pace + slope * 0.4 + lift * 0.5 * pace - bent;
      // Fully tucked legs disappear in the belly feathers.
      hip.visible = away < 0.9;
      hip.scale.setScalar(lerp(1, 0.25, away));
    }
  }
}
