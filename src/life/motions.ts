/** How people move. Every motion is worked out here from joint angles, once, and then read by the shader. Pure logic. */

export type V3 = [number, number, number];
/** Rotation as x, y, z, w. */
export type Q = [number, number, number, number];

/** Order of the bones in people.bin. A parent always comes first. */
export const BONES = ['pelvis', 'spine', 'chest', 'neck', 'head', 'clavicle.L', 'upperarm.L', 'forearm.L', 'hand.L', 'clavicle.R', 'upperarm.R', 'forearm.R', 'hand.R', 'thigh.L', 'shin.L', 'foot.L', 'thigh.R', 'shin.R', 'foot.R'] as const;
export const PARENT = [-1, 0, 1, 2, 3, 2, 5, 6, 7, 2, 9, 10, 11, 0, 13, 14, 0, 16, 17];
export const HEAD = 4, HAND_L = 8, HAND_R = 12, CHEST = 2;

/** One arm: where the upper arm and the forearm point, as angles. Forward 0 hangs down, 90 is straight ahead, 180 up. */
interface Arm { raise: number; out: number; bend: number; /** Turns the bent forearm inwards. */ inward: number }
interface Leg { hip: number; knee: number; ankle: number; out?: number }
interface Pose {
  sink?: number; sway?: number; /** Degrees: forward, sideways, turn. */ pelvis?: V3; trunk?: V3; head?: V3;
  armL: Arm; armR: Arm; legL: Leg; legR: Leg;
}

const RAD = Math.PI / 180;
/** Joint angles over one stride of normal walking, heel strike first, in tenths of the stride. */
const HIP = [28, 25, 16, 5, -5, -11, -6, 10, 24, 30], KNEE = [4, 15, 17, 10, 6, 10, 34, 60, 50, 16], ANKLE = [0, -5, 3, 8, 11, 4, -16, -6, 1, 1];
const RUN_HIP = [38, 30, 14, -4, -14, -6, 16, 38, 48, 46], RUN_KNEE = [18, 38, 34, 20, 26, 62, 95, 98, 64, 26], RUN_ANKLE = [2, 14, 18, 2, -20, -14, 0, 4, 4, 2];
function cycle(table: number[], at: number): number {
  const n = table.length, x = ((at % 1) + 1) % 1 * n, i = Math.floor(x), t = x - i, [a, b, c, d] = [table[(i + n - 1) % n], table[i], table[(i + 1) % n], table[(i + 2) % n]];
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}
const wave = (at: number, turns = 1, shift = 0) => Math.sin((at * turns + shift) * Math.PI * 2);
const hang = (raise = 2, bend = 14): Arm => ({ raise, out: 9, bend, inward: 12 });
const stand: Leg = { hip: 1, knee: 3, ankle: 2, out: 4 };

function walk(at: number): Pose {
  // Sightseers stroll, so the steps are shorter than in a normal walk.
  const leg = (t: number): Leg => ({ hip: cycle(HIP, t) * 0.74, knee: cycle(KNEE, t) * 0.85, ankle: cycle(ANKLE, t) * 0.8, out: 1.5 });
  const arm = (t: number): Arm => { const s = -Math.cos(t * Math.PI * 2); return { raise: 3 + s * 14, out: 8, bend: 16 + Math.max(0, s) * 14, inward: 16 }; };
  return { sway: wave(at, 1, 0) * 0.018, pelvis: [3, wave(at, 1) * 3, Math.cos(at * Math.PI * 2) * 5], trunk: [3, -wave(at, 1) * 2, -Math.cos(at * Math.PI * 2) * 6], head: [-2, 0, 0], armL: arm(at), armR: arm(at + 0.5), legL: leg(at), legR: leg(at + 0.5) };
}
function run(at: number): Pose {
  const leg = (t: number): Leg => ({ hip: cycle(RUN_HIP, t), knee: cycle(RUN_KNEE, t), ankle: cycle(RUN_ANKLE, t), out: 1 });
  const arm = (t: number): Arm => ({ raise: 5 - Math.cos(t * Math.PI * 2) * 42, out: 14, bend: 88, inward: 24 });
  return { sink: -Math.abs(wave(at, 1, 0.1)) * 0.05, pelvis: [10, 0, Math.cos(at * Math.PI * 2) * 8], trunk: [8, 0, -Math.cos(at * Math.PI * 2) * 14], head: [-12, 0, 0], armL: arm(at), armR: arm(at + 0.5), legL: leg(at), legR: leg(at + 0.5) };
}
const idle = (at: number): Pose => ({ sway: wave(at) * 0.02, pelvis: [0, wave(at) * 2, 0], trunk: [1 + wave(at, 3) * 0.6, -wave(at) * 2.5, wave(at, 1, 0.2) * 3], head: [2, 0, wave(at, 1, 0.3) * 14], armL: hang(3 + wave(at, 2) * 2), armR: hang(1, 20), legL: stand, legR: { ...stand, hip: 4, knee: 8 } });
const seat: Leg = { hip: 86, knee: 84, ankle: 4, out: 6 };

/** name: [frames, seconds for one round, pose at 0..1]. Rounds of `walk` and `run` are measured in metres instead. */
const CLIPS = {
  walk: [24, 1, walk],
  run: [24, 1, run],
  idle: [32, 5, idle],
  photo: [30, 4, (at: number): Pose => ({ ...idle(at), trunk: [-3, 0, wave(at) * 2], head: [4, 0, wave(at) * 2], armL: { raise: 58, out: 4, bend: 78, inward: 42 }, armR: { raise: 58, out: 4, bend: 78, inward: 42 } })],
  /** Filming something high up. */
  film: [30, 3, (at: number): Pose => ({ ...idle(at), trunk: [-10, 0, wave(at) * 3], head: [-22, 0, 0], armL: { raise: 96, out: 4, bend: 52, inward: 34 }, armR: { raise: 96, out: 4, bend: 52, inward: 34 } })],
  look: [30, 3, (at: number): Pose => ({ ...idle(at), trunk: [-9, 0, wave(at) * 4], head: [-36, 0, wave(at) * 8], armL: hang(2, 16), armR: { raise: 62 + wave(at) * 3, out: 28, bend: 128, inward: 30 } })],
  startled: [16, 0.5, (at: number): Pose => ({ sink: 0.03, pelvis: [-3, 0, 0], trunk: [-8 + wave(at) * 2, 0, 0], head: [-18, 0, wave(at) * 6], armL: { raise: 50 + wave(at) * 8, out: 40, bend: 100, inward: 6 }, armR: { raise: 54 - wave(at) * 8, out: 40, bend: 104, inward: 6 }, legL: { hip: 12, knee: 16, ankle: 4, out: 8 }, legR: { hip: -4, knee: 12, ankle: 8, out: 8 } })],
  /** Shakes a fist at the sky. */
  angry: [24, 0.75, (at: number): Pose => ({ pelvis: [2, 0, 6], trunk: [-4 + wave(at) * 4, 0, 10 + wave(at) * 4], head: [-28 + wave(at) * 4, 0, 0], armL: { raise: -8, out: 34, bend: 88, inward: 52 }, armR: { raise: 138 + wave(at) * 16, out: 16, bend: 62 - wave(at) * 26, inward: 10 }, legL: { hip: 16, knee: 10, ankle: -4, out: 5 }, legR: { hip: -8, knee: 5, ankle: 8, out: 6 } })],
  /** Bent forward, wiping the hair. */
  wipe: [24, 0.9, (at: number): Pose => ({ pelvis: [6, 0, 0], trunk: [14, 0, wave(at) * 4], head: [24, wave(at) * 8, 0], armL: { raise: 40, out: 30, bend: 110, inward: 20 }, armR: { raise: 104 + wave(at) * 5, out: 40, bend: 128 + wave(at, 1, 0.25) * 8, inward: 40 }, legL: { hip: 10, knee: 10, ankle: 4, out: 5 }, legR: { hip: 4, knee: 8, ankle: 6, out: 5 } })],
  cheer: [24, 0.7, (at: number): Pose => ({ sink: -Math.max(0, wave(at)) * 0.04, trunk: [-6, 0, 0], head: [-14, 0, 0], armL: { raise: 158 + wave(at) * 8, out: 22, bend: 24, inward: 0 }, armR: { raise: 158 - wave(at) * 8, out: 22, bend: 24, inward: 0 }, legL: stand, legR: stand })],
  clap: [16, 0.42, (at: number): Pose => ({ ...idle(at), head: [-6, 0, 0], armL: { raise: 44, out: 6 + wave(at) * 6, bend: 74, inward: 34 }, armR: { raise: 44, out: 6 + wave(at) * 6, bend: 74, inward: 34 } })],
  duck: [16, 0.8, (at: number): Pose => ({ sink: 0.22, pelvis: [22, 0, 0], trunk: [34 + wave(at) * 2, 0, 0], head: [22, 0, 0], armL: { raise: 128, out: 34, bend: 118, inward: 30 }, armR: { raise: 128, out: 34, bend: 118, inward: 30 }, legL: { hip: 56, knee: 72, ankle: 18, out: 8 }, legR: { hip: 40, knee: 78, ankle: 26, out: 8 } })],
  pockets: [24, 1, (at: number): Pose => ({ ...walk(at), armL: { raise: -6, out: 17, bend: 40, inward: 12 }, armR: { raise: -6, out: 17, bend: 40, inward: 12 } })],
  /** Walking with the eyes on the phone. */
  texting: [24, 1, (at: number): Pose => ({ ...walk(at), head: [26, 0, 0], armR: { raise: 24, out: 6, bend: 86, inward: 26 } })],
  /** Walking and eating; one bite per round. */
  snack: [24, 1, (at: number): Pose => { const bite = Math.max(0, wave(at)) ** 0.5; return { ...walk(at), head: [4 + bite * 8, 0, 0], armR: { raise: 34 + bite * 18, out: 8, bend: 88 + bite * 38, inward: 24 + bite * 10 } }; }],
  /** Hand in hand; the partner is on the left or on the right. */
  handL: [24, 1, (at: number): Pose => ({ ...walk(at), armL: { raise: 3 + wave(at) * 7, out: 21, bend: 10, inward: -6 } })],
  handR: [24, 1, (at: number): Pose => ({ ...walk(at), armR: { raise: 3 + wave(at) * 7, out: 21, bend: 10, inward: -6 } })],
  /** A guide explaining, one umbrella up, the other hand pointing. */
  point: [24, 3, (at: number): Pose => ({ ...idle(at), trunk: [0, 0, wave(at) * 14], head: [-4, 0, wave(at, 1, 0.1) * 22], armR: { raise: 48, out: 8, bend: 92, inward: 4 }, armL: { raise: 78 + wave(at) * 12, out: 34, bend: 10 + Math.max(0, wave(at, 2)) * 30, inward: 0 } })],
  talk: [24, 1.7, (at: number): Pose => ({ ...idle(at), head: [0, 0, wave(at, 2) * 6], armL: { raise: 22 + wave(at) * 14, out: 14, bend: 72 + wave(at, 2) * 14, inward: 6 }, armR: { raise: 22 - wave(at, 1, 0.2) * 16, out: 14, bend: 74, inward: 4 } })],
  /** An outstretched finger that shakes. */
  blame: [16, 0.5, (at: number): Pose => ({ pelvis: [4, 0, -8], trunk: [8, 0, -12], head: [4, 0, wave(at) * 5], armL: { raise: -10, out: 30, bend: 90, inward: 50 }, armR: { raise: 82 + wave(at) * 7, out: 4, bend: 8, inward: 4 }, legL: { hip: -6, knee: 6, ankle: 8, out: 5 }, legR: { hip: 18, knee: 12, ankle: -4, out: 5 } })],
  /** Palms up: it was not me. */
  shrug: [24, 1.2, (at: number): Pose => { const up = 0.6 + 0.4 * wave(at); return { ...idle(at), trunk: [-3, 0, 0], head: [2, 10 * up, 0], armL: { raise: 12, out: 24 + 6 * up, bend: 96, inward: -48 }, armR: { raise: 12, out: 24 + 6 * up, bend: 96, inward: -48 } }; }],
  /** Both hands on the head: not again. */
  despair: [24, 1.6, (at: number): Pose => ({ pelvis: [10, 0, 0], trunk: [22, 0, wave(at) * 9], head: [20, 0, wave(at, 2) * 12], armL: { raise: 112, out: 44, bend: 122, inward: 34 }, armR: { raise: 112, out: 44, bend: 122, inward: 34 }, legL: { hip: 14, knee: 18, ankle: 4, out: 7 }, legR: { hip: 6, knee: 18, ankle: 12, out: 7 } })],
  /** Things to do while standing: reading the phone, eating, showing something to nobody in particular. */
  read: [24, 3.4, (at: number): Pose => ({ ...idle(at), head: [28, 0, wave(at) * 4], armL: hang(2 + wave(at) * 3, 24), armR: { raise: 26, out: 6, bend: 88, inward: 28 } })],
  munch: [24, 2.2, (at: number): Pose => { const bite = Math.max(0, wave(at)) ** 0.5; return { ...idle(at), head: [2 + bite * 9, 0, wave(at, 1, 0.4) * 16], armR: { raise: 34 + bite * 18, out: 8, bend: 88 + bite * 38, inward: 24 + bite * 10 } }; }],
  show: [32, 4.5, (at: number): Pose => { const up = Math.min(1, Math.max(0, wave(at) * 2 + 0.6)); return { ...idle(at), trunk: [-2, 0, 8 * up], head: [-6 * up, 0, 10 * up + wave(at, 1, 0.3) * 6], armR: { raise: 4 + 84 * up, out: 12 + 8 * up, bend: 14 - 8 * up, inward: 6 } }; }],
  /** Taking a picture of the own sleeve. */
  sleeve: [24, 3, (at: number): Pose => ({ ...idle(at), trunk: [5, 0, -14], head: [22, 0, -26], armL: { raise: 50 + wave(at) * 3, out: 26, bend: 34, inward: 26 }, armR: { raise: 46, out: 2, bend: 92, inward: 36 } })],
  /** Walking under an umbrella, or a guide holding one up. */
  carry: [24, 1, (at: number): Pose => ({ ...walk(at), armR: { raise: 48 + wave(at, 2) * 2, out: 8, bend: 92, inward: 4 } })],
  hold: [30, 4, (at: number): Pose => ({ ...idle(at), armR: { raise: 48, out: 8, bend: 92, inward: 4 } })],
  sit: [32, 6, (at: number): Pose => ({ sink: 0.42, trunk: [6 + wave(at) * 2, 0, wave(at, 1, 0.3) * 5], head: [4, 0, wave(at) * 16], armL: { raise: 30, out: 10, bend: 62, inward: 28 }, armR: { raise: 34 + Math.max(0, wave(at)) * 14, out: 12, bend: 62 + Math.max(0, wave(at)) ** 2 * 62, inward: 28 }, legL: seat, legR: seat })],
  protest: [24, 0.75, (at: number): Pose => ({ sink: 0.42, trunk: [-6 + wave(at) * 3, 0, 0], head: [-34, 0, wave(at) * 5], armL: { raise: 36, out: 30, bend: 70, inward: 0 }, armR: { raise: 128 + wave(at) * 15, out: 18, bend: 66 - wave(at) * 24, inward: 8 }, legL: seat, legR: seat })],
  /** Rubbing the bonnet of a car. */
  polish: [24, 1.3, (at: number): Pose => ({ pelvis: [12, 0, 0], trunk: [24, 0, wave(at) * 5], head: [6, 0, 0], armL: { raise: 38, out: 16, bend: 20, inward: 10 }, armR: { raise: 52 + wave(at, 1, 0.25) * 9, out: 12 + wave(at) * 14, bend: 26 - wave(at, 1, 0.25) * 12, inward: 6 }, legL: { hip: 26, knee: 14, ankle: 0, out: 5 }, legR: { hip: 2, knee: 6, ankle: 14, out: 5 } })],
} satisfies Record<string, [number, number, (at: number) => Pose]>;

export type Motion = keyof typeof CLIPS;
/** Motions that follow the ground: their speed comes from the way covered, so feet do not slide. */
export const GOING: readonly Motion[] = ['walk', 'pockets', 'texting', 'snack', 'handL', 'handR', 'carry', 'run'];
export interface Clip { from: number; frames: number; seconds: number }
export const clips = {} as Record<Motion, Clip>;
export let FRAMES = 0;
for (const name of Object.keys(CLIPS) as Motion[]) { const [frames, seconds] = CLIPS[name]; clips[name] = { from: FRAMES, frames, seconds }; FRAMES += frames; }

/**
 * Matrices for every frame of every motion for one body: rows of a 3x4 matrix per bone, FRAMES x bones x 12 numbers.
 * They move a vertex from the modelled stance into the pose. Feet are put on the ground.
 * Returns how many metres one round of walking or running covers for this body.
 */
export function bakeBody(joints: V3[], out: Float32Array, offset: number): Partial<Record<Motion, number>> {
  const strides: Partial<Record<Motion, number>> = {};
  const soles = joints[15][1]; // height of the ankle
  for (const name of Object.keys(CLIPS) as Motion[]) {
    const [frames, , pose] = CLIPS[name], { from } = clips[name];
    let covered = 0, before: V3[] | null = null;
    for (let f = 0; f < frames; f++) {
      const { turns, places } = solve(joints, pose(f / frames), soles);
      // The foot on the ground is pushed back; that is how far the body gets.
      if (before) { const foot = places[15][1] < places[18][1] ? 15 : 18; covered += Math.max(0, places[foot][2] - before[foot][2]); }
      before = places;
      for (let b = 0; b < BONES.length; b++) {
        const m = matrix(turns[b]), at = offset + ((from + f) * BONES.length + b) * 12, j = joints[b], p = places[b];
        for (let r = 0; r < 3; r++) {
          out[at + r * 4] = m[r * 3]; out[at + r * 4 + 1] = m[r * 3 + 1]; out[at + r * 4 + 2] = m[r * 3 + 2];
          out[at + r * 4 + 3] = p[r] - (m[r * 3] * j[0] + m[r * 3 + 1] * j[1] + m[r * 3 + 2] * j[2]);
        }
      }
    }
    if (GOING.includes(name)) strides[name] = (covered * frames) / (frames - 1) * (name === 'run' ? 1.5 : 1); // running has a flight phase
  }
  return strides;
}

/** Turns angles into a rotation and a place for every bone. The body looks along -z, its left is -x. */
export function solve(joints: V3[], pose: Pose, soles: number): { turns: Q[]; places: V3[] } {
  const turns: Q[] = [], places: V3[] = [], none: V3 = [0, 0, 0];
  const lean = ([forward, side, turn]: V3): Q => times(times(about([0, 1, 0], -turn * RAD), about([1, 0, 0], -forward * RAD)), about([0, 0, 1], side * RAD));
  const pelvis = lean(pose.pelvis ?? none), trunk = pose.trunk ?? none, half = lean([trunk[0] / 2, trunk[1] / 2, trunk[2] / 2]);
  turns[0] = pelvis; turns[1] = times(pelvis, half); turns[2] = times(turns[1], half);
  // The head stays level by itself, as real heads do.
  const face = lean(pose.head ?? none);
  turns[4] = times(mixQ(turns[2], [0, 0, 0, 1], 0.7), face); turns[3] = mixQ(turns[2], turns[4], 0.5);
  const bone = (from: number, to: number): V3 => norm(sub(joints[to], joints[from]));
  for (const [clavicle, side, arm, thigh, leg] of [[5, -1, pose.armL, 13, pose.legL], [9, 1, pose.armR, 16, pose.legR]] as const) {
    const lift = Math.max(0, arm.raise - 70) * 0.28 * RAD;
    turns[clavicle] = times(turns[2], about([0, 0, 1], side * lift));
    // Directions in the frame of the chest.
    const up = arm.raise * RAD, out = arm.out * RAD, upper = norm([side * Math.sin(out), -Math.cos(up) * Math.cos(out), -Math.sin(up) * Math.cos(out)]);
    const total = up + arm.bend * RAD, lower = norm([side * (Math.sin(out) * Math.cos(arm.bend * RAD) - Math.sin(arm.inward * RAD) * Math.sin(arm.bend * RAD)), -Math.cos(total), -Math.sin(total)]);
    turns[clavicle + 1] = swing(turns[clavicle], bone(clavicle + 1, clavicle + 2), rotate(turns[2], upper));
    turns[clavicle + 2] = swing(turns[clavicle + 1], bone(clavicle + 2, clavicle + 3), rotate(turns[2], lower));
    turns[clavicle + 3] = turns[clavicle + 2];
    const hip = leg.hip * RAD, shin = hip - leg.knee * RAD, spread = Math.sin((leg.out ?? 0) * RAD) * side;
    turns[thigh] = swing(IDENTITY, bone(thigh, thigh + 1), norm([spread, -Math.cos(hip), -Math.sin(hip)]));
    turns[thigh + 1] = swing(turns[thigh], bone(thigh + 1, thigh + 2), norm([spread, -Math.cos(shin), -Math.sin(shin)]));
    turns[thigh + 2] = about([1, 0, 0], shin + leg.ankle * RAD);
  }
  places[0] = [...joints[0]];
  for (let b = 1; b < BONES.length; b++) places[b] = add(places[PARENT[b]], rotate(turns[PARENT[b]], sub(joints[b], joints[PARENT[b]])));
  // Stand on the lower foot: heel and ball of both feet are checked. `sink` then lowers seated people below that.
  let low = Infinity;
  for (const foot of [15, 18]) for (const reach of [0.06, -0.15]) low = Math.min(low, places[foot][1] + rotate(turns[foot], [0, -soles, reach])[1]);
  const seated = (pose.sink ?? 0) > 0.4, down = seated ? joints[0][1] - 0.55 : low + Math.min(0, pose.sink ?? 0);
  for (const p of places) { p[1] -= down; p[0] += pose.sway ?? 0; }
  return { turns, places };
}

const IDENTITY: Q = [0, 0, 0, 1];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const about = (axis: V3, angle: number): Q => { const s = Math.sin(angle / 2); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)]; };
const times = (a: Q, b: Q): Q => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export function rotate(q: Q, v: V3): V3 { const [x, y, z] = times(times(q, [v[0], v[1], v[2], 0]), [-q[0], -q[1], -q[2], q[3]]); return [x, y, z]; }
const mixQ = (a: Q, b: Q, t: number): Q => { const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1, q = a.map((v, i) => v * (1 - t) + b[i] * s * t) as Q, l = Math.hypot(...q); return q.map((v) => v / l) as Q; };
/** The parent's rotation, plus the shortest turn that makes `rest` point along `aim`. */
function swing(parent: Q, rest: V3, aim: V3): Q {
  const from = rotate(parent, rest), d = from[0] * aim[0] + from[1] * aim[1] + from[2] * aim[2];
  if (d < -0.9999) return times(about([1, 0, 0], Math.PI), parent);
  const q: Q = [from[1] * aim[2] - from[2] * aim[1], from[2] * aim[0] - from[0] * aim[2], from[0] * aim[1] - from[1] * aim[0], 1 + d], l = Math.hypot(...q);
  return times(q.map((v) => v / l) as Q, parent);
}
/** Row by row. */
const matrix = ([x, y, z, w]: Q) => [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
