import * as THREE from 'three';
import { clamp01, FOLDED, growFeathers, mix, ON_BODY, poseOnBody, skin, type Feather, type Row } from './feathers.ts';
import { featherGeometry, featherMaterial } from './plumage.ts';
import type { Plumage } from './variants.ts';
import { stroke, type Stroke } from './wingbeat.ts';

/** How the wings and tail are held this frame. */
export interface WingPose {
  /** 0 spread, 1 folded against the body. */
  fold: number;
  /** 0 straight out, 1 swept back as in a dive. */
  sweep: number;
  /** Wing beat phase in radians, strength 0 to 1 and reach up and down in radians. */
  phase: number; beat: number; reach: number;
  /** Resting height of the wings in radians. */
  raise: number;
  /** -1 left to 1 right: the inner wing is drawn in, the outer one stretched. */
  turn: number;
  /** 0 to 1: tips bent up by the load, and fingers spread as when braking. */
  load: number; spread: number;
  /** Trembling of the feathers in the wind 0 to 1, and a running clock in seconds for it. */
  flutter: number; time: number;
  /** Tail fan 0 to 1, rudder and elevator in radians. */
  fan: number; rudder: number; elevator: number;
  /** Ruffled feathers, 0 to 1. */
  puff: number;
}

/** Shoulder to wrist and wrist to the last joint, for a span of about 0.67 m. */
const ARM = 0.095, HAND = 0.058;

/** One wing this frame. `arm` points forwards of straight out, `hand` back from it, `reach` shortens the bent arm. */
interface Held { lift: number; bend: number; flex: number; curl: number; arm: number; hand: number; reach: number; forward: number; slot: number }
const held = (): Held => ({ lift: 0, bend: 0, flex: 0, curl: 0, arm: 0, hand: 0, reach: 1, forward: 0, slot: 0 });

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

  private readonly stroke: Stroke = { lift: 0, bend: 0, forward: 0, flex: 0, curl: 0, tuck: 0 };
  private readonly held = [held(), held()];

  pose(p: WingPose) {
    stroke(this.stroke, p.phase, p.beat, p.reach);
    this.hold(this.held[0], -1, p); this.hold(this.held[1], 1, p);
    const shiver = p.flutter * (1 - p.fold) * 0.05;

    for (let i = 0; i < this.feathers.length; i++) {
      const f = this.feathers[i], k = f.side < 0 ? 0 : 1;
      if (f.row === 'tail') this.poseTail(f, p);
      else if (ON_BODY.has(f.row)) poseOnBody(f, p.fold, this.base, this.dir, this.up);
      else {
        // Only the free ends of the outer feathers tremble.
        const free = f.row === 'primary' ? f.t : f.row === 'secondary' ? 0.25 : 0;
        this.poseSpread(f, this.held[k], free > 0 ? Math.sin(p.time * 37 + f.t * 11 + k * 2) * shiver * free : 0);
        if (p.fold > 0) this.blendFolded(f, p.fold);
      }
      if (p.puff > 0) { this.dir.addScaledVector(this.up, p.puff * (0.35 + f.jitter)); this.dir.normalize(); }
      if (f.row === 'primary' && f.t === 1) this.tips[k].copy(this.base).addScaledVector(this.dir, f.length);
      // Under a closed wing the lining cannot be seen, so it need not be drawn.
      const seen = p.fold > 0.98 && (f.row === 'armpit' || f.row === 'lining') ? 0 : 1;
      this.write(this.mesh, i, f.width * seen, f.length * seen, f.length * seen);
    }

    for (let k = 0; k < 2; k++) for (let outer = 0; outer < 2; outer++) {
      const side = k ? 1 : -1, h = this.held[k];
      this.joint(this.base, side, h, outer);
      this.joint(this.wrist, side, h, 1);
      if (outer) this.handPoint(this.dir, side, h, 0.8); else this.dir.copy(this.wrist);
      this.base.lerp(this.base2.set(side * 0.02, 0.01, outer ? 0 : -0.03), p.fold);
      this.dir.lerp(this.base2.set(side * 0.02, 0.01, outer ? 0.02 : 0), p.fold).sub(this.base);
      const length = this.dir.length();
      this.dir.normalize(); this.up.set(0, 1, 0);
      const thick = 1 - p.fold * 0.95;
      this.write(this.bones, k * 2 + outer, (outer ? 0.003 : 0.0042) * thick, (outer ? 0.0024 : 0.0036) * thick, length);
    }
    this.mesh.instanceMatrix.needsUpdate = this.bones.instanceMatrix.needsUpdate = true;
  }

  private hold(h: Held, side: number, p: WingPose) {
    const { stroke: s } = this, inner = side * p.turn, sweep = clamp01(p.sweep + (inner > 0 ? inner * 0.24 : inner * 0.12));
    // Each wing makes its own tiny corrections, so a glide is never frozen.
    const t = p.time + side * 1.3, sway = (Math.sin(t * 1.7) * 0.6 + Math.sin(t * 2.9 + side) * 0.4) * (1 - p.beat);
    h.forward = s.forward;
    h.lift = p.raise + s.lift + sway * 0.022 - inner * 0.04;
    h.bend = 0.05 + s.bend + p.load * 0.1 - sweep * 0.1 + sway * 0.02;
    h.flex = s.flex + 0.1 * (1 - p.beat) + inner * 0.12 + sway * 0.03;
    h.curl = 0.16 * (1 - sweep) + s.curl + p.load * 0.26;
    // A closing wing folds at the elbow: the wrist stays beside the breast and comes in, instead of reaching ahead of the head.
    h.reach = 1 - 0.42 * sweep - 0.26 * s.tuck - 0.2 * p.fold;
    h.arm = mix(0.22, 0.5, sweep) + h.forward;
    h.hand = Math.min(1.5, mix(0.2, 1.4, sweep + sway * 0.03) + s.tuck * 0.75 - p.spread * 0.2) - h.forward;
    h.slot = s.tuck * 0.75 + p.spread * 0.4;
  }

  /** A point along the arm, shoulder to wrist. */
  private joint(out: THREE.Vector3, side: number, h: Held, t: number) {
    const arm = ARM * h.reach * t, reach = Math.cos(h.arm) * arm;
    return out.set(side * (0.032 + reach * Math.cos(h.lift)), 0.024 + reach * Math.sin(h.lift), -0.034 - Math.sin(h.arm) * arm);
  }

  private handPoint(out: THREE.Vector3, side: number, h: Held, t: number) {
    this.joint(out, side, h, 1);
    const reach = Math.cos(h.hand) * HAND * t;
    out.x += side * reach * Math.cos(h.lift + h.bend); out.y += reach * Math.sin(h.lift + h.bend); out.z += Math.sin(h.hand) * HAND * t;
    return out;
  }

  private poseSpread(f: Feather, h: Held, shiver: number) {
    // `along` runs 0 to 1 over the arm and 1 to 2 over the hand.
    let along: number, layer = 0, back = 0;
    if (f.row === 'primary') { along = 1 + f.t; layer = -0.0008; }
    else if (f.row === 'secondary') along = f.t * 1.02;
    else {
      along = f.t * (f.row === 'greater' ? 1.95 : 1.9);
      layer = { greater: 0.002, median: 0.0038, lesser: 0.0055, marginal: 0.0066, armpit: -0.0035, lining: -0.0075 }[f.row as 'greater'];
      back = { greater: 0, median: -0.002, lesser: -0.006, marginal: -0.013, armpit: -0.004, lining: -0.0145 }[f.row as 'greater'];
    }
    const outer = along > 1, plane = outer ? h.lift + h.bend : h.lift;
    if (outer) this.handPoint(this.base, f.side, h, along - 1);
    else this.joint(this.base, f.side, h, along);
    const root = 0.22 + h.forward, tip = Math.PI / 2 - h.hand * 0.95, fan = along < 1 ? mix(-0.05, root, along) : mix(root, tip, (along - 1) ** 0.9);
    const droop = h.flex * clamp01(along / 2) * (outer ? 1.1 : 0.6) + (outer ? h.curl * (along - 1) : 0) + shiver + f.jitter * 0.02;
    const out = Math.sin(fan), ahead = Math.cos(fan), cos = Math.cos(plane), sin = Math.sin(plane);
    this.up.set(-f.side * sin, cos, 0);
    this.dir.set(f.side * out * cos, out * sin, ahead).addScaledVector(this.up, droop - 0.06).normalize();
    this.base.addScaledVector(this.up, layer + along * 0.0006); this.base.z += back;
    if (f.row === 'armpit' || f.row === 'lining') this.up.negate();
    // Turned about their quills like the slats of a blind, the primaries let the air through.
    else if (f.row === 'primary') { const slot = h.slot * f.t; this.up.x += f.side * ahead * cos * slot; this.up.y += ahead * sin * slot; this.up.z -= out * slot; }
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
    const fan = f.t * mix(0.1, 0.8, p.fan) + p.rudder * 0.5, roll = p.rudder * 0.9;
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
