import * as THREE from 'three';
import { clamp01, FOLDED, growFeathers, mix, ON_BODY, poseOnBody, skin, type Feather, type Row } from './feathers.ts';
import { featherGeometry, featherMaterial } from './plumage.ts';
import type { Plumage } from './variants.ts';

/** How the wings and tail are held this frame. */
export interface WingPose {
  /** 0 spread, 1 folded against the body. */
  fold: number;
  /** 0 straight out, 1 swept back as in a dive. */
  sweep: number;
  /** Wing beat phase in radians and strength 0 to 1. */
  phase: number; beat: number;
  /** Resting height of the wings in radians. */
  raise: number;
  /** Tail fan 0 to 1, rudder and elevator in radians. */
  fan: number; rudder: number; elevator: number;
  /** Ruffled feathers, 0 to 1. */
  puff: number;
}

/** Shoulder to wrist and wrist to the last joint, for a span of about 0.67 m. */
const ARM = 0.095, HAND = 0.058;

/** Every feather of both wings and the tail in one draw call, posed on the CPU. */
export class Wings {
  readonly object = new THREE.Group();
  readonly tips = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly feathers: Feather[];
  private readonly mesh: THREE.InstancedMesh;
  private readonly bones: THREE.InstancedMesh;

  constructor(plumage: Plumage) {
    const { feathers, colors, bands } = growFeathers(plumage);
    this.feathers = feathers;
    const geometry = featherGeometry();
    geometry.setAttribute('band', new THREE.InstancedBufferAttribute(bands, 4));
    this.mesh = new THREE.InstancedMesh(geometry, featherMaterial(plumage), this.feathers.length);
    colors.forEach((color, i) => this.mesh.setColorAt(i, color));
    this.bones = new THREE.InstancedMesh(
      new THREE.CapsuleGeometry(1, 2, 4, 10).rotateX(Math.PI / 2).scale(1, 1, 0.25).translate(0, 0, 0.5),
      new THREE.MeshStandardMaterial({ color: plumage.wingShade, roughness: 0.95 }), 4,
    );
    for (const mesh of [this.mesh, this.bones]) {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false; mesh.castShadow = true;
      this.object.add(mesh);
    }
  }

  private readonly m = new THREE.Matrix4();
  private readonly base = new THREE.Vector3(); private readonly dir = new THREE.Vector3(); private readonly up = new THREE.Vector3();
  private readonly across = new THREE.Vector3(); private readonly base2 = new THREE.Vector3(); private readonly dir2 = new THREE.Vector3();
  private readonly up2 = new THREE.Vector3(); private readonly wrist = new THREE.Vector3();

  pose(p: WingPose) {
    // The hand closes and trails on the way up, and opens for the push down.
    const rising = Math.max(0, Math.cos(p.phase)) * p.beat, sweep = clamp01(p.sweep + rising * 0.45);
    const lift = p.raise + Math.sin(p.phase) * 0.9 * p.beat;
    const bend = 0.04 + Math.sin(p.phase - 0.95) * 0.55 * p.beat - p.sweep * 0.12;
    const flex = -Math.cos(p.phase - 0.5) * 0.5 * p.beat + 0.12 * (1 - p.beat);
    const arm = mix(0.22, 0.85, sweep), hand = mix(0.2, 1.25, sweep);

    for (let i = 0; i < this.feathers.length; i++) {
      const f = this.feathers[i];
      if (f.row === 'tail') this.poseTail(f, p);
      else if (ON_BODY.has(f.row)) poseOnBody(f, p.fold, this.base, this.dir, this.up);
      else {
        this.poseSpread(f, lift, bend, flex, arm, hand);
        if (p.fold > 0) this.blendFolded(f, p.fold);
      }
      if (p.puff > 0) { this.dir.addScaledVector(this.up, p.puff * (0.35 + f.jitter)); this.dir.normalize(); }
      this.write(this.mesh, i, f.width, f.length, f.length);
    }

    for (const side of [-1, 1]) {
      const k = side < 0 ? 0 : 1;
      for (const outer of [0, 1]) {
        this.joint(this.base, side, lift, arm, outer ? 1 : 0);
        this.joint(this.wrist, side, lift, arm, 1);
        if (outer) this.handPoint(this.dir, side, lift, bend, arm, hand, 0.8); else this.dir.copy(this.wrist);
        this.base.lerp(this.base2.set(side * 0.02, 0.01, outer ? 0 : -0.03), p.fold);
        this.dir.lerp(this.base2.set(side * 0.02, 0.01, outer ? 0.02 : 0), p.fold).sub(this.base);
        const length = this.dir.length();
        this.dir.normalize(); this.up.set(0, 1, 0);
        const thick = 1 - p.fold * 0.95;
        this.write(this.bones, k * 2 + outer, (outer ? 0.003 : 0.0042) * thick, (outer ? 0.0024 : 0.0036) * thick, length);
      }
      this.handPoint(this.tips[k], side, lift, bend, arm, hand, 3.7);
    }
    this.mesh.instanceMatrix.needsUpdate = this.bones.instanceMatrix.needsUpdate = true;
  }

  /** A point along the arm, shoulder to wrist. */
  private joint(out: THREE.Vector3, side: number, lift: number, arm: number, t: number) {
    const reach = Math.cos(arm) * ARM * t;
    return out.set(side * (0.032 + reach * Math.cos(lift)), 0.024 + reach * Math.sin(lift), -0.034 - Math.sin(arm) * ARM * t);
  }

  private handPoint(out: THREE.Vector3, side: number, lift: number, bend: number, arm: number, hand: number, t: number) {
    this.joint(out, side, lift, arm, 1);
    const reach = Math.cos(hand) * HAND * t;
    out.x += side * reach * Math.cos(lift + bend); out.y += reach * Math.sin(lift + bend); out.z += Math.sin(hand) * HAND * t;
    return out;
  }

  private poseSpread(f: Feather, lift: number, bend: number, flex: number, arm: number, hand: number) {
    // `along` runs 0 to 1 over the arm and 1 to 2 over the hand.
    let along: number, layer = 0, back = 0;
    if (f.row === 'primary') { along = 1 + f.t; layer = -0.0008; }
    else if (f.row === 'secondary') along = f.t * 1.02;
    else {
      along = f.t * (f.row === 'greater' ? 1.95 : 1.9);
      layer = { greater: 0.002, median: 0.0038, lesser: 0.0055, marginal: 0.0066, armpit: -0.0035, lining: -0.0075 }[f.row as 'greater'];
      back = { greater: 0, median: -0.002, lesser: -0.006, marginal: -0.013, armpit: -0.004, lining: -0.0145 }[f.row as 'greater'];
    }
    const outer = along > 1, plane = outer ? lift + bend : lift;
    if (outer) this.handPoint(this.base, f.side, lift, bend, arm, hand, along - 1);
    else this.joint(this.base, f.side, lift, arm, along);
    const tip = Math.PI / 2 - hand * 0.95, fan = along < 1 ? mix(-0.05, 0.22, along) : mix(0.22, tip, (along - 1) ** 0.9);
    const droop = flex * clamp01(along / 2) * (outer ? 1.1 : 0.6) + f.jitter * 0.02;
    const out = Math.sin(fan), cos = Math.cos(plane), sin = Math.sin(plane);
    this.up.set(-f.side * sin, cos, 0);
    this.dir.set(f.side * out * cos, out * sin, Math.cos(fan)).addScaledVector(this.up, droop - 0.06).normalize();
    this.base.addScaledVector(this.up, layer + along * 0.0006); this.base.z += back;
    if (f.row === 'armpit' || f.row === 'lining') this.up.negate();
  }

  private blendFolded(f: Feather, fold: number) {
    const at = FOLDED[f.row as Exclude<Row, 'tail'>], angle = mix(at.angle[0], at.angle[1], f.t), end = mix(at.end[0], at.end[1], f.t);
    const small = f.row === 'primary' || f.row === 'secondary' ? 0.2 : 1, z = mix(at.z[0], at.z[1], f.t) + f.jitter * 0.009 * small, lift = at.lift + (f.t - 0.5) * -0.002;
    // The quills are buried, or the front row would bristle at the neck.
    skin(this.base2, f.side, angle, z, f.row === 'marginal' ? -0.0035 : lift * 0.7);
    skin(this.dir2, f.side, end + f.jitter * 0.09 * small, z + f.length * 0.97, lift + 0.002).sub(this.base2).normalize();
    const middle = (angle + end) / 2;
    this.up2.set(f.side * Math.sin(middle), Math.cos(middle), 0);
    this.base.lerp(this.base2, fold); this.dir.lerp(this.dir2, fold).normalize(); this.up.lerp(this.up2, fold).normalize();
  }

  private poseTail(f: Feather, p: WingPose) {
    const fan = f.t * mix(0.1, 0.72, p.fan) + p.rudder * 0.5, roll = p.rudder * 0.9;
    this.base.set(f.t * 0.008, 0.0105 - Math.abs(f.t) * 0.003, 0.074);
    this.up.set(Math.sin(roll) + f.t * 0.12, Math.cos(roll), 0).normalize();
    this.dir.set(Math.sin(fan), 0, Math.cos(fan));
    this.dir.addScaledVector(this.up, p.elevator - Math.abs(f.t) * 0.03 - this.dir.dot(this.up)).normalize();
  }

  private write(mesh: THREE.InstancedMesh, i: number, width: number, thick: number, length: number) {
    this.across.crossVectors(this.up, this.dir).normalize();
    this.up.crossVectors(this.dir, this.across);
    this.m.makeBasis(this.across.multiplyScalar(width), this.up.multiplyScalar(thick), this.dir.multiplyScalar(length)).setPosition(this.base);
    mesh.setMatrixAt(i, this.m);
  }
}
