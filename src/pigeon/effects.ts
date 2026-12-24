import * as THREE from 'three';
import { DAZE, footing, type Flight, type Surroundings } from './flight.ts';
import type { PigeonModel } from './model.ts';
import { motion } from './motion.ts';
import { featherGeometry, featherMaterial } from './plumage.ts';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const LOOSE = 36, STARS = 5, STREAKS = 48, TRAIL = 22;

interface Loose { position: THREE.Vector3; velocity: THREE.Vector3; spin: THREE.Euler; rate: number; life: number; size: number }

/** Lost feathers, dizzy stars, wind streaks, wing-tip trails and the shadow that shows where you will land. */
export class PigeonEffects {
  readonly object = new THREE.Group();
  private readonly loose: Loose[] = [];
  private readonly feathers: THREE.InstancedMesh; private readonly stars: THREE.InstancedMesh; private readonly streaks: THREE.InstancedMesh;
  private readonly shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly trails: Trail[] = [];
  private next = 0; private bumps = 0; private misses = 0; private time = 0; private wasPerched = false;
  private readonly m = new THREE.Matrix4(); private readonly q = new THREE.Quaternion(); private readonly p = new THREE.Vector3(); private readonly s = new THREE.Vector3();
  private readonly forward = new THREE.Vector3(); private readonly normal = new THREE.Vector3(); private readonly up = new THREE.Vector3(0, 0, 1);

  constructor() {
    const geometry = featherGeometry().translate(0, 0, -0.5);
    geometry.setAttribute('band', new THREE.InstancedBufferAttribute(new Float32Array(LOOSE * 2).fill(2), 2));
    this.feathers = new THREE.InstancedMesh(geometry, featherMaterial(), LOOSE);
    for (let i = 0; i < LOOSE; i++) {
      this.loose.push({ position: new THREE.Vector3(), velocity: new THREE.Vector3(), spin: new THREE.Euler(), rate: 0, life: 0, size: 0 });
      this.feathers.setColorAt(i, new THREE.Color(i % 3 ? 0xb4bac7 : 0x5a6072));
    }
    this.stars = new THREE.InstancedMesh(starGeometry(), new THREE.MeshBasicMaterial({ color: 0xffd84a, side: THREE.DoubleSide, toneMapped: false }), STARS);
    this.streaks = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xfff1da, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }), STREAKS);
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blob(), color: 0x000000, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    for (const mesh of [this.feathers, this.stars, this.streaks]) { mesh.frustumCulled = false; mesh.visible = false; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); }
    for (let i = 0; i < 2; i++) { const trail = new Trail(); this.trails.push(trail); this.object.add(trail.mesh); }
    this.object.add(this.feathers, this.stars, this.streaks, this.shadow);
  }

  update(f: Flight, pigeon: PigeonModel, world: Surroundings, camera: THREE.Camera, dt: number) {
    this.time += dt;
    // A restart hands over a fresh flight with its counters at zero.
    if (f.bumps > this.bumps) this.shed(f, 16, 3.2);
    if (f.nearMisses > this.misses) this.shed(f, 2, 1);
    if (f.perched && !this.wasPerched && f.jolt > 0.2) this.shed(f, 3, 1.2);
    this.bumps = f.bumps; this.misses = f.nearMisses; this.wasPerched = f.perched;
    this.moveFeathers(dt);
    this.moveStars(f, pigeon);
    this.moveStreaks(f, camera);
    this.moveTrails(f, pigeon, camera, dt);
    this.dropShadow(f, world);
  }

  reset() { for (const trail of this.trails) trail.clear(); }

  private shed(f: Flight, count: number, force: number) {
    for (let i = 0; i < count; i++) {
      const one = this.loose[this.next = (this.next + 1) % LOOSE], r = () => Math.random() - 0.5;
      one.position.set(f.x + r() * 0.5, f.y + 0.1 + r() * 0.4, f.z + r() * 0.5);
      one.velocity.set(r() * 2 * force + Math.sin(f.yaw) * f.speed * 0.25, Math.random() * force, r() * 2 * force - Math.cos(f.yaw) * f.speed * 0.25);
      one.spin.set(r() * 6, r() * 6, r() * 6); one.rate = 2 + Math.random() * 4; one.life = 2 + Math.random() * 1.6; one.size = 0.16 + Math.random() * 0.16;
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

  private moveStars(f: Flight, pigeon: PigeonModel) {
    this.stars.visible = f.dazed > 0;
    if (!this.stars.visible) return;
    const size = 0.075 * Math.min(1, (f.dazed / DAZE) * 3);
    for (let i = 0; i < STARS; i++) {
      const angle = this.time * 6 + (i / STARS) * Math.PI * 2;
      this.p.copy(pigeon.headPosition); this.p.x += Math.cos(angle) * 0.24; this.p.z += Math.sin(angle) * 0.24; this.p.y += 0.17 + Math.sin(angle * 2) * 0.025;
      this.stars.setMatrixAt(i, this.m.compose(this.p, this.q.setFromAxisAngle(this.s.set(0, 1, 0), this.time * 5 + i), this.s.setScalar(size)));
    }
    this.stars.instanceMatrix.needsUpdate = true;
  }

  /** Air rushing past: thin lines in a tube around the flight path. */
  private moveStreaks(f: Flight, camera: THREE.Camera) {
    const strength = motion.reduced || f.perched ? 0 : clamp((f.speed - 23) / 16, 0, 1) + f.near * 0.5;
    this.streaks.visible = strength > 0.02;
    if (!this.streaks.visible) return;
    (this.streaks.material as THREE.MeshBasicMaterial).opacity = Math.min(0.32, strength * 0.3);
    const level = Math.cos(f.pitch), { forward, normal } = this;
    forward.set(Math.sin(f.yaw) * level, Math.sin(f.pitch), -Math.cos(f.yaw) * level);
    const side = this.s.set(Math.cos(f.yaw), 0, Math.sin(f.yaw)).clone(), over = side.clone().cross(forward);
    for (let i = 0; i < STREAKS; i++) {
      const angle = i * 2.39996, radius = 2.2 + ((i * 0.618) % 1) * 5, along = 16 - ((this.time * 38 + i * 7.3) % 26);
      this.p.set(f.x, f.y, f.z).addScaledVector(forward, along).addScaledVector(side, Math.cos(angle) * radius).addScaledVector(over, Math.sin(angle) * radius);
      normal.copy(camera.position).sub(this.p).cross(forward).normalize();
      const width = 0.012, length = 1 + strength * 2.4;
      this.m.makeBasis(normal.multiplyScalar(width), this.up.copy(forward).multiplyScalar(length), over).setPosition(this.p);
      this.streaks.setMatrixAt(i, this.m);
    }
    this.streaks.instanceMatrix.needsUpdate = true;
  }

  private moveTrails(f: Flight, pigeon: PigeonModel, camera: THREE.Camera, dt: number) {
    const strength = f.perched || f.dazed > 0 ? 0 : smoothstep(f.speed, 24, 34) * (0.45 + Math.min(0.55, Math.abs(f.roll)));
    this.trails.forEach((trail, i) => trail.update(pigeon.wingTip(i as 0 | 1, this.p), camera.position, strength, dt));
  }

  private dropShadow(f: Flight, world: Surroundings) {
    const ground = footing(world, f.x, f.z, f.y), height = f.y - ground, d = 0.4;
    this.shadow.visible = height < 22;
    if (!this.shadow.visible) return;
    const dx = footing(world, f.x + d, f.z, f.y) - footing(world, f.x - d, f.z, f.y), dz = footing(world, f.x, f.z + d, f.y) - footing(world, f.x, f.z - d, f.y);
    this.normal.set(clamp(-dx / (2 * d), -1.5, 1.5), 1, clamp(-dz / (2 * d), -1.5, 1.5)).normalize();
    this.shadow.position.set(f.x, ground, f.z).addScaledVector(this.normal, 0.05);
    this.shadow.quaternion.setFromUnitVectors(this.up.set(0, 0, 1), this.normal);
    this.shadow.scale.setScalar(f.perched ? 0.95 : lerp(1.3, 2.6, clamp(height / 22, 0, 1)));
    this.shadow.material.opacity = f.perched ? 0.6 : 0.6 * (1 - height / 22);
  }
}

/** A fading ribbon behind one wing tip. */
class Trail {
  readonly mesh: THREE.Mesh;
  private readonly points = Array.from({ length: TRAIL }, () => ({ at: new THREE.Vector3(), strength: 0 }));
  private readonly geometry = new THREE.BufferGeometry();
  private readonly side = new THREE.Vector3(); private readonly view = new THREE.Vector3();
  private owed = 0; private live = 0;

  constructor() {
    const index: number[] = [];
    for (let i = 0; i < TRAIL - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 6), 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRAIL * 6), 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setIndex(index);
    this.mesh = new THREE.Mesh(this.geometry, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
    this.mesh.frustumCulled = false;
  }

  clear() { for (const point of this.points) point.strength = 0; this.live = 0; }

  update(tip: THREE.Vector3, eye: THREE.Vector3, strength: number, dt: number) {
    this.live = strength > 0.02 ? 1 : Math.max(0, this.live - dt * 1.5);
    this.mesh.visible = this.live > 0;
    if (!this.mesh.visible) { for (const point of this.points) { point.at.copy(tip); point.strength = 0; } return; }
    const { points, side, view } = this;
    this.owed += dt;
    if (this.owed > 1 / 60) { this.owed %= 1 / 60; const last = points.pop()!; last.at.copy(tip); points.unshift(last); }
    points[0].at.copy(tip); points[0].strength = strength;
    const position = this.geometry.attributes.position, color = this.geometry.attributes.color;
    points.forEach(({ at, strength: s }, i) => {
      side.copy(points[Math.min(i + 1, TRAIL - 1)].at).sub(points[Math.max(i - 1, 0)].at).cross(view.copy(eye).sub(at)).normalize().multiplyScalar(0.011);
      const glow = s * (1 - i / (TRAIL - 1)) * 0.3 * smoothstep(view.length(), 1.5, 4);
      position.setXYZ(i * 2, at.x + side.x, at.y + side.y, at.z + side.z); position.setXYZ(i * 2 + 1, at.x - side.x, at.y - side.y, at.z - side.z);
      color.setXYZ(i * 2, glow, glow * 0.9, glow * 0.75); color.setXYZ(i * 2 + 1, glow, glow * 0.9, glow * 0.75);
    });
    position.needsUpdate = color.needsUpdate = true;
  }
}

function starGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape(Array.from({ length: 10 }, (_, i) => {
    const angle = (i / 10) * Math.PI * 2, r = i % 2 ? 0.42 : 1;
    return new THREE.Vector2(Math.sin(angle) * r, Math.cos(angle) * r);
  }));
  return new THREE.ShapeGeometry(shape);
}

function blob(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!, fade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, 'rgba(255,255,255,1)'); fade.addColorStop(0.45, 'rgba(255,255,255,0.6)'); fade.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = fade; ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}
