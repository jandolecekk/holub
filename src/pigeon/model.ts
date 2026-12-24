import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DAZE, FEET, type Flight } from './flight.ts';
import { plumageMaterial } from './plumage.ts';
import { eyeTexture, TILE } from './textures.ts';
import { Wings, type WingPose } from './wings.ts';

/** The model is in metres of a real rock dove (34 cm long, 67 cm span), drawn bigger so it reads well from the camera. */
const SCALE = 2.6;
/** Body height when standing, relative to the simulated middle, and where the legs leave it. */
const STAND = -0.036, HIP = -0.068;

const BACK = new THREE.Color(0x9297a3), BELLY = new THREE.Color(0x858a97), RUMP = new THREE.Color(0xd5d8dc), HEAD = new THREE.Color(0x656c7a), CHEST = new THREE.Color(0x67646f), THROAT = new THREE.Color(0x474e59);
const { lerp, clamp, smoothstep } = THREE.MathUtils;
const ease = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
/** The same number for the same moment, so glances look random but need no memory. */
const chance = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

export class PigeonModel {
  readonly object = new THREE.Group();
  readonly wings = new Wings();
  private readonly body = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly eyes: THREE.Mesh[] = [];
  private readonly lids: THREE.Mesh[] = [];
  private readonly legs: { hip: THREE.Group; foot: THREE.Group; side: number }[] = [];
  private readonly torso = new Torso();
  private readonly pose: WingPose = { fold: 0, sweep: 0, phase: 0, beat: 0, raise: 0.1, fan: 0, rudder: 0, elevator: 0, puff: 0 };
  private stand = 0; private tuck = 0; private time = 0; private squash = 0;
  private readonly look = { x: 0, y: 0, z: 0 };

  constructor() {
    const plumage = plumageMaterial(), torso = new THREE.Mesh(this.torso.geometry, plumage);
    torso.frustumCulled = false;
    const horn = new THREE.MeshStandardMaterial({ color: 0x2b282a, roughness: 0.42 }), cere = new THREE.MeshStandardMaterial({ color: 0xb5afa9, roughness: 0.95 });
    const skin = new THREE.MeshStandardMaterial({ color: 0x7d7a80, roughness: 0.8 }), eye = new THREE.MeshPhysicalMaterial({ map: eyeTexture(), roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.03 });
    this.head.add(new THREE.Mesh(skullGeometry(), plumage), new THREE.Mesh(billGeometry(), horn), new THREE.Mesh(cereGeometry(), cere));
    for (const side of [-1, 1]) {
      const ball = new THREE.Mesh(eyeGeometry(side), eye), lid = new THREE.Mesh(new THREE.SphereGeometry(0.0051, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateZ(side * -Math.PI / 2), skin);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0041, 0.0004, 8, 28).rotateY(Math.PI / 2), skin);
      for (const part of [ball, lid]) part.position.set(side * 0.0119, 0.0022, -0.0075);
      ring.position.set(side * 0.0146, 0.0022, -0.0077); ring.rotation.set(0, side * 0.12, side * 0.1);
      this.eyes.push(ball); this.lids.push(lid); this.head.add(ball, lid, ring);
    }

    const scales = new THREE.MeshStandardMaterial({ color: 0x84403b, roughness: 0.62 }), down = new THREE.MeshStandardMaterial({ color: BELLY, roughness: 0.95 });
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
    this.body.rotation.set(0.5 * flare + stand * (0.42 + walking * -0.14) + this.squash * 0.25, 0, step * 0.07 * walking);
    this.body.position.set(0, STAND * stand + Math.abs(Math.cos(f.stride)) * 0.004 * walking - this.squash * 0.016 * stand + Math.sin(f.wing) * -0.008 * f.flapping * (1 - stand), 0);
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
      foot.position.y = lerp(-0.0615, -(FEET / SCALE) - HIP + 0.0016, stand);
      foot.rotation.x = 1.2 * away - 0.5 * flare - swing * 0.5 * walking * stand + slope * 0.4 + lift * 0.5 * walking * stand;
      // Fully tucked legs disappear in the belly feathers.
      hip.visible = away < 0.92;
      hip.scale.setScalar(lerp(0.7, 1, 1 - away));
    }
  }
}

/** Body from the tail to the shoulders: z, half width, height above and below the centre, centre height. */
const BODY = [
  [0.094, 0.0008, 0.0008, 0.0008, 0.009], [0.09, 0.007, 0.004, 0.0055, 0.009], [0.078, 0.0155, 0.0095, 0.0135, 0.0085], [0.06, 0.0265, 0.0175, 0.0245, 0.006], [0.04, 0.0365, 0.0265, 0.0345, 0.0035],
  [0.015, 0.0445, 0.035, 0.0425, 0.001], [-0.01, 0.0475, 0.0385, 0.046, 0], [-0.032, 0.0462, 0.0385, 0.0455, 0.0008], [-0.05, 0.0418, 0.036, 0.0412, 0.0025],
];
const AROUND = 40, STATIC = 24, NECK = 26, REPEAT = 2;

/** Body and neck in one skin. The neck part is rebuilt every frame to meet the head, so no joint ever shows. */
class Torso {
  readonly geometry = new THREE.BufferGeometry();
  private readonly position: Float32Array; private readonly normal: Float32Array;
  private readonly start = new THREE.Vector3(0, 0.0025, -0.05); private readonly end = new THREE.Vector3(); private readonly leave = new THREE.Vector3(); private readonly arrive = new THREE.Vector3();
  private readonly at = new THREE.Vector3(); private readonly tangent = new THREE.Vector3(); private readonly side = new THREE.Vector3(); private readonly over = new THREE.Vector3(); private readonly turned = new THREE.Vector3();

  constructor() {
    const rings = STATIC + NECK, count = (rings + 1) * (AROUND + 1), index: number[] = [];
    this.position = new Float32Array(count * 3); this.normal = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3), sheen = new Float32Array(count * 2), uv = new Float32Array(count * 2), color = new THREE.Color();
    const shape = new THREE.CatmullRomCurve3(BODY.map(([z, w, u]) => new THREE.Vector3(z, w, u))), rest = new THREE.CatmullRomCurve3(BODY.map(([z, , , d, y]) => new THREE.Vector3(z, d, y)));
    let along = 0, before = 0;
    for (let j = 0, v = 0; j <= rings; j++) {
      const inNeck = Math.max(0, (j - STATIC) / NECK), a = shape.getPoint(Math.min(1, j / STATIC)), b = rest.getPoint(Math.min(1, j / STATIC));
      const width = inNeck ? girth(inNeck, 1)[0] : Math.max(0.0006, a.y), place = inNeck ? -0.05 - inNeck * 0.07 : a.x;
      // Feathers keep their shape: a thinner ring carries smaller ones.
      if (j) along -= (Math.abs(place - before) * REPEAT) / (Math.PI * 2 * Math.max(width, 0.012)) * 1.15;
      before = place;
      for (let i = 0; i <= AROUND; i++, v++) {
        const angle = (i / AROUND) * Math.PI * 2, up = Math.cos(angle);
        if (!inNeck) this.position.set([Math.sin(angle) * width, b.z + up * Math.max(0.0006, up > 0 ? a.z : b.y), a.x], v * 3);
        color.copy(BELLY).lerp(BACK, smoothstep(up, -0.3, 0.45));
        color.lerp(RUMP, smoothstep(place, 0.02, 0.034) * (1 - smoothstep(place, 0.064, 0.08)) * smoothstep(up, 0.1, 0.55));
        color.lerp(CHEST, smoothstep(-place, 0.018, 0.062)).lerp(THROAT, smoothstep(inNeck, 0.12, 0.45)).lerp(HEAD, smoothstep(inNeck, 0.78, 0.98));
        colors.set([color.r, color.g, color.b], v * 3);
        // Purple gloss on the upper breast, green up the neck, plain grey head.
        sheen.set([smoothstep(-place, 0.036, 0.066) * (1 - smoothstep(inNeck, 0.74, 0.94)) * (0.8 + 0.2 * up), 1 - smoothstep(inNeck, 0.12, 0.55)], v * 2);
        uv.set([(i / AROUND) * REPEAT, along], v * 2);
        if (j < rings && i < AROUND) index.push(v, v + 1, v + AROUND + 1, v + AROUND + 1, v + 1, v + AROUND + 2);
      }
    }
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.position, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('normal', new THREE.BufferAttribute(this.normal, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.geometry.setAttribute('sheen', new THREE.BufferAttribute(sheen, 2));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    this.geometry.setIndex(index);
    this.smooth(0, STATIC - 2);
  }

  follow(head: THREE.Object3D, stand: number) {
    const { start, end, leave, arrive, at, tangent, side, over, position } = this;
    head.updateMatrix();
    end.set(0, -0.004, 0.0035).applyMatrix4(head.matrix);
    const far = end.distanceTo(start);
    this.turned.set(0, -0.35, -1).normalize().transformDirection(head.matrix);
    arrive.copy(end).sub(start).normalize().addScaledVector(this.turned, 0.75).normalize().multiplyScalar(far * 0.95);
    leave.set(0, 0.12, -1).normalize().multiplyScalar(far * 0.95);
    for (let j = 1; j <= NECK; j++) {
      const t = j / NECK, t2 = t * t, t3 = t2 * t;
      at.copy(start).multiplyScalar(2 * t3 - 3 * t2 + 1).addScaledVector(leave, t3 - 2 * t2 + t).addScaledVector(end, 3 * t2 - 2 * t3).addScaledVector(arrive, t3 - t2);
      tangent.copy(start).multiplyScalar(6 * t2 - 6 * t).addScaledVector(leave, 3 * t2 - 4 * t + 1).addScaledVector(end, 6 * t - 6 * t2).addScaledVector(arrive, 3 * t2 - 2 * t).normalize();
      side.set(1, 0, 0).addScaledVector(tangent, -tangent.x).normalize();
      over.crossVectors(side, tangent);
      const [w, u, d] = girth(t, stand);
      for (let i = 0, v = (STATIC + j) * (AROUND + 1) * 3; i <= AROUND; i++, v += 3) {
        const angle = (i / AROUND) * Math.PI * 2, x = Math.sin(angle) * w, cos = Math.cos(angle), y = cos * (cos > 0 ? u : d);
        position[v] = at.x + side.x * x + over.x * y; position[v + 1] = at.y + side.y * x + over.y * y; position[v + 2] = at.z + side.z * x + over.z * y;
      }
    }
    this.smooth(STATIC - 2, STATIC + NECK);
    this.geometry.attributes.position.needsUpdate = this.geometry.attributes.normal.needsUpdate = true;
  }

  /** Normals from the neighbouring points of the grid. */
  private smooth(from: number, to: number) {
    const p = this.position, n = this.normal, row = AROUND + 1, last = STATIC + NECK;
    for (let j = from; j <= to; j++) for (let i = 0; i <= AROUND; i++) {
      const a = (j * row + ((i + 1) % AROUND)) * 3, b = (j * row + ((i + AROUND - 1) % AROUND)) * 3, c = (Math.min(last, j + 1) * row + i) * 3, d = (Math.max(0, j - 1) * row + i) * 3;
      const ax = p[a] - p[b], ay = p[a + 1] - p[b + 1], az = p[a + 2] - p[b + 2], bx = p[c] - p[d], by = p[c + 1] - p[d + 1], bz = p[c + 2] - p[d + 2];
      const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, length = Math.hypot(x, y, z) || 1, v = (j * row + i) * 3;
      n[v] = x / length; n[v + 1] = y / length; n[v + 2] = z / length;
    }
  }
}

/** Half width and height above and below the middle of the neck, from the shoulders (0) to inside the skull (1). */
function girth(t: number, stand: number): [number, number, number] {
  // Stretched out in flight the neck is an even taper, drawn up it swells into a breast.
  const slim = lerp(t ** 1.25, smoothstep(t, 0, 0.8), stand);
  return [lerp(0.0418, 0.0138, slim), lerp(0.036, 0.0142, slim), lerp(0.0412, 0.0142, slim ** 0.85)];
}

/** Skull from the back to the base of the bill: z, half width, above, below, centre height. */
const SKULL = [
  [0.0165, 0.0006, 0.0006, 0.0006, -0.001], [0.0155, 0.0052, 0.0055, 0.0052, -0.001], [0.0115, 0.0107, 0.0113, 0.0108, -0.001], [0.005, 0.0142, 0.0149, 0.0143, -0.0008], [-0.002, 0.0152, 0.0158, 0.0149, -0.0005], [-0.009, 0.0143, 0.0148, 0.0135, -0.0006],
  [-0.0155, 0.0117, 0.0121, 0.0111, -0.0016], [-0.021, 0.0082, 0.0083, 0.0079, -0.003], [-0.0255, 0.0053, 0.005, 0.0053, -0.0043], [-0.0275, 0.003, 0.0026, 0.003, -0.0048], [-0.028, 0.0004, 0.0004, 0.0004, -0.0048],
];

function skullGeometry(): THREE.BufferGeometry {
  const rings = 30, around = 32, shape = new THREE.CatmullRomCurve3(SKULL.map(([z, w, u]) => new THREE.Vector3(z, w, u))), rest = new THREE.CatmullRomCurve3(SKULL.map(([z, , , d, y]) => new THREE.Vector3(z, d, y)));
  const position: number[] = [], colors: number[] = [], sheen: number[] = [], uv: number[] = [], index: number[] = [];
  for (let j = 0, v = 0; j <= rings; j++) {
    const a = shape.getPoint(j / rings), b = rest.getPoint(j / rings);
    for (let i = 0; i <= around; i++, v++) {
      const angle = (i / around) * Math.PI * 2, up = Math.cos(angle), pale = 1 + 0.12 * smoothstep(-a.x, 0.012, 0.026);
      position.push(Math.sin(angle) * Math.max(0.0003, a.y), b.z + up * Math.max(0.0003, up > 0 ? a.z : b.y), a.x);
      colors.push(HEAD.r * pale, HEAD.g * pale, HEAD.b * pale); sheen.push(0, 0); uv.push((i / around) * REPEAT, (-j / rings) * 9 / TILE * REPEAT);
      if (j < rings && i < around) index.push(v, v + 1, v + around + 1, v + around + 1, v + 1, v + around + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('sheen', new THREE.Float32BufferAttribute(sheen, 2));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** A round limb through points with a radius each: x, y, z, r. */
function limb(points: number[][], flat = 1): THREE.BufferGeometry {
  const path = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z))), sides = 10, rings = points.length * 4;
  const geometry = new THREE.TubeGeometry(path, rings, 1, sides), position = geometry.attributes.position, center = new THREE.Vector3();
  for (let j = 0, v = 0; j <= rings; j++) {
    const k = (j / rings) * (points.length - 1), i = Math.min(points.length - 2, Math.floor(k)), r = lerp(points[i][3], points[i + 1][3], k - i);
    path.getPointAt(j / rings, center);
    for (let s = 0; s <= sides; s++, v++) position.setXYZ(v, center.x + (position.getX(v) - center.x) * r, center.y + (position.getY(v) - center.y) * r * flat, center.z + (position.getZ(v) - center.z) * r);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** Slim bill: the upper half overhangs with a small hook, a dark gape shows between the two. */
function billGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    limb([[0, -0.0036, -0.022, 0.0044], [0, -0.0038, -0.029, 0.0034], [0, -0.0043, -0.036, 0.0025], [0, -0.0056, -0.0425, 0.0017], [0, -0.0082, -0.0462, 0.0003]], 0.82),
    limb([[0, -0.0068, -0.021, 0.0036], [0, -0.0071, -0.03, 0.0025], [0, -0.0073, -0.038, 0.0016], [0, -0.0072, -0.0432, 0.0003]], 0.7),
  ]);
}

/** The chalky swelling over the nostrils. */
function cereGeometry(): THREE.BufferGeometry {
  return mergeGeometries([-1, 1].map((side) => new THREE.SphereGeometry(1, 16, 12).scale(0.0025, 0.0021, 0.0052).rotateX(-0.3).rotateY(side * 0.2).translate(side * 0.0018, 0.0001, -0.0288)));
}

/** An eyeball with the iris laid flat over the outward side. */
function eyeGeometry(side: number): THREE.BufferGeometry {
  const r = 0.0047, geometry = new THREE.SphereGeometry(r, 24, 18), position = geometry.attributes.position, uv = geometry.attributes.uv;
  for (let i = 0; i < position.count; i++) {
    const outward = position.getX(i) * side > 0 ? 1 : 1.4;
    uv.setXY(i, 0.5 + position.getZ(i) / (r * 1.8) * outward, 0.5 + position.getY(i) / (r * 1.8) * outward);
  }
  return geometry;
}

const TOES: [angle: number, length: number][] = [[0, 0.029], [0.62, 0.023], [-0.62, 0.023], [Math.PI, 0.0135]];

function footGeometry(): THREE.BufferGeometry {
  return mergeGeometries(TOES.map(([angle, l]) => limb([[0, 0.002, 0.001, 0.0022], [0, 0.0012, -l * 0.3, 0.0018], [0, 0.0004, -l * 0.62, 0.0019], [0, 0, -l, 0.0012]]).rotateY(angle)));
}

function clawGeometry(): THREE.BufferGeometry {
  return mergeGeometries(TOES.map(([angle, l]) => limb([[0, 0.0003, -l * 0.95, 0.0012], [0, 0.0004, -l - 0.003, 0.0008], [0, -0.0009, -l - 0.0058, 0.0001]]).rotateY(angle)));
}
