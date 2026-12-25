import * as THREE from 'three';
import type { Plumage } from './variants.ts';

/** Which feathers a pigeon has, what they look like and where they lie on a folded wing. Posing lives in wings.ts. */
export type Row = 'marginal' | 'lesser' | 'median' | 'greater' | 'secondary' | 'primary' | 'scapular' | 'lining' | 'armpit' | 'tail';
export interface Feather { row: Row; side: number; t: number; length: number; width: number; jitter: number }

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Rows from the bottom layer up, in metres of a real pigeon: count, length, width, colour, dark bar, darker tip. */
const rows = (p: Plumage): { row: Exclude<Row, 'tail'>; count: number; length: [number, number]; width: [number, number]; color: [number, number]; band: [number, number]; tip: [number, number] }[] => [
  { row: 'armpit', count: 15, length: [0.066, 0.05], width: [0.022, 0.018], color: [p.lining, p.lining], band: [2, 2], tip: [0, 0] },
  { row: 'lining', count: 17, length: [0.04, 0.026], width: [0.02, 0.014], color: [p.lining, p.lining], band: [2, 2], tip: [0, 0] },
  { row: 'primary', count: 10, length: [0.108, 0.168], width: [0.027, 0.021], color: [p.wingShade, p.quill], band: [2, 2], tip: [0.55, 0.72] },
  { row: 'secondary', count: 12, length: [0.088, 0.1], width: [0.029, 0.027], color: [p.wing, p.wingShade], band: p.bars[1], tip: [0, 0.2] },
  { row: 'greater', count: 14, length: [0.056, 0.044], width: [0.024, 0.02], color: [p.wing, p.wingShade], band: p.bars[0], tip: [0, 0.1] },
  { row: 'median', count: 15, length: [0.042, 0.032], width: [0.021, 0.017], color: [p.wing, p.wing], band: [2, 2], tip: [0, 0] },
  { row: 'lesser', count: 17, length: [0.036, 0.024], width: [0.018, 0.014], color: [p.wing, p.wingShade], band: [2, 2], tip: [0, 0] },
  { row: 'marginal', count: 17, length: [0.03, 0.018], width: [0.016, 0.012], color: [p.wingShade, p.wingShade], band: [2, 2], tip: [0, 0] },
  { row: 'scapular', count: 14, length: [0.066, 0.046], width: [0.023, 0.02], color: [p.wingShade, p.wing], band: [2, 2], tip: [0, 0] },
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
  scapular: { z: [-0.052, -0.03], angle: [0.02, 0.72], end: [0.04, 0.6], lift: 0.0062 },
};

/** Skin of the folded wing: z, half width, half height, centre height. Fuller than the body at the back. */
const SHELL = [
  [-0.09, 0.02, 0.018, 0.004], [-0.072, 0.0335, 0.027, 0.003], [-0.05, 0.0455, 0.0375, 0.002], [-0.02, 0.0495, 0.042, 0.001], [0.015, 0.0475, 0.039, 0.001],
  [0.05, 0.04, 0.032, 0.003], [0.085, 0.028, 0.022, 0.007], [0.12, 0.017, 0.014, 0.01], [0.16, 0.01, 0.009, 0.011], [0.2, 0.007, 0.006, 0.011],
];

export function skin(out: THREE.Vector3, side: number, angle: number, z: number, lift: number) {
  let i = 0;
  while (i < SHELL.length - 2 && SHELL[i + 1][0] < z) i++;
  const a = SHELL[i], b = SHELL[i + 1], t = clamp01((z - a[0]) / (b[0] - a[0]));
  return out.set(side * Math.sin(angle) * (mix(a[1], b[1], t) + lift), mix(a[3], b[3], t) + Math.cos(angle) * (mix(a[2], b[2], t) + lift), z);
}

/** Rows that lie on the body and do not swing with the wing. wings.ts asks `poseOnBody` for them. */
export const ON_BODY: ReadonlySet<Row> = new Set<Row>(['scapular']);

const from = new THREE.Vector3(), to = new THREE.Vector3(), out = new THREE.Vector3();
/** Quill, direction and outward side of a body feather, with the wings open (0) or folded (1). */
export function poseOnBody(f: Feather, fold: number, base: THREE.Vector3, dir: THREE.Vector3, up: THREE.Vector3) {
  const open = mix(0.08, 1.15, f.t), z = -0.05 + (f.jitter + 0.5) * 0.014, at = FOLDED.scapular;
  const angle = mix(open, mix(at.angle[0], at.angle[1], f.t), fold), end = mix(open * 1.05, mix(at.end[0], at.end[1], f.t) + f.jitter * 0.09, fold);
  const start = mix(z, mix(at.z[0], at.z[1], f.t) + f.jitter * 0.009, fold);
  skin(from, f.side, angle, start, mix(0, -0.0035, fold));
  skin(to, f.side, end, start + f.length, mix(0.0015, at.lift + 0.002, fold)).sub(from).normalize();
  base.copy(from); dir.copy(to); up.copy(out.set(f.side * Math.sin((angle + end) / 2), Math.cos((angle + end) / 2), 0));
}

/** Every feather with its colour and its `band`: bar start, bar end, dark tip, random. */
export function growFeathers(plumage: Plumage): { feathers: Feather[]; colors: THREE.Color[]; bands: Float32Array } {
  const feathers: Feather[] = [], colors: THREE.Color[] = [], bands: number[] = [];
  let n = 0;
  const add = (feather: Omit<Feather, 'jitter'>, color: THREE.Color, band: [number, number], tip: number) => {
    const jitter = Math.sin(++n * 12.9898) * 0.5;
    feathers.push({ ...feather, jitter });
    colors.push(color.multiplyScalar(1 + jitter * 0.1)); bands.push(...band, tip, jitter + 0.5);
  };
  for (let i = 0; i < 12; i++) {
    const t = i / 5.5 - 1;
    add({ row: 'tail', side: 0, t, length: 0.108 - Math.abs(t) * 0.01, width: 0.026 }, new THREE.Color(plumage.tail), plumage.tailBar, 0.12);
  }
  for (const { row, count, length, width, color, band, tip } of rows(plumage)) for (const side of [-1, 1]) for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    add({ row, side, t, length: mix(length[0], length[1], row === 'primary' ? Math.min(1, t * 1.25) ** 0.8 : t), width: mix(width[0], width[1], t) },
      new THREE.Color(color[0]).lerp(new THREE.Color(color[1]), t), row === 'greater' && t > 0.72 ? [2, 2] : band, mix(tip[0], tip[1], t));
  }
  return { feathers, colors, bands: new Float32Array(bands) };
}
