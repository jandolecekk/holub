import * as THREE from 'three';
import { KINDS } from './feathers.ts';
import { footing, type Flight, type Surroundings } from './flight.ts';
import type { PigeonModel } from './model.ts';
import { motion } from './motion.ts';
import { featherGeometry, featherMaterial } from './plumage.ts';
import { BLUE_BAR, type Plumage } from './variants.ts';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const LOOSE = 36, STREAKS = 22, TRAIL = 14;
/** Seconds a wisp of vapour lasts. */
const WISP = 0.2;

interface Loose { position: THREE.Vector3; velocity: THREE.Vector3; spin: THREE.Euler; rate: number; life: number; size: number }

/** Lost feathers, a hint of rushing air, vapour off the wing tips and the shadow that shows where you will land. */
export class PigeonEffects {
  readonly object = new THREE.Group();
  private readonly loose: Loose[] = [];
  private readonly feathers: THREE.InstancedMesh; private readonly streaks: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly trails: Trail[] = [];
  private next = 0; private bumps = 0; private misses = 0; private time = 0; private wasPerched = false;
  private readonly m = new THREE.Matrix4(); private readonly q = new THREE.Quaternion(); private readonly p = new THREE.Vector3(); private readonly s = new THREE.Vector3();
  private rush = 0; private pull = 0; private lastPitch = 0; private readonly tint = new THREE.Color();
  private readonly side = new THREE.Vector3(); private readonly over = new THREE.Vector3(); private readonly long = new THREE.Vector3();
  private readonly forward = new THREE.Vector3(); private readonly normal = new THREE.Vector3(); private readonly up = new THREE.Vector3(0, 0, 1);

  /** Give it the plumage of the pigeon that flies, so it loses its own feathers. */
  constructor(plumage: Plumage = BLUE_BAR.plumage) {
    const geometry = featherGeometry().translate(0, 0, -0.5), { wing, wingShade, back, belly, breast, lining } = plumage;
    const covert = KINDS.indexOf('covert'), body = KINDS.indexOf('body'), coats = [wing, belly, wingShade, breast, lining, back];
    geometry.setAttribute('band', new THREE.InstancedBufferAttribute(new Float32Array(Array.from({ length: LOOSE }, (_, i) => [2, 2, i % 3 ? 0 : 0.25, (i % 2 ? body : covert) + 0.1 + ((i * 0.618) % 1) * 0.8]).flat()), 4));
    this.feathers = new THREE.InstancedMesh(geometry, featherMaterial(plumage), LOOSE);
    for (let i = 0; i < LOOSE; i++) {
      this.loose.push({ position: new THREE.Vector3(), velocity: new THREE.Vector3(), spin: new THREE.Euler(), rate: 0, life: 0, size: 0 });
      this.feathers.setColorAt(i, new THREE.Color(coats[i % coats.length]));
    }
    this.streaks = new THREE.InstancedMesh(streakGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }), STREAKS);
    for (let i = 0; i < STREAKS; i++) this.streaks.setColorAt(i, this.tint.set(0x000000));
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blob(), color: 0x000000, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    for (const mesh of [this.feathers, this.streaks]) { mesh.frustumCulled = false; mesh.visible = false; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); }
    for (let i = 0; i < 2; i++) { const trail = new Trail(); this.trails.push(trail); this.object.add(trail.mesh); }
    this.object.add(this.feathers, this.streaks, this.shadow);
  }

  update(f: Flight, pigeon: PigeonModel, world: Surroundings, camera: THREE.Camera, dt: number) {
    this.time += dt;
    // A restart hands over a fresh flight with its counters at zero.
    if (f.bumps > this.bumps) this.shed(f, 16, 3.2);
    if (f.nearMisses > this.misses) this.shed(f, 2, 1);
    if (f.perched && !this.wasPerched && f.jolt > 0.3) this.shed(f, 3, 1.2);
    this.bumps = f.bumps; this.misses = f.nearMisses; this.wasPerched = f.perched;
    this.moveFeathers(dt);
    this.moveStreaks(f, camera, dt);
    this.moveTrails(f, pigeon, camera, dt);
    this.dropShadow(f, world, dt);
  }

  reset() { for (const trail of this.trails) trail.clear(); this.rush = this.pull = this.lastPitch = 0; }

  private shed(f: Flight, count: number, force: number) {
    for (let i = 0; i < count; i++) {
      const one = this.loose[this.next = (this.next + 1) % LOOSE], r = () => Math.random() - 0.5;
      one.position.set(f.x + r() * 0.5, f.y + 0.1 + r() * 0.4, f.z + r() * 0.5);
      one.velocity.set(r() * 2 * force + Math.sin(f.yaw) * f.speed * 0.25, Math.random() * force, r() * 2 * force - Math.cos(f.yaw) * f.speed * 0.25);
      one.spin.set(r() * 6, r() * 6, r() * 6); one.rate = 2 + Math.random() * 4; one.life = 2 + Math.random() * 1.6; one.size = 0.1 + Math.random() * 0.12;
    }
  }

  private moveFeathers(dt: number) {
    let any = false;
    this.loose.forEach((one, i) => {
      one.life -= dt;
      if (one.life > 0) {
        any = true;
        one.velocity.multiplyScalar(Math.exp(-2.4 * dt));
        one.velocity.y -= 1.9 * dt;
        one.position.addScaledVector(one.velocity, dt);
        one.position.x += Math.sin(one.life * one.rate) * 0.5 * dt;
        one.spin.x += one.rate * 0.5 * dt; one.spin.z = Math.sin(one.life * one.rate) * 0.9;
      }
      const size = one.life > 0 ? one.size * Math.min(1, one.life * 2) : 0;
      this.feathers.setMatrixAt(i, this.m.compose(one.position, this.q.setFromEuler(one.spin), this.s.set(size * 0.3, size, size)));
    });
    this.feathers.visible = any;
    this.feathers.instanceMatrix.needsUpdate = any;
  }

  /** Dust and damp in the air rushing past: a few short, soft glints around the flight path, only at real speed. */
  private moveStreaks(f: Flight, camera: THREE.Camera, dt: number) {
    const { forward, normal, side, over, streaks } = this, wanted = motion.reduced || f.perched || f.dazed > 0 ? 0 : clamp((f.speed - 29) / 13, 0, 1) + f.near * 0.35;
    this.rush = motion.reduced ? 0 : this.rush + (wanted - this.rush) * (1 - Math.exp(-4 * dt));
    streaks.visible = this.rush > 0.03;
    if (!streaks.visible) return;
    const level = Math.cos(f.pitch);
    forward.set(Math.sin(f.yaw) * level, Math.sin(f.pitch), -Math.cos(f.yaw) * level);
    side.set(Math.cos(f.yaw), 0, Math.sin(f.yaw)); over.crossVectors(side, forward);
    for (let i = 0; i < STREAKS; i++) {
      const chance = (i * 0.618) % 1, angle = i * 2.39996, radius = 3 + chance * 5, way = ((this.time * (30 + chance * 12) + i * 7.3) % 24) / 24;
      this.p.set(f.x, f.y, f.z).addScaledVector(forward, 16 - way * 24).addScaledVector(side, Math.cos(angle) * radius).addScaledVector(over, Math.sin(angle) * radius);
      normal.copy(camera.position).sub(this.p).cross(forward).normalize();
      const width = 0.01 + chance * 0.012, length = (0.35 + chance * 0.5) * (0.6 + Math.min(1, this.rush) * 0.6);
      streaks.setMatrixAt(i, this.m.makeBasis(normal.multiplyScalar(width), this.long.copy(forward).multiplyScalar(length), over).setPosition(this.p));
      // Each one fades in and out on its way, so nothing starts or ends with a snap.
      const glow = Math.sin(way * Math.PI) ** 2 * Math.min(1, this.rush) * (0.05 + chance * 0.09);
      streaks.setColorAt(i, this.tint.setRGB(glow, glow * 0.93, glow * 0.82));
    }
    streaks.instanceMatrix.needsUpdate = streaks.instanceColor!.needsUpdate = true;
  }

  /** Damp air turns to mist at the wing tips only where they pull hardest: a fast pull-out or a fast tight turn. */
  private moveTrails(f: Flight, pigeon: PigeonModel, camera: THREE.Camera, dt: number) {
    if (dt > 0) {
      this.pull += (Math.max(0, f.pitch - this.lastPitch) / dt - this.pull) * (1 - Math.exp(-14 * dt));
      this.lastPitch = f.pitch;
    }
    const load = f.speed * Math.hypot(this.pull, f.roll * 1.4), strength = f.perched || f.dazed > 0 ? 0 : smoothstep(load, 34, 64) * smoothstep(f.speed, 20, 30);
    for (let i = 0; i < 2; i++) this.trails[i].update(pigeon.wingTip(i as 0 | 1, this.p), camera.position, strength, dt);
  }

  private dropShadow(f: Flight, world: Surroundings, dt: number) {
    const ground = footing(world, f.x, f.z, f.y), height = f.y - ground, d = 0.4;
    this.shadow.visible = height < 22;
    if (!this.shadow.visible) { this.shadow.material.opacity = 0; return; }
    const dx = footing(world, f.x + d, f.z, f.y) - footing(world, f.x - d, f.z, f.y), dz = footing(world, f.x, f.z + d, f.y) - footing(world, f.x, f.z - d, f.y);
    this.normal.set(clamp(-dx / (2 * d), -1.5, 1.5), 1, clamp(-dz / (2 * d), -1.5, 1.5)).normalize();
    this.shadow.position.set(f.x, ground, f.z).addScaledVector(this.normal, 0.05);
    this.shadow.quaternion.setFromUnitVectors(this.up.set(0, 0, 1), this.normal);
    // The higher the pigeon, the wider and paler. It eases, because the ground can drop away at a roof edge.
    const far = clamp(height / 22, 0, 1), ease = 1 - Math.exp(-14 * dt), { scale, material } = this.shadow;
    scale.setScalar(scale.x + (lerp(1.15, 3, far) - scale.x) * ease);
    material.opacity += (0.5 * (1 - far) ** 1.4 - material.opacity) * ease;
  }
}

/** A flat sliver, bright in the middle and gone at its ends and edges, so it never reads as a drawn line. */
function streakGeometry(): THREE.PlaneGeometry {
  const geometry = new THREE.PlaneGeometry(1, 1, 2, 6), { position } = geometry.attributes, colors: number[] = [];
  for (let i = 0; i < position.count; i++) { const glow = (1 - Math.abs(position.getX(i)) * 2) * Math.cos(position.getY(i) * Math.PI) ** 2; colors.push(glow, glow, glow); }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}

/** A wisp of vapour behind one wing tip: three points across, so its edges are soft, and wider and paler with age. */
class Trail {
  readonly mesh: THREE.Mesh;
  private readonly points = Array.from({ length: TRAIL }, () => ({ at: new THREE.Vector3(), strength: 0, age: WISP }));
  private readonly geometry = new THREE.BufferGeometry();
  private readonly side = new THREE.Vector3(); private readonly view = new THREE.Vector3();
  private time = 0; private rest = 0;

  constructor() {
    const index: number[] = [];
    for (let i = 0; i < TRAIL - 1; i++) for (const k of [i * 3, i * 3 + 1]) index.push(k, k + 1, k + 3, k + 1, k + 4, k + 3);
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 9), 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRAIL * 9), 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setIndex(index);
    this.mesh = new THREE.Mesh(this.geometry, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  clear() { this.rest = 0; this.mesh.visible = false; }

  update(tip: THREE.Vector3, eye: THREE.Vector3, strength: number, dt: number) {
    const { points, side, view } = this, started = this.rest > 0;
    this.rest = strength > 0.02 ? WISP : Math.max(0, this.rest - dt);
    this.mesh.visible = this.rest > 0;
    if (!this.mesh.visible) return;
    this.time += dt;
    if (!started) for (const point of points) { point.at.copy(tip); point.strength = 0; point.age = WISP; }
    for (const point of points) point.age += dt;
    // The first point rides on the tip; it is left behind as soon as the next one is due.
    if (points[1].age - dt > WISP / (TRAIL - 2)) {
      const last = points[TRAIL - 1];
      for (let i = TRAIL - 1; i > 1; i--) points[i] = points[i - 1];
      last.at.copy(points[0].at); last.strength = points[0].strength; last.age = dt; points[1] = last;
    }
    points[0].at.copy(tip); points[0].age = 0;
    // Uneven air: the mist comes in puffs.
    points[0].strength = strength * (0.7 + 0.3 * Math.sin(this.time * 41) * Math.sin(this.time * 67));
    const position = this.geometry.attributes.position, color = this.geometry.attributes.color;
    for (let i = 0; i < TRAIL; i++) {
      const { at, strength: s, age } = points[i], left = Math.max(0, 1 - age / WISP);
      side.copy(points[Math.min(i + 1, TRAIL - 1)].at).sub(points[Math.max(i - 1, 0)].at).cross(view.copy(eye).sub(at)).normalize().multiplyScalar(0.012 + (1 - left) * 0.045);
      // Nothing right at the feathers, and nothing close to the eye.
      const glow = s * left * left * Math.min(1, age / 0.02) * 0.13 * smoothstep(view.length(), 1.5, 3.5);
      position.setXYZ(i * 3, at.x + side.x, at.y + side.y, at.z + side.z); position.setXYZ(i * 3 + 1, at.x, at.y, at.z); position.setXYZ(i * 3 + 2, at.x - side.x, at.y - side.y, at.z - side.z);
      color.setXYZ(i * 3, 0, 0, 0); color.setXYZ(i * 3 + 1, glow, glow * 0.94, glow * 0.86); color.setXYZ(i * 3 + 2, 0, 0, 0);
    }
    position.needsUpdate = color.needsUpdate = true;
  }
}

/** A soft round spot: a bell curve has no edge the eye could catch. */
function blob(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!, fade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (let i = 0; i <= 8; i++) { const r = i / 8; fade.addColorStop(r, `rgba(255,255,255,${(Math.exp(-4.5 * r * r) * (1 - r ** 4)).toFixed(3)})`); }
  ctx.fillStyle = fade; ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}
