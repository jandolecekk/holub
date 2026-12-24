import * as THREE from 'three';
import { featherGeometry, featherMaterial } from './plumage.ts';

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

type Row = 'edge' | 'lesser' | 'greater' | 'secondary' | 'primary' | 'tail';
interface Feather { row: Row; side: number; t: number; length: number; width: number; jitter: number }

const LIGHT = 0xa9b1c0, MID = 0x8b93a5, DARK = 0x3b3f4e, TAIL = 0x7c8497;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Rows from the bottom layer up: count, length, width, colour, dark bar. */
const ROWS: { row: Row; count: number; length: [number, number]; width: number; color: [number, number]; band: [number, number] }[] = [
  { row: 'primary', count: 10, length: [0.125, 0.175], width: 0.03, color: [MID, DARK], band: [0.62, 1.2] },
  { row: 'secondary', count: 10, length: [0.112, 0.118], width: 0.03, color: [MID, MID], band: [0.7, 0.93] },
  { row: 'greater', count: 13, length: [0.082, 0.07], width: 0.031, color: [LIGHT, MID], band: [0.66, 0.92] },
  { row: 'lesser', count: 13, length: [0.07, 0.055], width: 0.03, color: [LIGHT, LIGHT], band: [2, 2] },
  { row: 'edge', count: 11, length: [0.06, 0.04], width: 0.028, color: [LIGHT, LIGHT], band: [2, 2] },
];

/** Where each row lies on a folded wing: distance along the body, angle from the back, height above the skin. */
const FOLDED: Record<Exclude<Row, 'tail'>, { z: [number, number]; angle: [number, number]; end: [number, number]; lift: number }> = {
  primary: { z: [0.035, 0.06], angle: [1.15, 0.6], end: [0.85, 0.3], lift: 0.002 },
  secondary: { z: [0, 0.01], angle: [0.28, 1.6], end: [0.2, 1.25], lift: 0.005 },
  greater: { z: [-0.045, -0.035], angle: [0.25, 1.8], end: [0.22, 1.65], lift: 0.008 },
  lesser: { z: [-0.085, -0.075], angle: [0.3, 1.9], end: [0.25, 1.85], lift: 0.011 },
  edge: { z: [-0.115, -0.108], angle: [0.45, 1.9], end: [0.35, 1.9], lift: 0.013 },
};

/** Skin of the folded wing: z, half width, half height, centre height. Fuller than the body at the back. */
const SHELL = [
  [-0.13, 0.04, 0.045, 0.012], [-0.1, 0.06, 0.058, 0.008], [-0.06, 0.074, 0.068, 0.004], [0, 0.079, 0.07, 0.002],
  [0.05, 0.073, 0.063, 0.004], [0.1, 0.056, 0.047, 0.01], [0.15, 0.036, 0.03, 0.016], [0.21, 0.02, 0.016, 0.02], [0.3, 0.012, 0.01, 0.02],
];

function skin(out: THREE.Vector3, side: number, angle: number, z: number, lift: number) {
  let i = 0;
  while (i < SHELL.length - 2 && SHELL[i + 1][0] < z) i++;
  const a = SHELL[i], b = SHELL[i + 1], t = clamp01((z - a[0]) / (b[0] - a[0]));
  return out.set(side * Math.sin(angle) * (mix(a[1], b[1], t) + lift), mix(a[3], b[3], t) + Math.cos(angle) * (mix(a[2], b[2], t) + lift), z);
}

const ARM = 0.125, HAND = 0.1;

/** Every feather of both wings and the tail in one draw call, posed on the CPU. */
export class Wings {
  readonly object = new THREE.Group();
  readonly tips = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly feathers: Feather[] = [];
  private readonly mesh: THREE.InstancedMesh;
  private readonly bones: THREE.InstancedMesh;

  constructor() {
    const colors: THREE.Color[] = [], bands: number[] = [];
    let n = 0;
    const add = (feather: Omit<Feather, 'jitter'>, color: THREE.Color, band: [number, number]) => {
      const jitter = Math.sin(++n * 12.9898) * 0.5;
      this.feathers.push({ ...feather, jitter });
      colors.push(color.multiplyScalar(1 + jitter * 0.12)); bands.push(...band);
    };
    for (let i = 0; i < 12; i++) {
      const t = i / 5.5 - 1;
      add({ row: 'tail', side: 0, t, length: 0.135 - Math.abs(t) * 0.012, width: 0.032 }, new THREE.Color(TAIL), [0.72, 0.93]);
    }
    for (const { row, count, length, width, color, band } of ROWS) for (const side of [-1, 1]) for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      add({ row, side, t, length: mix(length[0], length[1], row === 'primary' ? Math.min(1, t * 1.35) : t), width },
        new THREE.Color(color[0]).lerp(new THREE.Color(color[1]), t), band);
    }

    const geometry = featherGeometry();
    geometry.setAttribute('band', new THREE.InstancedBufferAttribute(new Float32Array(bands), 2));
    this.mesh = new THREE.InstancedMesh(geometry, featherMaterial(), this.feathers.length);
    colors.forEach((color, i) => this.mesh.setColorAt(i, color));
    this.bones = new THREE.InstancedMesh(
      new THREE.CapsuleGeometry(1, 2, 4, 10).rotateX(Math.PI / 2).scale(1, 1, 0.25).translate(0, 0, 0.5),
      new THREE.MeshStandardMaterial({ color: MID, roughness: 0.85 }), 4,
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
      else {
        this.poseSpread(f, lift, bend, flex, arm, hand);
        if (p.fold > 0) this.blendFolded(f, p.fold);
      }
      if (p.puff > 0) { this.dir.addScaledVector(this.up, p.puff * (0.35 + f.jitter)); this.dir.normalize(); }
      this.write(this.mesh, i, f.width * (f.row === 'tail' ? 1 : mix(1, 0.95, p.fold)), f.length, f.length);
    }

    for (const side of [-1, 1]) {
      const k = side < 0 ? 0 : 1;
      for (const outer of [0, 1]) {
        this.joint(this.base, side, lift, arm, outer ? 1 : 0);
        this.joint(this.wrist, side, lift, arm, 1);
        if (outer) this.handPoint(this.dir, side, lift, bend, arm, hand, 0.8); else this.dir.copy(this.wrist);
        this.base.lerp(this.base2.set(side * 0.03, 0.02, outer ? 0 : -0.05), p.fold);
        this.dir.lerp(this.base2.set(side * 0.03, 0.02, outer ? 0.03 : 0), p.fold).sub(this.base);
        const length = this.dir.length();
        this.dir.normalize(); this.up.set(0, 1, 0);
        const thick = 1 - p.fold * 0.95;
        this.write(this.bones, k * 2 + outer, (outer ? 0.005 : 0.0075) * thick, (outer ? 0.005 : 0.0075) * thick, length);
      }
      this.handPoint(this.tips[k], side, lift, bend, arm, hand, 1.9);
    }
    this.mesh.instanceMatrix.needsUpdate = this.bones.instanceMatrix.needsUpdate = true;
  }

  /** A point along the arm, shoulder to wrist. */
  private joint(out: THREE.Vector3, side: number, lift: number, arm: number, t: number) {
    const reach = Math.cos(arm) * ARM * t;
    return out.set(side * (0.045 + reach * Math.cos(lift)), 0.04 + reach * Math.sin(lift), -0.045 - Math.sin(arm) * ARM * t);
  }

  private handPoint(out: THREE.Vector3, side: number, lift: number, bend: number, arm: number, hand: number, t: number) {
    this.joint(out, side, lift, arm, 1);
    const reach = Math.cos(hand) * HAND * t;
    out.x += side * reach * Math.cos(lift + bend); out.y += reach * Math.sin(lift + bend); out.z += Math.sin(hand) * HAND * t;
    return out;
  }

  private poseSpread(f: Feather, lift: number, bend: number, flex: number, arm: number, hand: number) {
    // `along` runs 0 to 1 over the arm and 1 to 2 over the hand.
    let along: number, layer: number, back: number;
    if (f.row === 'primary') { along = 1 + f.t; layer = -0.001; back = 0; }
    else if (f.row === 'secondary') { along = f.t * 1.02; layer = 0; back = 0; }
    else { along = f.t * 1.85; layer = f.row === 'greater' ? 0.004 : f.row === 'lesser' ? 0.008 : 0.011; back = f.row === 'greater' ? 0 : f.row === 'lesser' ? -0.004 : -0.012; }
    const outer = along > 1, plane = outer ? lift + bend : lift;
    if (outer) this.handPoint(this.base, f.side, lift, bend, arm, hand, along - 1);
    else this.joint(this.base, f.side, lift, arm, along);
    const tip = Math.PI / 2 - hand * 0.95, fan = along < 1 ? mix(-0.05, 0.22, along) : mix(0.22, tip, (along - 1) ** 0.9);
    const droop = flex * clamp01(along / 2) * (outer ? 1.1 : 0.6) + f.jitter * 0.02;
    const out = Math.sin(fan), cos = Math.cos(plane), sin = Math.sin(plane);
    this.up.set(-f.side * sin, cos, 0);
    this.dir.set(f.side * out * cos, out * sin, Math.cos(fan)).addScaledVector(this.up, droop - 0.06).normalize();
    this.base.addScaledVector(this.up, layer + along * 0.001); this.base.z += back;
  }

  private blendFolded(f: Feather, fold: number) {
    const at = FOLDED[f.row as Exclude<Row, 'tail'>], angle = mix(at.angle[0], at.angle[1], f.t), end = mix(at.end[0], at.end[1], f.t);
    const z = mix(at.z[0], at.z[1], f.t), lift = at.lift + (f.t - 0.5) * -0.002;
    skin(this.base2, f.side, angle, z, lift);
    skin(this.dir2, f.side, end, z + f.length * 0.97, lift + 0.002).sub(this.base2).normalize();
    const middle = (angle + end) / 2;
    this.up2.set(f.side * Math.sin(middle), Math.cos(middle), 0);
    this.base.lerp(this.base2, fold); this.dir.lerp(this.dir2, fold).normalize(); this.up.lerp(this.up2, fold).normalize();
  }

  private poseTail(f: Feather, p: WingPose) {
    const fan = f.t * mix(0.13, 0.72, p.fan) + p.rudder * 0.5, roll = p.rudder * 0.9;
    this.base.set(f.t * 0.013, 0.016 - Math.abs(f.t) * 0.004, 0.125);
    this.up.set(Math.sin(roll) + f.t * 0.12, Math.cos(roll), 0).normalize();
    this.dir.set(Math.sin(fan), 0, Math.cos(fan));
    this.dir.addScaledVector(this.up, p.elevator - Math.abs(f.t) * 0.04 - this.dir.dot(this.up)).normalize();
  }

  private write(mesh: THREE.InstancedMesh, i: number, width: number, thick: number, length: number) {
    this.across.crossVectors(this.up, this.dir).normalize();
    this.up.crossVectors(this.dir, this.across);
    this.m.makeBasis(this.across.multiplyScalar(width), this.up.multiplyScalar(thick), this.dir.multiplyScalar(length)).setPosition(this.base);
    mesh.setMatrixAt(i, this.m);
  }
}
