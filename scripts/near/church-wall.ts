/**
 * Two long walls of the Clementinum at the bridge end of the narrow street: the side of St Salvator and the wing next to it. The photo shows
 * their arched windows in even bays, but dark and smeared up close. Places and sizes of the windows, the ledges and the heights are read
 * by hand from the straight-on photo, to about 20 cm; frames, pilasters and glazing bars are simple shapes in the manner of such walls.
 */
import type { Out, Site, Vec3 } from './types.ts';
import { bow, plaster, type Front } from './kit.ts';
import { Mason, inset, on, plane, toBytes, type Hole, type Look, type P2, type RGB } from './masonry.ts';
import { at, type Face } from './plan.ts';

/** Metres along the wall and above its foot in the city model. `rows`: sill, top and half width of the windows of a storey, from below. */
interface Part { from: number; to: number; top: number; bays: number[]; rows: [low: number, high: number, half: number][] }
interface Wall { middle: P2; wide: number; base: number; ledge: number; parts: Part[] }
const WALLS: Wall[] = [
  { middle: [75, 51], wide: 31.1, base: 3.75, ledge: 11.4, parts: [{ from: 0, to: 31.1, top: 17.4, bays: [4.55, 10.8, 17, 23.1, 29.3], rows: [[6.1, 9.8, 1.25], [11.95, 16.2, 1.45]] }] },
  { middle: [103.1, 52], wide: 25.3, base: 3.75, ledge: 11.7, parts: [{ from: 0, to: 13.75, top: 19.2, bays: [4.3, 10.25], rows: [[6.2, 9.7, 1.25], [12.15, 17.1, 1.22]] }, { from: 13.75, to: 25.3, top: 16, bays: [15.6, 19.85, 24.05], rows: [[6.2, 10, 1.2], [12.15, 15.1, 0.95]] }] },
];
export const churchWall = (f: Face): Wall | null => { if (f.kind !== 'wall') return null; const [x, , z] = at(f, (f.u0 + f.u1) / 2, 0); return WALLS.find((w) => Math.hypot(w.middle[0] - x, w.middle[1] - z) < 2 && Math.abs(w.wide - f.u1 + f.u0) < 1 && f.n[2] > 0.8) ?? null; };

const bytes = (c: Vec3, by = 1): RGB => [toBytes(c[0] * by), toBytes(c[1] * by), toBytes(c[2] * by)];

export function buildChurchWall(site: Site, out: Out, f: Face, wall: Wall) {
  // Old lime plaster and sandstone. The photo is too dark and torn here to read a colour that can be trusted.
  const colour: Vec3 = [0.225, 0.198, 0.158], stone: Vec3 = [0.185, 0.16, 0.125], a = at(f, f.u0, 0), b = at(f, f.u1, 0), whole = plane([a[0], a[2]], [b[0], b[2]]), v0 = f.v0, m = new Mason(out, { at: [0, 0], angle: 0 }, () => ({ tint: [128, 120, 108] })), scale = (f.u1 - f.u0) / wall.wide;
  const dressed: Look = { kind: 'plaster', tint: bytes(stone, 1.12) }, dark: Look = { kind: 'plaster', tint: bytes(stone, 0.8) }, block_: Look = { kind: 'sandstone', tint: bytes(stone, 0.82), open: 185 }, iron: Look = { kind: 'metal', tint: [40, 41, 43], open: 190 };
  let windows = 0;
  wall.parts.forEach((part, k) => {
    const x0 = part.from * scale, x1 = part.to * scale, wide = x1 - x0, p = { ...whole, o: on(whole, x0, 0) }, foot = (u: number) => { const q = on(p, u, 0, 0.8); return site.heights.ground(q[0], q[2]); }, low = Math.min(foot(0), foot(wide)) - 0.4, top = v0 + part.top, base = v0 + wall.base, ledge = v0 + wall.ledge;
    const bays = part.bays.map((c) => c * scale - x0), holes: Hole[] = part.rows.flatMap(([y0, y1, half]) => bays.map((c) => bow(c, half, v0 + y0, v0 + y1 - half, half, 12)));
    const line: P2[] = [on(p, 0, 0), on(p, wide, 0)].map((q): P2 => [q[0], q[2]]), plate = (l: number, y0: number, r: number, y1: number, d: number, look: Look) => { if (r - l > 0.005 && y1 - y0 > 0.005) m.face([on(p, l, y0, d), on(p, r, y0, d), on(p, r, y1, d), on(p, l, y1, d)], look); };
    const block = (l: number, y0: number, r: number, y1: number, d: number, look: Look) => {
      plate(l, y0, r, y1, d, look); m.face([on(p, l, y1, d), on(p, r, y1, d), on(p, r, y1, 0), on(p, l, y1, 0)], look); m.face([on(p, l, y0, 0), on(p, r, y0, 0), on(p, r, y0, d), on(p, l, y0, d)], { ...look, open: 120 });
      m.face([on(p, l, y0, 0), on(p, l, y0, d), on(p, l, y1, d), on(p, l, y1, 0)], look); m.face([on(p, r, y0, d), on(p, r, y0, 0), on(p, r, y1, 0), on(p, r, y1, d)], look);
    };
    const front: Front = { plane: p, wide, foot, eave: top, axes: bays, rows: [], ground: ledge, colour, seed: 4100 + Math.round(f.u0) + k, entrance: false, pipe: false }, patch = plaster(front, low, colour, colour, false, holes.map((h) => ({ l: h.ring[0][0] - 0.2, r: h.ring[1][0] + 0.2, y: h.low - 0.12 })));
    m.wall(p, 0, wide, low, top, holes, { kind: 'plaster', open: (q) => 160 + 90 * Math.min(1, Math.max(0, (q[1] - low) / 7)), paint: { patch, uv: (q) => [((q[0] - p.o[0]) * p.r[0] + (q[2] - p.o[2]) * p.r[2]) / wide, (top - q[1]) / (top - low)] } }, [], [base, ledge]);

    const chain = (h: Hole, d: number) => [...h.ring.slice(1), h.ring[0]].map(([u, y]) => on(p, u, y, d));
    for (const h of holes) {
      const l = h.ring[0][0], r = h.ring[1][0], c = (l + r) / 2, half = (r - l) / 2, spring = h.ring[2][1], crown = spring + half, IN = -0.42, outer = inset(h, -0.26, 0); windows++;
      m.rings(chain(h, 0), chain(h, IN), { ...dressed, open: 170 }, true);
      // Stone frame with a sill and a keystone.
      m.rings(chain(outer, 0), chain(outer, 0.09), dressed, false); m.rings(chain(outer, 0.09), chain(h, 0.09), dressed, false); m.rings(chain(h, 0.09), chain(h, 0), dressed, false);
      block(l - 0.42, h.low - 0.2, r + 0.42, h.low, 0.18, dressed); m.face([on(p, c - 0.13, crown - 0.04, 0.16), on(p, c + 0.13, crown - 0.04, 0.16), on(p, c + 0.2, crown + 0.4, 0.16), on(p, c - 0.2, crown + 0.4, 0.16)], dressed);
      m.fill(p, h, IN, { kind: 'glass', tint: [24, 27, 31], open: 190 });
      // Small panes between iron bars, as in church windows.
      const high = (u: number) => spring + Math.sqrt(Math.max(0, half * half - (u - c) ** 2)), across = Math.max(3, Math.round((half * 2) / 0.62));
      for (let i = 1; i < across; i++) { const u = l + ((r - l) * i) / across; plate(u - 0.022, h.low, u + 0.022, high(u), IN + 0.05, iron); }
      for (let y = h.low + 0.72; y < crown - 0.25; y += 0.72) { const w = y < spring ? half : Math.sqrt(Math.max(0, half * half - (y - spring) ** 2)); plate(c - w, y - 0.02, c + w, y + 0.02, IN + 0.055, iron); }
    }
    // Flat pilasters between the bays and at the ends, in both storeys.
    const middles = [bays[0] - (bays[1] - bays[0]) / 2, ...bays.slice(1).map((c, i) => (c + bays[i]) / 2), bays[bays.length - 1] + (bays[1] - bays[0]) / 2].map((c) => Math.max(0.42, Math.min(wide - 0.42, c)));
    for (const c of middles) for (const [y0, y1] of [[base + 0.12, ledge - 0.32], [ledge + 0.22, top - 0.95]]) { block(c - 0.4, y0, c + 0.4, y1, 0.09, { ...dressed, tint: bytes(colour, 1.08) }); block(c - 0.48, y0, c + 0.48, y0 + 0.3, 0.14, dressed); block(c - 0.5, y1 - 0.24, c + 0.5, y1, 0.17, dressed); }
    // Foot of stone, ledge between the storeys, main cornice.
    m.face([on(p, 0, low, 0.1), on(p, wide, low, 0.1), on(p, wide, base - 0.12, 0.1), on(p, 0, base - 0.12, 0.1)], block_); m.moulding(line, [[0.1, base - 0.14], [0.18, base - 0.08], [0.18, base + 0.02], [0, base + 0.12]], dressed, false);
    m.moulding(line, [[0, ledge - 0.32], [0.08, ledge - 0.26], [0.1, ledge - 0.12], [0.24, ledge], [0.24, ledge + 0.08], [0, ledge + 0.2]], dressed, false);
    m.moulding(line, [[0, top - 0.95], [0.08, top - 0.9], [0.1, top - 0.6], [0.32, top - 0.36], [0.5, top - 0.3], [0.5, top - 0.16], [0.58, top - 0.08], [0.58, top], [0, top + 0.06]], dressed, false);
    // Where the next part is lower, the higher one shows its side.
    const next = wall.parts[k + 1]; if (next && next.top < part.top) m.face([on(p, wide, v0 + next.top - 1, 0), on(p, wide, v0 + next.top - 1, -1.6), on(p, wide, top, -1.6), on(p, wide, top, 0)], dark);
    for (let u = -0.2; u <= wide + 0.2; u += 0.3) for (let o = -0.7; o <= 2; o += 0.3) { const q = on(p, u, 0, o); out.cut(q[0], q[2], v0 - 0.6, top + 0.35); }
    for (let u = -0.2; u <= wide + 0.2; u += 0.3) for (let o = 2; o <= 3.6; o += 0.3) { const q = on(p, u, 0, o), g = site.heights.ground(q[0], q[2]); out.cut(q[0], q[2], g + 0.1, g + 5); }
  });
  m.finish();
  return windows;
}
