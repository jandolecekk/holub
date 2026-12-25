import * as THREE from 'three';
import { noise } from './textures.ts';
import type { Plumage } from './variants.ts';

/** Which feathers a pigeon has, what they look like and where they lie on a folded wing. Posing lives in wings.ts. */
export type Row = 'marginal' | 'lesser' | 'median' | 'greater' | 'secondary' | 'primary' | 'scapular' | 'lining' | 'armpit' | 'contour' | 'tail';
/** `rest` is only set for contour feathers, which never move: quill, direction and outward side. */
export interface Feather { row: Row; side: number; t: number; length: number; width: number; jitter: number; rest?: [THREE.Vector3, THREE.Vector3, THREE.Vector3] }

/** How a feather is shaded. plumage.ts has the numbers for each kind; the place in this list travels in `band`. */
export const KINDS = ['covert', 'check', 'flight', 'tail', 'body', 'under'] as const;
export type Kind = typeof KINDS[number];

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Rows from the bottom layer up, in metres of a real pigeon: count, length, width, colour, dark bar, darker tip. */
const rows = (p: Plumage): { row: Exclude<Row, 'tail' | 'contour'>; kind: Kind; count: number; length: [number, number]; width: [number, number]; color: [number, number]; band: [number, number]; tip: [number, number] }[] => [
  { row: 'armpit', kind: 'under', count: 15, length: [0.066, 0.05], width: [0.022, 0.018], color: [p.lining, p.lining], band: [2, 2], tip: [0, 0] },
  { row: 'lining', kind: 'under', count: 17, length: [0.04, 0.026], width: [0.02, 0.014], color: [p.lining, p.lining], band: [2, 2], tip: [0, 0] },
  { row: 'primary', kind: 'flight', count: 10, length: [0.108, 0.168], width: [0.027, 0.021], color: [p.wingShade, p.quill], band: [2, 2], tip: [0.4, 0.55] },
  { row: 'secondary', kind: 'flight', count: 12, length: [0.088, 0.1], width: [0.029, 0.027], color: [p.wing, p.wingShade], band: p.bars[1], tip: [0, 0.15] },
  { row: 'greater', kind: 'covert', count: 14, length: [0.057, 0.044], width: [0.029, 0.023], color: [p.wing, p.wingShade], band: p.bars[0], tip: [0, 0] },
  { row: 'median', kind: 'covert', count: 15, length: [0.039, 0.031], width: [0.022, 0.018], color: [p.wing, p.wing], band: [2, 2], tip: [0, 0] },
  { row: 'lesser', kind: 'covert', count: 17, length: [0.036, 0.024], width: [0.018, 0.014], color: [p.wing, p.wingShade], band: [2, 2], tip: [0, 0] },
  { row: 'marginal', kind: 'covert', count: 17, length: [0.03, 0.018], width: [0.022, 0.016], color: [p.wingShade, p.wingShade], band: [2, 2], tip: [0, 0] },
  { row: 'scapular', kind: 'covert', count: 14, length: [0.066, 0.046], width: [0.023, 0.02], color: [p.wingShade, p.wing], band: [2, 2], tip: [0, 0] },
];

/** Where each row lies on a folded wing: distance along the body, angle from the back, height above the skin. */
export const FOLDED: Record<Exclude<Row, 'tail'>, { z: [number, number]; angle: [number, number]; end: [number, number]; lift: number }> = {
  // The pale lining of the open wing vanishes under the folded one.
  armpit: { z: [-0.02, -0.02], angle: [0.6, 1.6], end: [0.6, 1.5], lift: -0.016 },
  lining: { z: [-0.03, -0.03], angle: [0.6, 1.6], end: [0.6, 1.5], lift: -0.016 },
  primary: { z: [0.012, 0.02], angle: [1.25, 0.75], end: [0.95, 0.35], lift: 0.0006 },
  secondary: { z: [0.004, 0.002], angle: [0.1, 1.65], end: [0.1, 1.3], lift: 0.0022 },
  greater: { z: [-0.018, -0.024], angle: [0.2, 1.78], end: [0.2, 1.66], lift: 0.0034 },
  median: { z: [-0.036, -0.041], angle: [0.4, 1.82], end: [0.36, 1.76], lift: 0.0043 },
  lesser: { z: [-0.052, -0.054], angle: [0.46, 1.86], end: [0.42, 1.82], lift: 0.005 },
  marginal: { z: [-0.06, -0.064], angle: [0.72, 1.84], end: [0.62, 1.86], lift: 0.0054 },
  // Contour feathers stay where they grew, a folded wing simply covers them.
  contour: { z: [0, 0], angle: [0, 0], end: [0, 0], lift: 0 },
  scapular: { z: [-0.052, -0.03], angle: [0.02, 0.72], end: [0.04, 0.6], lift: 0.0062 },
};

/** Body from the tail to the shoulders: z, half width, height above and below the centre, centre height. A flat back over a deep breast. */
export const BODY = [
  [0.094, 0.0008, 0.0008, 0.0008, 0.0095], [0.09, 0.0075, 0.004, 0.0055, 0.0095], [0.078, 0.0165, 0.0085, 0.0135, 0.0095], [0.06, 0.0255, 0.0145, 0.0235, 0.0085], [0.04, 0.0345, 0.0215, 0.0335, 0.0075],
  [0.015, 0.0425, 0.0285, 0.043, 0.006], [-0.01, 0.0462, 0.0325, 0.048, 0.005], [-0.032, 0.046, 0.0342, 0.0485, 0.004], [-0.05, 0.0418, 0.036, 0.0412, 0.0025],
];

/** What contour feathers lie on: the body, the neck as it is held in flight, and behind the body the roots of the tail. */
const HULL = [[-0.0711, 0.0343, 0.0301, 0.034, 0.0066], [-0.0618, 0.038, 0.0331, 0.037, 0.0045], ...BODY.slice(3).reverse(), [0.078, 0.0185, 0.0088, 0.0125, 0.0095], [0.1, 0.0175, 0.0045, 0.006, 0.0105], [0.13, 0.019, 0.0025, 0.003, 0.0105]];

/** Skin of the folded wing, same columns as BODY. Fuller than the body at the back. */
const SHELL = [
  [-0.09, 0.02, 0.018, 0.018, 0.004], [-0.072, 0.0335, 0.027, 0.027, 0.003], [-0.05, 0.0455, 0.0375, 0.0375, 0.002], [-0.02, 0.0495, 0.041, 0.042, 0.0015], [0.015, 0.0475, 0.038, 0.039, 0.0015],
  [0.05, 0.04, 0.032, 0.032, 0.003], [0.085, 0.028, 0.022, 0.022, 0.007], [0.12, 0.017, 0.014, 0.014, 0.01], [0.16, 0.01, 0.009, 0.009, 0.011], [0.2, 0.007, 0.006, 0.006, 0.011],
];

function surface(rings: number[][], out: THREE.Vector3, side: number, angle: number, z: number, lift: number) {
  let i = 0;
  while (i < rings.length - 2 && rings[i + 1][0] < z) i++;
  const a = rings[i], b = rings[i + 1], t = clamp01((z - a[0]) / (b[0] - a[0])), up = Math.cos(angle), k = up > 0 ? 2 : 3;
  return out.set(side * Math.sin(angle) * (mix(a[1], b[1], t) + lift), mix(a[4], b[4], t) + up * (mix(a[k], b[k], t) + lift), z);
}

/** A point on the folded wing. */
export const skin = (out: THREE.Vector3, side: number, angle: number, z: number, lift: number) => surface(SHELL, out, side, angle, z, lift);
/** A point on the bare body as it is in flight. */
export const hull = (out: THREE.Vector3, side: number, angle: number, z: number, lift: number) => surface(HULL, out, side, angle, z, lift);

const WHITE = new THREE.Color(0xe9e6e0);
/** Is this spot of a pied bird white? Goes smoothly from 0 to 1. */
const pied = (share: number, x: number, y: number) => share > 0 ? THREE.MathUtils.smoothstep(noise(x, y), mix(1, 0, share) - 0.07, mix(1, 0, share) + 0.07) : 0;

/** Colour of the body at a place along it (towards the tail is positive), used by the skin and by the feathers on it, so both agree. */
export function bodyColors(p: Plumage) {
  const { smoothstep } = THREE.MathUtils, back = new THREE.Color(p.back), belly = new THREE.Color(p.belly), rump = new THREE.Color(p.rump), breast = new THREE.Color(p.breast), neck = new THREE.Color(p.neck), head = new THREE.Color(p.head), tail = new THREE.Color(p.tail);
  return (color: THREE.Color, place: number, side: number, angle: number) => {
    const up = Math.cos(angle), x = side * Math.sin(angle), top = smoothstep(up, 0, 0.6);
    // Patches of feathers wander across every border, or the colours would sit on the body like rings.
    const z = place + (noise(x * 4 + 20, place * 90 + up * 4 + 50) - 0.5) * 0.02, inNeck = Math.max(0, (-0.05 - z) / 0.07);
    color.copy(belly).lerp(back, smoothstep(up, -0.35, 0.45));
    // The white patch lies low on the back; the coverts of the tail are grey again.
    color.lerp(rump, smoothstep(z, 0.012, 0.03) * (1 - smoothstep(z, 0.066, 0.086)) * smoothstep(up, 0.2, 0.8)).lerp(tail, smoothstep(z, 0.068, 0.095) * 0.7);
    color.lerp(breast, smoothstep(-z, mix(0.012, 0.038, top), mix(0.062, 0.076, top))).lerp(neck, smoothstep(inNeck, 0.08, 0.5)).lerp(head, smoothstep(inNeck, 0.76, 1));
    return color.lerp(WHITE, pied(p.mottle, x * 1.6 + 8, place * 30 + up + 12));
  };
}

/** Rows that lie on the body and do not swing with the wing. wings.ts asks `poseOnBody` for them. */
export const ON_BODY: ReadonlySet<Row> = new Set<Row>(['scapular', 'contour']);

const from = new THREE.Vector3(), to = new THREE.Vector3(), out = new THREE.Vector3();
/** Quill, direction and outward side of a body feather, with the wings open (0) or folded (1). */
export function poseOnBody(f: Feather, fold: number, base: THREE.Vector3, dir: THREE.Vector3, up: THREE.Vector3) {
  if (f.rest) {
    base.copy(f.rest[0]); dir.copy(f.rest[1]); up.copy(f.rest[2]);
    // On a standing pigeon the nape rises to close the gap to the wings, and the rump sinks below them.
    if (fold > 0) {
      if (base.z < -0.05) { base.y += fold * 0.002; dir.y += fold * 0.06; dir.normalize(); } else if (base.z > 0.035) base.y -= fold * 0.004;
    }
    return;
  }
  const open = mix(0.05, 1.2, f.t), z = -0.052 + (f.jitter + 0.5) * 0.016, at = FOLDED.scapular;
  const angle = mix(open, mix(at.angle[0], at.angle[1], f.t), fold), end = mix(open * 1.05, mix(at.end[0], at.end[1], f.t) + f.jitter * 0.09, fold);
  const start = mix(z, mix(at.z[0], at.z[1], f.t) + f.jitter * 0.009, fold);
  // Open wings show the bare back, folded ones lie thick on it.
  hull(from, f.side, angle, start, 0.0004); hull(to, f.side, end, start + f.length, 0.0042);
  if (fold > 0) { from.lerp(skin(out, f.side, angle, start, -0.0035), fold); to.lerp(skin(out, f.side, end, start + f.length, at.lift + 0.002), fold); }
  base.copy(from); dir.copy(to).sub(from).normalize(); up.set(f.side * Math.sin((angle + end) / 2), Math.cos((angle + end) / 2), 0);
}

/** Contour feathers of one side, from the nape to the roots of the tail and along the flank: z, count, first and last angle from the back, length, width. */
const CONTOUR = [
  [-0.066, 8, 0.08, 1.45, 0.032, 0.019], [-0.03, 5, 1.3, 2.3, 0.036, 0.021], [-0.018, 8, 0.08, 1.55, 0.034, 0.018], [-0.002, 8, 0.1, 1.6, 0.034, 0.018], [0, 5, 1.75, 2.35, 0.034, 0.02],
  [0.014, 8, 0.08, 1.6, 0.033, 0.017], [0.03, 8, 0.1, 1.6, 0.031, 0.0155], [0.045, 7, 0.08, 1.55, 0.03, 0.0145], [0.058, 6, 0.12, 1.5, 0.034, 0.0135], [0.07, 5, 0.1, 1.35, 0.04, 0.0135], [0.08, 4, 0.15, 1.15, 0.046, 0.0135],
];

/** Every feather with its colour and its `band`: bar start, bar end, dark tip, and kind (plus 8 on the left side) with a random fraction. */
export function growFeathers(plumage: Plumage): { feathers: Feather[]; colors: THREE.Color[]; bands: Float32Array } {
  const feathers: Feather[] = [], colors: THREE.Color[] = [], bands: number[] = [], paint = bodyColors(plumage);
  let n = 0;
  const luck = () => Math.sin(++n * 12.9898) * 0.5;
  // Neighbours differ only a little, so that rows of them read as one surface.
  const add = (feather: Feather, kind: Kind, color: THREE.Color, band: [number, number], tip: number) => {
    feathers.push(feather);
    colors.push(color.multiplyScalar(1 + feather.jitter * 0.045));
    bands.push(...band, tip, KINDS.indexOf(kind) + (feather.side < 0 || (kind === 'tail' && feather.t < 0) ? 8 : 0) + 0.1 + (feather.jitter + 0.5) * 0.8);
  };
  for (let i = 0; i < 12; i++) {
    const t = i / 5.5 - 1, white = pied(plumage.mottle, i * 0.7, 3) > 0.5;
    add({ row: 'tail', side: 0, t, length: 0.108 - Math.abs(t) * 0.01, width: 0.026, jitter: luck() }, 'tail', white ? WHITE.clone() : new THREE.Color(plumage.tail), white ? [2, 2] : plumage.tailBar, 0.1);
  }
  rows(plumage).forEach(({ row, kind, count, length, width, color, band, tip }, layer) => { for (const side of [-1, 1]) for (let i = 0; i < count; i++) {
    const t = i / (count - 1), jitter = luck(), feather = { row, side, t, length: mix(length[0], length[1], row === 'primary' ? Math.min(1, t * 1.25) ** 0.8 : t), width: mix(width[0], width[1], t), jitter };
    if (pied(plumage.mottle, t * 4 + side * 20 + 40, layer * 0.7 + 7) > 0.5) { add(feather, kind, WHITE.clone(), [2, 2], 0); continue; }
    const check = kind === 'covert' && row !== 'marginal' && row !== 'scapular' && jitter + 0.5 < plumage.checker, none = band[0] >= 2 || (row === 'greater' && t > 0.72);
    // One band across all neighbours: it wavers slowly along the wing and runs out towards the hand. The second one ends on the first two primaries.
    const waver = Math.sin(t * 11 + side) * 0.012 + jitter * 0.018 + (row === 'greater' ? (t / 0.72) ** 4 * 0.2 : 0);
    add(feather, check ? 'check' : kind, new THREE.Color(color[0]).lerp(new THREE.Color(color[1]), t), check ? [0.64 + jitter * 0.06, 1.2] : row === 'primary' && t < 0.2 ? [0.8 + t * 0.7, 1.2] : none ? [2, 2] : [band[0] + waver, band[1] + waver], mix(tip[0], tip[1], t));
  } });
  CONTOUR.forEach(([z, count, first, last, length, width], row) => { for (const side of [-1, 1]) for (let i = 0; i < count; i++) {
    const jitter = luck(), t = clamp01((i + (row % 2 ? 0.3 : 0) + jitter * 0.4) / (count - 0.7)), angle = mix(first, last, t), end = angle * 0.98, start = z + jitter * 0.006, long = length * (1 + Math.sin(n * 7.3) * 0.08);
    // The quills are sunk, so the first row rises out of the neck without an edge.
    const base = hull(new THREE.Vector3(), side, angle, start, row ? 0.0002 : -0.0016), dir = hull(new THREE.Vector3(), side, end, start + long, 0.0034).sub(base).normalize();
    add({ row: 'contour', side, t, length: long, width, jitter, rest: [base, dir, new THREE.Vector3(side * Math.sin(angle), Math.cos(angle), 0)] }, 'body', paint(new THREE.Color(), start + long * (row ? 0.75 : 0.3), side, angle), [2, 2], 0);
  } });
  // Drawn from the top layer down: seen from above, the depth test then skips most of what lies underneath.
  const order = feathers.map((_, i) => feathers.length - 1 - i);
  return { feathers: order.map((i) => feathers[i]), colors: order.map((i) => colors[i]), bands: new Float32Array(order.flatMap((i) => bands.slice(i * 4, i * 4 + 4))) };
}
