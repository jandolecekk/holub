/** Parts shared by the walls of churches: stone blocks on a wall and high windows with small panes between iron bars. */
import type { Vec3 } from './types.ts';
import { Mason, inset, on, toBytes, type Hole, type Look, type Plane, type RGB } from './masonry.ts';

export const bytes = (c: Vec3, by = 1): RGB => [toBytes(c[0] * by), toBytes(c[1] * by), toBytes(c[2] * by)];
export const IRON: Look = { kind: 'metal', tint: [40, 41, 43], open: 190 };

/** Flat piece `d` metres in front of a wall. */
export const plate = (m: Mason, p: Plane, l: number, y0: number, r: number, y1: number, d: number, look: Look) => { if (r - l > 0.005 && y1 - y0 > 0.005) m.face([on(p, l, y0, d), on(p, r, y0, d), on(p, r, y1, d), on(p, l, y1, d)], look); };
/** The same with its upper side, under side and ends, back to the wall. */
export const block = (m: Mason, p: Plane, l: number, y0: number, r: number, y1: number, d: number, look: Look) => {
  plate(m, p, l, y0, r, y1, d, look); m.face([on(p, l, y1, d), on(p, r, y1, d), on(p, r, y1, 0), on(p, l, y1, 0)], look); m.face([on(p, l, y0, 0), on(p, r, y0, 0), on(p, r, y0, d), on(p, l, y0, d)], { ...look, open: 120 });
  m.face([on(p, l, y0, 0), on(p, l, y0, d), on(p, l, y1, d), on(p, l, y1, 0)], look); m.face([on(p, r, y0, d), on(p, r, y0, 0), on(p, r, y1, 0), on(p, r, y1, d)], look);
};
export const chain = (p: Plane, h: Hole, d: number) => [...h.ring.slice(1), h.ring[0]].map(([u, y]) => on(p, u, y, d));

/** Everything in and around a round arched opening made by `bow` with `rise` equal to `half`: reveal, stone frame, sill, keystone, glass and bars. */
export function churchWindow(m: Mason, p: Plane, h: Hole, dressed: Look) {
  const l = h.ring[0][0], r = h.ring[1][0], c = (l + r) / 2, half = (r - l) / 2, spring = h.ring[2][1], crown = spring + half, IN = -0.42, outer = inset(h, -0.26, 0);
  m.rings(chain(p, h, 0), chain(p, h, IN), { ...dressed, open: 170 }, true);
  m.rings(chain(p, outer, 0), chain(p, outer, 0.09), dressed, false); m.rings(chain(p, outer, 0.09), chain(p, h, 0.09), dressed, false); m.rings(chain(p, h, 0.09), chain(p, h, 0), dressed, false);
  block(m, p, l - 0.42, h.low - 0.2, r + 0.42, h.low, 0.18, dressed); m.face([on(p, c - 0.13, crown - 0.04, 0.16), on(p, c + 0.13, crown - 0.04, 0.16), on(p, c + 0.2, crown + 0.4, 0.16), on(p, c - 0.2, crown + 0.4, 0.16)], dressed);
  m.fill(p, h, IN, { kind: 'glass', tint: [24, 27, 31], open: 190 });
  const high = (u: number) => spring + Math.sqrt(Math.max(0, half * half - (u - c) ** 2)), across = Math.max(3, Math.round((half * 2) / 0.62));
  for (let i = 1; i < across; i++) { const u = l + ((r - l) * i) / across; plate(m, p, u - 0.022, h.low, u + 0.022, high(u), IN + 0.05, IRON); }
  for (let y = h.low + 0.72; y < crown - 0.25; y += 0.72) { const w = y < spring ? half : Math.sqrt(Math.max(0, half * half - (y - spring) ** 2)); plate(m, p, c - w, y - 0.02, c + w, y + 0.02, IN + 0.055, IRON); }
}
