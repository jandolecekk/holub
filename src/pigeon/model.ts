import * as THREE from 'three';
import { billGeometry, cereGeometry, clawGeometry, eyeGeometry, footGeometry, limb, skullGeometry, Torso } from './body.ts';
import { DAZE, FEET, type Flight } from './flight.ts';
import { plumageMaterial } from './plumage.ts';
import { eyeTexture } from './textures.ts';
import { BLUE_BAR, type PigeonVariant } from './variants.ts';
import { Wings, type WingPose } from './wings.ts';

/** The model is in metres of a real rock dove (34 cm long, 67 cm span), drawn bigger so it reads well from the camera. */
const SCALE = 2.6;
/** Body height when standing, relative to the simulated middle, and where the legs leave it. */
const STAND = -0.036, HIP = -0.068;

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
  private readonly pose: WingPose = { fold: 0, sweep: 0, phase: 0, beat: 0, raise: 0.1, fan: 0, rudder: 0, elevator: 0, puff: 0 };
  private readonly build = new THREE.Vector3(1, 1, 1);
  private stand = 0; private tuck = 0; private time = 0; private squash = 0;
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

  update(f: Flight, dt: number) {
    this.time += dt;
    const { time, pose } = this, dazed = f.dazed / DAZE, walking = f.perched ? clamp(f.speed / 0.8, 0, 1) : 0;
    this.stand = ease(this.stand, f.perched ? 1 : 0, f.perched ? 9 : 14, dt);
    this.squash = dazed > 0.82 ? 1 : ease(this.squash, f.perched ? f.jolt * 0.6 : 0, 9, dt);
    const { stand } = this, flare = f.landing * (1 - stand), tuck = smoothstep(-f.pitch, 0.55, 1.1) * (1 - f.landing);
    this.tuck = ease(this.tuck, tuck, 8, dt);

    // The simulation keeps the feet on the ground, the slope tilts what stands on them.
    this.object.position.set(f.x, f.y + f.settle, f.z);
    // Dives are drawn a little flatter than they are, so the camera sees a pigeon and not a ball with a beak.
    this.object.rotation.set(f.pitch * (f.pitch < 0 ? 0.72 : 1) + Math.atan(f.slopeAhead) * 0.55 * stand, -f.yaw, -f.roll + Math.atan(f.slopeRight) * 0.55 * stand);

    const step = Math.sin(f.stride);
    this.body.rotation.set(0.5 * flare + stand * (0.42 + walking * -0.14) + this.squash * 0.25, 0, step * 0.07 * walking);
    this.body.position.set(0, STAND * stand + Math.abs(Math.cos(f.stride)) * 0.004 * walking - this.squash * 0.016 * stand + Math.sin(f.wing) * -0.008 * f.flapping * (1 - stand), 0);
    const flat = this.squash * (1 - stand);
    this.body.scale.set(1 + flat * 0.25, 1 + flat * 0.25 + Math.sin(time * 2.2) * 0.012 * stand, 1 - flat * 0.4).multiply(this.build);

    pose.fold = smoothstep(stand, 0.1, 0.95) * (1 - smoothstep(dazed, 0.05, 0.35) * 0.35);
    pose.beat = Math.max(f.flapping, flare * 0.75) * (1 - stand) * (1 - flat);
    pose.phase = f.wing; pose.sweep = this.tuck;
    pose.raise = 0.13 + Math.sin(time * 1.7) * 0.025 + flare * 0.3 + clamp(f.pitch, 0, 0.6) * 0.15 - this.tuck * 0.1 + flat * 0.4;
    pose.fan = clamp(flare * 1.1 + Math.abs(f.roll) * 0.55 + Math.max(0, f.pitch) * 0.35 + 0.12, 0, 1) * (1 - this.tuck) * (1 - stand * 0.95);
    pose.rudder = f.roll * -0.45 * (1 - stand);
    pose.elevator = lerp(clamp(f.pitch * 0.12, -0.12, 0.12) - flare * 0.55, 0.16, stand) - Math.sin(f.wing - 0.6) * 0.07 * pose.beat;
    pose.puff = clamp(dazed * 0.9 + f.jolt * 0.2, 0, 0.8);
    this.wings.pose(pose);

    this.poseHead(f, walking, flare, dazed, dt);
    this.poseLegs(f, walking, flare);
    this.object.updateMatrixWorld();
  }

  /** Tip of a wing in world space. */
  wingTip(side: 0 | 1, out: THREE.Vector3) { return this.wings.object.localToWorld(out.copy(this.wings.tips[side])); }

  private poseHead(f: Flight, walking: number, flare: number, dazed: number, dt: number) {
    const { stand, time, look, head } = this;
    // Walking: the head waits in place while the body moves on, then snaps forward.
    const phase = (f.stride / Math.PI) % 1, bob = phase < 0.7 ? 1 - (phase / 0.7) * 2 : ((phase - 0.7) / 0.3) * 2 - 1;
    // Standing: a new pointless stare every second or so, and now and then a sideways tilt of deep thought.
    const glance = Math.floor(time * 0.9), idle = stand * (1 - walking) * (dazed > 0 ? 0 : 1), turn = chance(glance), tilt = chance(glance + 40);
    const nod = Math.max(0, Math.sin(time * 5.2)) ** 3 * (chance(glance + 80) > 0.45 ? 1 : 0);
    look.y = ease(look.y, (turn - 0.5) * 2.3 * idle - f.roll * 0.25 * (1 - stand), 18, dt);
    look.z = ease(look.z, (tilt > 0.68 ? (turn > 0.5 ? 0.65 : -0.65) : 0) * idle + f.roll * 0.55 * (1 - stand), 16, dt);
    look.x = ease(look.x, (tilt < 0.16 ? -0.35 : 0) * idle, 16, dt);
    const dizzy = Math.min(1, dazed * 2), spin = time * 9;

    // The head is placed level with the world and then brought into the leaning body.
    const lean = this.body.rotation.x, cos = Math.cos(lean), sin = Math.sin(lean);
    const up = lerp(0.0175 + flare * 0.018, 0.083, stand) + Math.sin(spin) * 0.004 * dizzy;
    const ahead = lerp(0.114 - flare * 0.018 + this.tuck * 0.004, 0.058, stand) + bob * 0.0135 * walking + nod * 0.012 * idle - this.squash * 0.02;
    head.position.set(Math.cos(spin) * 0.009 * dizzy, up * cos - ahead * sin * stand, -ahead * (stand ? cos : 1) - up * sin * stand);
    head.rotation.set(-lean - f.pitch * 0.55 * (1 - stand) - 0.06 * stand + look.x + Math.cos(spin) * 0.2 * dizzy, look.y, look.z + Math.sin(spin) * 0.35 * dizzy, 'YXZ');
    this.torso.follow(head, stand);

    // Dizzy eyes roll, each at its own pace; the lids droop with them.
    const blink = Math.max(Math.sin(time * 1.3) > 0.992 ? 1 : 0, dizzy * 0.42);
    this.eyes.forEach((eye, i) => {
      const side = i ? 1 : -1, swirl = spin * 1.4 + i * 2.4;
      eye.rotation.set(0, side * -0.1 + Math.cos(swirl) * 0.4 * dizzy, Math.sin(swirl) * 0.4 * dizzy);
      this.lids[i].rotation.z = side * Math.PI * lerp(0.8, 0, blink);
    });
  }

  private poseLegs(f: Flight, walking: number, flare: number) {
    const { stand } = this, away = (1 - stand) * (1 - flare), slope = f.slopeAhead * 0.5 * stand;
    for (const { hip, foot, side } of this.legs) {
      const swing = Math.sin(f.stride + (side > 0 ? Math.PI : 0)), lift = Math.max(0, Math.cos(f.stride + (side > 0 ? Math.PI : 0)));
      // Tucked back under the tail in flight, reaching forward to land.
      hip.rotation.set(1.62 * away + 0.75 * flare + swing * 0.5 * walking * stand, 0, side * 0.1 * flare);
      hip.position.y = HIP + 0.034 * away + lift * 0.009 * walking * stand;
      // Standing feet touch down exactly at the bottom of the simulated pigeon.
      foot.position.y = lerp(-0.0615, -(FEET / this.object.scale.y) - HIP + 0.0016, stand);
      foot.rotation.x = 1.2 * away - 0.5 * flare - swing * 0.5 * walking * stand + slope * 0.4 + lift * 0.5 * walking * stand;
      // Fully tucked legs disappear in the belly feathers.
      hip.visible = away < 0.92;
      hip.scale.setScalar(lerp(0.7, 1, 1 - away));
    }
  }
}
