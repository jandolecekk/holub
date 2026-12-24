import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DAZE, FEET, type Flight } from './flight.ts';
import { plumageMaterial } from './plumage.ts';
import { Wings, type WingPose } from './wings.ts';

/** Bigger than life, so it reads well from the camera. */
const SCALE = 2;
const HIP = -0.055;
/** How far the body sinks onto the legs when standing. */
const STAND = -0.012;

const GREY = new THREE.Color(0x98a1b3), BELLY = new THREE.Color(0xa7aebb), RUMP = new THREE.Color(0xdfe2e6), HEAD = new THREE.Color(0x66728a), CHEST = new THREE.Color(0x7f7b92);
const { lerp, clamp, smoothstep } = THREE.MathUtils;
const ease = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
/** The same number for the same moment, so glances look random but need no memory. */
const chance = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

export class PigeonModel {
  readonly object = new THREE.Group();
  readonly wings = new Wings();
  /** Middle of the head in world space, for the dizzy stars. */
  readonly headPosition = new THREE.Vector3();
  private readonly body = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly pupils: THREE.Mesh[] = [];
  private readonly lids: THREE.Mesh[] = [];
  private readonly legs: { hip: THREE.Group; foot: THREE.Group; side: number }[] = [];
  private readonly neck = new Neck();
  private readonly pose: WingPose = { fold: 0, sweep: 0, phase: 0, beat: 0, raise: 0.1, fan: 0, rudder: 0, elevator: 0, puff: 0 };
  private stand = 0; private tuck = 0; private time = 0; private squash = 0;
  private readonly look = { x: 0, y: 0, z: 0 };

  constructor() {
    const plumage = plumageMaterial();
    const body = new THREE.Mesh(bodyGeometry(), plumage), neck = new THREE.Mesh(this.neck.geometry, plumage);
    neck.frustumCulled = false;
    const skull = new THREE.Mesh(headGeometry(), plumage);
    this.head.add(skull);
    const black = new THREE.MeshStandardMaterial({ color: 0x08080a, roughness: 0.15 }), lid = new THREE.MeshStandardMaterial({ color: HEAD, roughness: 0.8 });
    for (const side of [-1, 1]) {
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.0062, 12, 8).scale(0.6, 1, 1), black);
      const eyelid = new THREE.Mesh(new THREE.SphereGeometry(0.0138, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateZ(side * -0.45), lid);
      eyelid.position.set(side * 0.0265, 0.009, -0.014);
      this.pupils.push(pupil); this.lids.push(eyelid); this.head.add(pupil, eyelid);
    }

    const leg = new THREE.MeshStandardMaterial({ color: 0xd2493f, roughness: 0.6 });
    for (const side of [-1, 1]) {
      const hip = new THREE.Group(), foot = new THREE.Group();
      hip.position.set(side * 0.03, HIP, 0.02); foot.position.y = -0.1;
      hip.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.0062, 0.09, 4, 8).translate(0, -0.05, 0), leg));
      hip.add(new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8).scale(0.02, 0.034, 0.024).translate(0, -0.008, 0), lid));
      foot.add(new THREE.Mesh(footGeometry(), leg)); hip.add(foot);
      this.object.add(hip); this.legs.push({ hip, foot, side });
    }
    this.body.add(body, neck, this.head, this.wings.object);
    this.object.add(this.body);
    this.object.traverse((part) => { if (part instanceof THREE.Mesh) part.castShadow = true; });
    this.object.scale.setScalar(SCALE);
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
    this.body.rotation.set(0.5 * flare + stand * (0.3 + walking * -0.08) + this.squash * 0.25, 0, step * 0.07 * walking);
    this.body.position.set(0, STAND * stand + Math.abs(Math.cos(f.stride)) * 0.006 * walking - this.squash * 0.025 * stand + Math.sin(f.wing) * -0.012 * f.flapping * (1 - stand), 0);
    const flat = this.squash * (1 - stand);
    this.body.scale.set(1 + flat * 0.25, 1 + flat * 0.25 + Math.sin(time * 2.2) * 0.012 * stand, 1 - flat * 0.4);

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
    this.head.getWorldPosition(this.headPosition);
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

    const lean = this.body.rotation.x;
    head.position.set(
      Math.cos(spin) * 0.014 * dizzy,
      lerp(0.052 + flare * 0.03, 0.118, stand) + Math.sin(spin) * 0.006 * dizzy,
      lerp(-0.196 + flare * 0.03 - this.tuck * 0.015, -0.128, stand) - bob * 0.022 * walking - nod * 0.02 * idle + this.squash * 0.03,
    );
    head.rotation.set(-lean - f.pitch * 0.55 * (1 - stand) + look.x + Math.cos(spin) * 0.2 * dizzy, look.y, look.z + Math.sin(spin) * 0.35 * dizzy, 'YXZ');
    this.neck.follow(head.position);

    // The eyes never quite agree on where to look.
    const blink = Math.max(Math.sin(time * 1.3) > 0.992 ? 1 : 0, dizzy * 0.35);
    this.pupils.forEach((pupil, i) => {
      const side = i ? 1 : -1, swirl = spin * 1.4 + i * 2.4;
      pupil.position.set(side * 0.0385, 0.009 + (i ? 0.0035 : -0.001) + Math.sin(swirl) * 0.005 * dizzy, -0.0165 + (i ? -0.0015 : 0.002) + Math.cos(swirl) * 0.005 * dizzy);
      this.lids[i].rotation.z = side * lerp(i ? 0.3 : 0.75, -0.55, blink);
    });
  }

  private poseLegs(f: Flight, walking: number, flare: number) {
    const { stand } = this, away = (1 - stand) * (1 - flare), slope = f.slopeAhead * 0.5 * stand;
    for (const { hip, foot, side } of this.legs) {
      const swing = Math.sin(f.stride + (side > 0 ? Math.PI : 0)), lift = Math.max(0, Math.cos(f.stride + (side > 0 ? Math.PI : 0)));
      // Tucked back under the tail in flight, reaching forward to land.
      hip.rotation.set(1.62 * away + 0.75 * flare + swing * 0.5 * walking * stand, 0, side * 0.1 * flare);
      hip.position.y = HIP + 0.03 * away + lift * 0.014 * walking * stand;
      // Standing feet touch down exactly at the bottom of the simulated pigeon.
      foot.position.y = lerp(-0.1, -(FEET / SCALE) - HIP + 0.004, stand);
      foot.rotation.x = 1.2 * away - 0.5 * flare - swing * 0.5 * walking * stand + slope * 0.4 + lift * 0.5 * walking * stand;
      hip.scale.setScalar(lerp(0.8, 1, 1 - away));
    }
  }
}

/** Body rings: z, half width, half height, centre height. */
const BODY = [
  [-0.142, 0.001, 0.001, 0.008], [-0.138, 0.024, 0.024, 0.008], [-0.125, 0.043, 0.043, 0.007], [-0.1, 0.06, 0.06, 0.004], [-0.06, 0.073, 0.071, 0],
  [-0.01, 0.077, 0.074, -0.002], [0.045, 0.069, 0.065, 0], [0.09, 0.052, 0.047, 0.005], [0.13, 0.033, 0.027, 0.011], [0.16, 0.017, 0.012, 0.014], [0.172, 0.001, 0.001, 0.014],
];

function bodyGeometry(): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(BODY.map(([z, w]) => new THREE.Vector3(w, 0, z))), heights = new THREE.CatmullRomCurve3(BODY.map(([z, , h, y]) => new THREE.Vector3(h, y, z)));
  const rings = 30, around = 26;
  return loft(rings, around, (u, angle, out, color) => {
    const w = curve.getPoint(u), h = heights.getPoint(u), up = Math.cos(angle);
    out.set(Math.sin(angle) * Math.max(0, w.x), h.y + up * Math.max(0, h.x), w.z);
    color.copy(BELLY).lerp(GREY, smoothstep(up, -0.4, 0.4)).lerp(CHEST, smoothstep(-w.z, 0.03, 0.1));
    color.lerp(RUMP, smoothstep(w.z, 0.085, 0.105) * (1 - smoothstep(w.z, 0.135, 0.155)) * smoothstep(up, 0, 0.5));
    return 0.75 * smoothstep(-w.z, 0.06, 0.115) * smoothstep(up, -0.9, 0.1);
  });
}

/** The neck is rebuilt every frame, so the head can move freely without a visible joint. */
class Neck {
  readonly geometry: THREE.BufferGeometry;
  private static readonly RINGS = 12;
  private static readonly AROUND = 22;
  private readonly middle = new THREE.Vector3(); private readonly tangent = new THREE.Vector3(); private readonly side = new THREE.Vector3();
  private readonly front = new THREE.Vector3(); private readonly at = new THREE.Vector3(); private readonly normal = new THREE.Vector3();

  constructor() {
    this.geometry = loft(Neck.RINGS, Neck.AROUND, (u, _angle, out, color) => {
      out.set(0, 0, 0); color.copy(CHEST).lerp(HEAD, smoothstep(u, 0.7, 0.95));
      return 1 - smoothstep(u, 0.72, 0.95) * 0.95;
    }, true);
  }

  follow(head: THREE.Vector3) {
    const position = this.geometry.attributes.position as THREE.BufferAttribute, normal = this.geometry.attributes.normal as THREE.BufferAttribute;
    const bx = 0, by = 0.012, bz = -0.07, { middle, tangent, side, front, at } = this;
    middle.set(head.x * 0.4, lerp(by, head.y, 0.42) + 0.004, lerp(bz, head.z, 0.72));
    for (let j = 0, v = 0; j <= Neck.RINGS; j++) {
      const u = j / Neck.RINGS, a = (1 - u) * (1 - u), b = 2 * u * (1 - u), c = u * u;
      at.set(a * bx + b * middle.x + c * head.x, a * by + b * middle.y + c * head.y, a * bz + b * middle.z + c * head.z);
      tangent.set((1 - u) * (middle.x - bx) + u * (head.x - middle.x), (1 - u) * (middle.y - by) + u * (head.y - middle.y), (1 - u) * (middle.z - bz) + u * (head.z - middle.z)).normalize();
      side.set(1, 0, 0).addScaledVector(tangent, -tangent.x).normalize();
      front.crossVectors(side, tangent);
      const radius = lerp(0.066, 0.031, smoothstep(u, 0, 0.92));
      for (let i = 0; i <= Neck.AROUND; i++, v++) {
        const angle = (i / Neck.AROUND) * Math.PI * 2;
        this.normal.copy(side).multiplyScalar(-Math.sin(angle)).addScaledVector(front, -Math.cos(angle));
        position.setXYZ(v, at.x + this.normal.x * radius, at.y + this.normal.y * radius, at.z + this.normal.z * radius);
        normal.setXYZ(v, this.normal.x, this.normal.y, this.normal.z);
      }
    }
    position.needsUpdate = normal.needsUpdate = true;
  }
}

type Skin = (u: number, angle: number, out: THREE.Vector3, color: THREE.Color) => number;

/** A closed tube with vertex colours. The callback returns the sheen, 0 to 1. `inward` flips the faces. */
function loft(rings: number, around: number, shape: Skin, inward = false): THREE.BufferGeometry {
  const position: number[] = [], colors: number[] = [], sheen: number[] = [], uv: number[] = [], index: number[] = [];
  const point = new THREE.Vector3(), color = new THREE.Color();
  for (let j = 0; j <= rings; j++) for (let i = 0; i <= around; i++) {
    sheen.push(shape(j / rings, (i / around) * Math.PI * 2, point, color));
    position.push(point.x, point.y, point.z); colors.push(color.r, color.g, color.b); uv.push(i / around, j / rings);
    if (j < rings && i < around) { const a = j * (around + 1) + i, b = a + around + 1; index.push(...(inward ? [a, a + 1, b, b, a + 1, b + 1] : [a, b, a + 1, b, b + 1, a + 1])); }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('sheen', new THREE.Float32BufferAttribute(sheen, 1));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** Skull, beak, cere and eyeballs in one piece. */
function headGeometry(): THREE.BufferGeometry {
  const paint = (geometry: THREE.BufferGeometry, hex: number | THREE.Color) => {
    const color = new THREE.Color(hex), count = geometry.attributes.position.count, colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) color.toArray(colors, i * 3);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('sheen', new THREE.BufferAttribute(new Float32Array(count), 1));
    // One corner of the feather pattern, so beak and eyes stay plain.
    geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2).fill(0.0227), 2));
    return geometry;
  };
  const ball = (x: number, y: number, z: number) => new THREE.SphereGeometry(1, 20, 14).scale(x, y, z);
  const beak = new THREE.ConeGeometry(0.0125, 0.05, 12, 4).rotateX(-Math.PI / 2).scale(0.85, 0.8, 1);
  const points = beak.attributes.position;
  for (let i = 0; i < points.count; i++) { const reach = Math.max(0, -points.getZ(i) + 0.005); points.setY(i, points.getY(i) - reach * reach * 9); }
  beak.computeVertexNormals();
  const parts = [paint(ball(0.0335, 0.036, 0.043), HEAD), paint(beak.translate(0, -0.006, -0.058), 0x2b2a30)];
  for (const side of [-1, 1]) {
    parts.push(paint(ball(0.0075, 0.0065, 0.011).translate(side * 0.0055, 0.0045, -0.045), 0xece6dc));
    parts.push(paint(ball(0.0125, 0.0125, 0.0125).translate(side * 0.0275, 0.009, -0.0145), 0xff6a14));
  }
  return mergeGeometries(parts);
}

function footGeometry(): THREE.BufferGeometry {
  const toe = (angle: number, length: number) => new THREE.CapsuleGeometry(0.0052, length, 3, 6).rotateX(Math.PI / 2).translate(0, 0, -length / 2).rotateY(angle);
  return mergeGeometries([toe(0, 0.042), toe(0.6, 0.036), toe(-0.6, 0.036), toe(Math.PI, 0.022)]);
}
