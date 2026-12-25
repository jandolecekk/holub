/**
 * Fronts whose lower half the photo smears although they stand outside the narrow street proper. Windows and storeys are read by hand from the
 * straight-on photo, to about 10 cm; everything below the sharp part is made up by the kit of the narrow street, see SOURCES-street.md.
 */
import type { Out, Site, Vec3 } from './types.ts';
import { buildFront, type Front, type Row } from './kit.ts';
import { Mason, on, plane, type P2 } from './masonry.ts';
import { at, type Face } from './plan.ts';

interface Known { middle: P2; wide: number; /** Metres from the left end; world heights. */ axes: number[]; rows: Row[]; ground: number; colour: Vec3; seed: number }
const FRONTS: Known[] = [
  // South side at the bridge end, opposite St Salvator.
  { middle: [58.6, 56.1], wide: 29.7, axes: [1.45, 4.9, 7.25, 9.65, 12, 14.6, 17.1, 19.6, 22.05, 24.65, 27.15], rows: [{ low: 13.5, high: 14.95, half: 0.55 }, { low: 17.3, high: 19.7, half: 0.6 }, { low: 22.75, high: 25.15, half: 0.6 }], ground: 12.4, colour: [0.36, 0.33, 0.29], seed: 7310 },
];
export const knownFront = (f: Face): Known | null => { if (f.kind !== 'wall') return null; const [x, , z] = at(f, (f.u0 + f.u1) / 2, 0); return FRONTS.find((k) => Math.hypot(k.middle[0] - x, k.middle[1] - z) < 1.5 && Math.abs(k.wide - f.u1 + f.u0) < 1) ?? null; };

export function buildKnownFront(site: Site, out: Out, f: Face, known: Known): { windows: number; shops: number } {
  const a = at(f, f.u0, 0), b = at(f, f.u1, 0), p = plane([a[0], a[2]], [b[0], b[2]]), wide = f.u1 - f.u0, m = new Mason(out, { at: [0, 0], angle: 0 }, () => ({ tint: [128, 120, 108] }));
  const foot = (u: number) => { const q = on(p, Math.max(0, Math.min(wide, u)), 0, 0.9); return site.heights.ground(q[0], q[2]); };
  const front: Front = { plane: p, wide, foot, eave: f.v1, axes: known.axes, rows: known.rows, ground: known.ground, colour: known.colour, seed: known.seed, entrance: true, pipe: true }, made = buildFront(m, front);
  m.finish();
  // The smeared wall goes with all that hangs in front of it. Further out only what is not the house across.
  for (let u = -0.2; u <= wide + 0.2; u += 0.3) for (let o = -1.05; o <= 3.3; o += 0.3) { const q = on(p, u, 0, o), g = site.heights.ground(q[0], q[2]); if (o < 1.95) out.cut(q[0], q[2], f.v0 - 0.6, f.v1 + 0.9); else out.cut(q[0], q[2], g + 0.1, f.v1 - 1); }
  return made;
}
