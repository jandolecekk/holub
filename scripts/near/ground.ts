/** Paving of squares, streets and quays: real height, real stripes and patterns, no people, stalls or midday shadows. */
import { COLUMN } from './column.ts';
import { blocks, groundAt, stall, type Ground } from './shadows.ts';
import type { Build, Out, Site } from './types.ts';

/** Side of one piece in metres, dots of its picture per metre, side of a small square at the edges. */
const PIECE = 24, SHARP = 8, FINE = 0.5;

export const build: Build = async (site, out) => { for (const [x, z] of blocks(site, PIECE)) piece(site, out, await groundAt(site, x + 1, z + 1), x, z); };

/** Middle of the Old Town bridge tower, direction of the bridge there, and the stretch of the gate that the tower builder paves himself. */
const GATE = { x: -9.99, z: 36.79, angle: 0.2723, west: -6.2, east: 6.1, half: 5.9 };
/** Squares do not follow the slanted edge of the gate, so paving runs `under` metres below the other one, 3 cm lower. */
export const inGate = (x: number, z: number, under = 0.5) => { const u = x - GATE.x, v = z - GATE.z, a = u * Math.cos(GATE.angle) + v * Math.sin(GATE.angle), b = v * Math.cos(GATE.angle) - u * Math.sin(GATE.angle); return a > GATE.west + under && a < GATE.east - under && Math.abs(b) < GATE.half; };

/** Paving goes 4 m under houses, so that no gap shows at the foot of a wall or in an arcade. It is left out over water. */
export function paved(site: Site, ground: Ground, x: number, z: number): boolean {
  if (!site.wanted(x, z) || inGate(x, z)) return false;
  // The last metre before the river belongs to the river wall, or to the photo where the bank is low: terrain heights already fall there.
  if (!ground.water(x, z) && [[0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9]].some(([u, v]) => ground.water(x + u, z + v))) return false;
  // Land under a bridge is paved as well, the arches there are dry.
  if (ground.open(x, z) || (ground.bridge(x, z) && !ground.water(x, z))) return true;
  return ground.house(x, z) && ground.toOpen(x, z) < (site.claimed(x, z) ? 0.7 : 4);
}

function piece(site: Site, out: Out, ground: Ground, x0: number, z0: number) {
  const n = PIECE / FINE, on = new Uint8Array(n * n);
  let any = false;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (paved(site, ground, x0 + (c + 0.5) * FINE, z0 + (r + 0.5) * FINE)) { on[r * n + c] = 1; any = true; }
  if (!any) return;

  // Under a bridge `height` means the roadway above; there the terrain itself has to do.
  const level = (x: number, z: number) => (ground.bridge(x, z) ? site.heights.ground(x, z) : ground.height(x, z)) - (inGate(x, z, 0) ? 0.03 : 0);
  const position: number[] = [], normal: number[] = [], uv: number[] = [], open: number[] = [], index: number[] = [], seen = new Map<number, number>();
  const corner = (c: number, r: number) => {
    const id = r * (n + 1) + c, old = seen.get(id);
    if (old !== undefined) return old;
    const x = x0 + c * FINE, z = z0 + r * FINE, y = level(x, z), sx = level(x - 0.8, z) - level(x + 0.8, z), sz = level(x, z - 0.8) - level(x, z + 0.8), l = Math.hypot(sx, 1.6, sz), away = ground.toHouse(x, z);
    seen.set(id, position.length / 3); position.push(x, y, z); normal.push(sx / l, 1.6 / l, sz / l); uv.push(c / n, r / n);
    // Little of the sky reaches the foot of a wall, and less the ground under an arch.
    open.push(Math.round(255 * (1 - 0.45 * Math.exp(-away / 0.5) - 0.28 * Math.exp(-away / 2.5)) * (ground.bridge(x, z) ? 0.35 : 1)));
    return position.length / 3 - 1;
  };
  // Metre squares inside, half metres along edges. Both read the same smooth height, so their seams stay shut.
  const add = (c: number, r: number, s: number) => { const a = corner(c, r), b = corner(c, r + s), d = corner(c + s, r), e = corner(c + s, r + s); index.push(a, b, d, d, b, e); };
  for (let r = 0; r < n; r += 2) for (let c = 0; c < n; c += 2) {
    const four = [[c, r], [c + 1, r], [c, r + 1], [c + 1, r + 1]].filter(([u, v]) => on[v * n + u]);
    if (four.length === 4) add(c, r, 2); else for (const [u, v] of four) add(u, v, 1);
  }
  const w = PIECE * SHARP, rgb = new Uint8Array(w * w * 3), dot = [0, 0, 0];
  for (let r = 0; r < w; r++) for (let c = 0; c < w; c++) { ground.colour(x0 + (c + 0.5) / SHARP, z0 + (r + 0.5) / SHARP, dot); rgb.set(dot, (r * w + c) * 3); }
  out.add({ kind: 'cobble', position: Float32Array.from(position), normal: Float32Array.from(normal), uv: Float32Array.from(uv), open: Uint8Array.from(open), index: Uint32Array.from(index), casts: false }, { w, h: w, rgb });

  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const x = x0 + (c + 0.5) * FINE, z = z0 + (r + 0.5) * FINE;
    if (!on[r * n + c] || !ground.open(x, z)) continue;
    const y = ground.height(x, z), high = ground.above(x, z), stays = ground.tree(x, z) || (ground.keep(x, z) && Math.hypot(x - COLUMN.x, z - COLUMN.z) > 5.6) || (high >= 4.6 && !stall(x, z));
    // Stalls, parked cars and people go; trees and monuments lose only the ground around their feet, walls too.
    out.cut(x, z, y - 3, stays ? y + 0.15 : y + Math.max(3, high + 0.4));
    if (!stays && c % 2 === 0 && r % 2 === 0) out.stand(x, z, y);
  }
}
