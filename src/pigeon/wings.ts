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

type Row = 'marginal' | 'lesser' | 'median' | 'greater' | 'secondary' | 'primary' | 'scapular' | 'lining' | 'armpit' | 'tail';
interface Feather { row: Row; side: number; t: number; length: number; width: number; jitter: number }

/** Blue-bar plumage, as on most city pigeons. */
const PALE = 0xb3b7c0, ASH = 0xa4a9b3, QUILL = 0x6c6a6f, TAIL = 0x7d828e, LINING = 0xc3c6cc;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Rows from the bottom layer up, in metres of a real pigeon: count, length, width, colour, dark bar, darker tip. */
const ROWS: { row: Exclude<Row, 'tail'>; count: number; length: [number, number]; width: [number, number]; color: [number, number]; band: [number, number]; tip: [number, number] }[] = [
  { row: 'armpit', count: 15, length: [0.066, 0.05], width: [0.022, 0.018], color: [LINING, LINING], band: [2, 2], tip: [0, 0] },
  { row: 'lining', count: 17, length: [0.04, 0.026], width: [0.02, 0.014], color: [LINING, LINING], band: [2, 2], tip: [0, 0] },
  { row: 'primary', count: 10, length: [0.108, 0.168], width: [0.027, 0.021], color: [ASH, QUILL], band: [2, 2], tip: [0.55, 0.72] },
  { row: 'secondary', count: 12, length: [0.088, 0.1], width: [0.029, 0.027], color: [PALE, ASH], band: [0.7, 0.9], tip: [0, 0.2] },
  { row: 'greater', count: 14, length: [0.056, 0.044], width: [0.024, 0.02], color: [PALE, ASH], band: [0.62, 0.95], tip: [0, 0.1] },
  { row: 'median', count: 15, length: [0.042, 0.032], width: [0.021, 0.017], color: [PALE, PALE], band: [2, 2], tip: [0, 0] },
  { row: 'lesser', count: 17, length: [0.036, 0.024], width: [0.018, 0.014], color: [PALE, ASH], band: [2, 2], tip: [0, 0] },
  { row: 'marginal', count: 17, length: [0.03, 0.018], width: [0.016, 0.012], color: [ASH, ASH], band: [2, 2], tip: [0, 0] },
  { row: 'scapular', count: 14, length: [0.066, 0.046], width: [0.023, 0.02], color: [ASH, PALE], band: [2, 2], tip: [0, 0] },
];

/** Where each row lies on a folded wing: distance along the body, angle from the back, height above the skin. */
const FOLDED: Record<Exclude<Row, 'tail'>, { z: [number, number]; angle: [number, number]; end: [number, number]; lift: number }> = {
  // The pale lining of the open wing vanishes under the folded one.
  armpit: { z: [-0.02, -0.02], angle: [0.6, 1.6], end: [0.6, 1.5], lift: -0.016 },
  lining: { z: [-0.03, -0.03], angle: [0.6, 1.6], end: [0.6, 1.5], lift: -0.016 },
  primary: { z: [0.012, 0.02], angle: [1.25, 0.75], end: [0.95, 0.35], lift: 0.0006 },
  secondary: { z: [0.004, 0.002], angle: [0.1, 1.65], end: [0.1, 1.3], lift: 0.0022 },
  greater: { z: [-0.018, -0.024], angle: [0.2, 1.78], end: [0.2, 1.66], lift: 0.0034 },
  median: { z: [-0.036, -0.041], angle: [0.4, 1.82], end: [0.36, 1.76], lift: 0.0043 },
  lesser: { z: [-0.052, -0.054], angle: [0.46, 1.86], end: [0.42, 1.82], lift: 0.005 },
  marginal: { z: [-0.06, -0.064], angle: [0.72, 1.84], end: [0.62, 1.86], lift: 0.0054 },
  scapular: { z: [-0.052, -0.03], angle: [0.02, 0.72], end: [0.04, 0.6], lift: 0.0062 },
};

/** Skin of the folded wing: z, half width, half height, centre height. Fuller than the body at the back. */
const SHELL = [
  [-0.09, 0.02, 0.018, 0.004], [-0.072, 0.0335, 0.027, 0.003], [-0.05, 0.0455, 0.0375, 0.002], [-0.02, 0.0495, 0.042, 0.001], [0.015, 0.0475, 0.039, 0.001],
  [0.05, 0.04, 0.032, 0.003], [0.085, 0.028, 0.022, 0.007], [0.12, 0.017, 0.014, 0.01], [0.16, 0.01, 0.009, 0.011], [0.2, 0.007, 0.006, 0.011],
];

function skin(out: THREE.Vector3, side: number, angle: number, z: number, lift: number) {
  let i = 0;
  while (i < SHELL.length - 2 && SHELL[i + 1][0] < z) i++;
  const a = SHELL[i], b = SHELL[i + 1], t = clamp01((z - a[0]) / (b[0] - a[0]));
  return out.set(side * Math.sin(angle) * (mix(a[1], b[1], t) + lift), mix(a[3], b[3], t) + Math.cos(angle) * (mix(a[2], b[2], t) + lift), z);
}

/** Shoulder to wrist and wrist to the last joint, for a span of about 0.67 m. */
const ARM = 0.095, HAND = 0.058;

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
    const add = (feather: Omit<Feather, 'jitter'>, color: THREE.Color, band: [number, number], tip: number) => {
      const jitter = Math.sin(++n * 12.9898) * 0.5;
      this.feathers.push({ ...feather, jitter });
      colors.push(color.multiplyScalar(1 + jitter * 0.1)); bands.push(...band, tip, jitter + 0.5);
    };
    for (let i = 0; i < 12; i++) {
      const t = i / 5.5 - 1;
      add({ row: 'tail', side: 0, t, length: 0.108 - Math.abs(t) * 0.01, width: 0.026 }, new THREE.Color(TAIL), [0.76, 0.93], 0.12);
    }
    for (const { row, count, length, width, color, band, tip } of ROWS) for (const side of [-1, 1]) for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      add({ row, side, t, length: mix(length[0], length[1], row === 'primary' ? Math.min(1, t * 1.25) ** 0.8 : t), width: mix(width[0], width[1], t) },
        new THREE.Color(color[0]).lerp(new THREE.Color(color[1]), t), row === 'greater' && t > 0.72 ? [2, 2] : band, mix(tip[0], tip[1], t));
    }

    const geometry = featherGeometry();
    geometry.setAttribute('band', new THREE.InstancedBufferAttribute(new Float32Array(bands), 4));
    this.mesh = new THREE.InstancedMesh(geometry, featherMaterial(), this.feathers.length);
    colors.forEach((color, i) => this.mesh.setColorAt(i, color));
    this.bones = new THREE.InstancedMesh(
      new THREE.CapsuleGeometry(1, 2, 4, 10).rotateX(Math.PI / 2).scale(1, 1, 0.25).translate(0, 0, 0.5),
      new THREE.MeshStandardMaterial({ color: 0x7f828b, roughness: 0.95 }), 4,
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
    if (f.row === 'scapular') {
      // Shoulder feathers belong to the back and lie over the root of the wing.
      const angle = mix(0.08, 1.15, f.t), z = -0.05 + (f.jitter + 0.5) * 0.014;
      skin(this.base, f.side, angle, z, 0);
      skin(this.dir, f.side, angle * 1.05, z + f.length, 0.0015).sub(this.base).normalize();
      this.up.set(f.side * Math.sin(angle), Math.cos(angle), 0);
      return;
    }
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
    skin(this.base2, f.side, angle, z, f.row === 'marginal' || f.row === 'scapular' ? -0.0035 : lift * 0.7);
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
