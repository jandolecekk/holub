/**
 * The Marian column on the Old Town Square, as a plain column with a plain draped figure. The one that stands there was carved
 * in 2020, so its sculpture is not copied. Outline measured on the photographed mesh.
 */
import type { Kind } from '../../src/city/near/format.ts';
import { groundAt } from './shadows.ts';
import { figure } from './statues.ts';
import { agedPatch } from './masonry.ts';
import type { Build, Out, Patch, Vec3 } from './types.ts';

/** Middle and turn of the base, read from the photographed mesh. The tip, 13.9 m above the paving, is an estimate from the same mesh. */
export const COLUMN = { x: 541.1, z: -96.4, angle: (73 * Math.PI) / 180, tip: 13.9 };

/** Metres of stone across the picture of a skin. */
const WRAP = 9;
/** A picture around an upright middle, between two heights. The colour of the stone is in it then, `color` only shades. */
export interface Skin { patch: Patch; x: number; z: number; low: number; high: number }

/** Builds masonry from simple sweeps. `base` is the ground it stands on: close to it stone is darker and sees less sky. */
export class Mason {
  private readonly position: number[] = []; private readonly normal: number[] = []; private readonly open: number[] = []; private readonly tint: number[] = []; private readonly uv: number[] = [];
  private readonly kind: Kind; private readonly color: Vec3; private readonly skin?: Skin;
  constructor(kind: Kind, color: Vec3, skin?: Skin) { this.kind = kind; this.color = color; this.skin = skin; }

  triangle(a: Vec3, b: Vec3, c: Vec3, na: Vec3, nb: Vec3, nc: Vec3, base: number) {
    if (this.skin) {
      // Turned pieces have the picture wrapped around their middle, flat faces have it straight on. One triangle must not run across the seam.
      const { x, z, low, high } = this.skin, round = na !== nb || nb !== nc, m = Math.atan2((a[2] + b[2] + c[2]) / 3 - z, (a[0] + b[0] + c[0]) / 3 - x), l = Math.hypot(na[0], na[2]), t = l > 0.05 ? [-na[2] / l, na[0] / l] : [1, 0];
      for (const p of [a, b, c]) { let w = Math.atan2(p[2] - z, p[0] - x); if (w - m > Math.PI) w -= Math.PI * 2; if (m - w > Math.PI) w += Math.PI * 2; const u = round ? w / (Math.PI * 2) : ((p[0] - x) * t[0] + (p[2] - z) * t[1]) / WRAP; this.uv.push(Math.min(1, Math.max(0, u + 0.5)), Math.min(1, Math.max(0, (high - p[1]) / (high - low)))); }
    }
    for (const [p, m] of [[a, na], [b, nb], [c, nc]] as const) {
      const low = Math.exp(-Math.max(0, p[1] - base) / 0.3), dirt = (1 - 0.3 * low - 0.1 * Math.max(0, -m[1])) * (0.93 + 0.09 * Math.sin(p[0] * 2.3 + p[1] * 1.1) * Math.sin(p[2] * 2.9 - p[1] * 0.7));
      this.position.push(...p); this.normal.push(...m); this.open.push(Math.round(255 * (1 - 0.45 * low) * (m[1] < -0.3 ? 0.55 : 1))); this.tint.push(...this.color.map((v) => Math.min(255, Math.round(v * dirt))));
    }
  }
  /** Four corners, against the clock seen from outside. */
  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, base: number) {
    const u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], v = [d[0] - b[0], d[1] - b[1], d[2] - b[2]], n: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n);
    if (l < 1e-7) return;
    n[0] /= l; n[1] /= l; n[2] /= l; this.triangle(a, b, c, n, n, n, base); this.triangle(a, c, d, n, n, n, base);
  }
  /** A moulded block: `profile` lists [reach beyond the half size, height] from bottom to top; the corners are mitred. */
  block(x: number, z: number, angle: number, halfU: number, halfV: number, base: number, profile: [number, number][]) {
    const c = Math.cos(angle), s = Math.sin(angle), at = (u: number, v: number, y: number): Vec3 => [x + u * c - v * s, base + y, z + u * s + v * c];
    const ring = ([o, y]: [number, number]) => [at(-halfU - o, -halfV - o, y), at(-halfU - o, halfV + o, y), at(halfU + o, halfV + o, y), at(halfU + o, -halfV - o, y)];
    for (let i = 1; i < profile.length; i++) { const a = ring(profile[i - 1]), b = ring(profile[i]); for (let k = 0; k < 4; k++) { const m = (k + 1) % 4; this.quad(a[k], a[m], b[m], b[k], base); } }
    const t = ring(profile[profile.length - 1]); this.quad(t[0], t[1], t[2], t[3], base);
  }
  /** A turned piece: [radius, height] from bottom to top. */
  turned(x: number, z: number, base: number, profile: [number, number][], sides: number) {
    for (let i = 1; i < profile.length; i++) {
      const [r0, y0] = profile[i - 1], [r1, y1] = profile[i], l = Math.hypot(r1 - r0, y1 - y0) || 1, side = (y1 - y0) / l, up = (r0 - r1) / l;
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2, b = ((k + 1) / sides) * Math.PI * 2, p = (r: number, t: number, y: number): Vec3 => [x + Math.cos(t) * r, base + y, z + Math.sin(t) * r], n = (t: number): Vec3 => [Math.cos(t) * side, up, Math.sin(t) * side];
        if (r1 > 1e-4) this.triangle(p(r0, a, y0), p(r1, a, y1), p(r1, b, y1), n(a), n(a), n(b), base);
        if (r0 > 1e-4) this.triangle(p(r0, a, y0), p(r1, b, y1), p(r0, b, y0), n(a), n(b), n(b), base);
      }
    }
  }
  give(out: Out) {
    const n = this.position.length / 3;
    if (n) out.add({ kind: this.kind, position: Float32Array.from(this.position), normal: Float32Array.from(this.normal), open: Uint8Array.from(this.open), tint: Uint8Array.from(this.tint), uv: this.skin ? Float32Array.from(this.uv) : undefined, index: Uint32Array.from({ length: n }, (_, i) => i) }, this.skin?.patch);
  }
}

/** Cool grey sandstone, chosen by eye under the orange evening sun of the game; the figure a little lighter, so that it stands out. */
const STONE: Vec3 = [92, 98, 104], FIGURE: Vec3 = [138, 145, 151];

export const build: Build = async (site, out) => {
  const { x, z, angle, tip } = COLUMN;
  if (!site.wanted(x, z)) return;
  const g = (await groundAt(site, x, z)).height(x, z), { patch } = agedPatch(0, WRAP, 0, 13, 0.07, STONE, { ledges: [1.8, 3.7, 6, 11.3], blocks: 0.13, dirt: 0.3, rain: 0.55, course: 0.62, seed: 20 }), m = new Mason('sandstone', [255, 255, 255], { patch, x, z, low: g, high: g + 13 });
  m.block(x, z, angle, 2.6, 2.6, g, [[0.75, -0.3], [0.75, 0.17], [0.45, 0.17], [0.45, 0.34], [0.15, 0.34], [0.15, 0.52], [0, 0.52]]);
  m.block(x, z, angle, 2.3, 2.3, g, [[0.1, 0.5], [0.1, 0.72], [0, 0.8], [0, 1.72], [0.1, 1.78], [0.1, 1.95], [0, 2]]);
  m.block(x, z, angle, 0.72, 0.72, g, [[0.95, 1.98], [0.95, 2.2], [0.62, 2.45], [0.4, 2.85], [0.26, 3.4], [0.26, 3.65], [0.06, 3.8], [0.06, 5.55], [0.16, 5.68], [0.3, 5.84], [0.3, 6.0], [0.1, 6.08], [0, 6.1]]);
  m.turned(x, z, g, [[0.56, 6.08], [0.56, 6.24], [0.48, 6.34], [0.42, 6.5], [0.42, 7.6], [0.4, 9.4], [0.36, 11.2], [0.42, 11.26], [0.36, 11.36], [0.4, 11.6], [0.56, 11.85]], 28);
  m.block(x, z, angle, 0.5, 0.5, g, [[0.06, 11.85], [0.12, 11.95], [0.12, 12.05], [0, 12.1]]);
  m.give(out);
  figure(out, { kind: 'veiled', seed: 0.4, at: [x, g + 12.08, z], height: tip - 12.08, facing: [Math.cos(angle), Math.sin(angle)], tint: FIGURE, stone: 'sandstone' });

  for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
    const far = Math.max(Math.abs(i * Math.cos(angle) + j * Math.sin(angle)), Math.abs(j * Math.cos(angle) - i * Math.sin(angle)));
    if (far < 3.4) out.stand(x + i, z + j, g + (!i && !j ? tip : far < 0.9 ? 6.1 : far < 2.4 ? 2 : 0.34));
  }
  for (let i = -5.5; i <= 5.5; i += 0.5) for (let j = -5.5; j <= 5.5; j += 0.5) if (Math.hypot(i, j) < 5.6) out.cut(x + i, z + j, g - 3, g + 18);
};
