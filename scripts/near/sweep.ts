/**
 * After all builders: finds what is left of the photographed mesh between the clean surfaces and takes away the pieces that hang in the
 * air or lie about as crumbs. Works on half metre blocks, on the same squares as the cut, because the game hides the photo dot by dot.
 */
import { landmark } from './facades.ts';
import { Roofs } from './plan.ts';
import { BRIDGE, PLACES, type Core } from './site.ts';
import type { Collector } from './out.ts';
import type { Vec3 } from './types.ts';

const HIGH = 0.5, FLOOR = -10, LEVELS = 256, DOT = 0.2, SMALL = 9, HANGS = 1, CRUMB = 0.6, WATER = 2.5, EDGE = 8;

export async function sweep(site: Core, out: Collector) {
  const { x: X0, z: Z0, step, columns, rows } = out.cutAt, { cuts } = out, areas = site.places.map((p) => PLACES[p]), edge = (x: number, z: number) => Math.min(...areas.map((a) => a.edge(x, z)));
  const X = (c: number) => X0 + (c + 0.5) * step, Z = (r: number) => Z0 + (r + 0.5) * step, Y = (l: number) => FLOOR + (l + 0.5) * HIGH, height = (v: number) => v / 100 - 50;

  // 0. The photographed statues are fatter than the new ones and closed to lumps: nothing of them stays around a figure or its pedestal.
  statues(site, out);

  await crane(site, out);

  // 1. Blocks with photo in them that the cut leaves. Lowest and highest dot of each, so that edges are exact.
  const blocks = new Map<number, { low: number; high: number; group: number }>(), SIDE = 40;
  for (const { box } of areas) for (let x = box[0] - EDGE; x < box[2] + EDGE; x += SIDE) for (let z = box[1] - EDGE; z < box[3] + EDGE; z += SIDE) {
    if (edge(x + SIDE / 2, z + SIDE / 2) > SIDE * 0.75 + EDGE) continue;
    const p = await site.photo.triangles([x, FLOOR, z], [x + SIDE, FLOOR + LEVELS * HIGH, z + SIDE] as Vec3);
    for (let t = 0; t < p.length; t += 9) {
      const n = Math.max(1, Math.ceil(Math.max(Math.hypot(p[t] - p[t + 3], p[t + 1] - p[t + 4], p[t + 2] - p[t + 5]), Math.hypot(p[t] - p[t + 6], p[t + 1] - p[t + 7], p[t + 2] - p[t + 8]), Math.hypot(p[t + 3] - p[t + 6], p[t + 4] - p[t + 7], p[t + 5] - p[t + 8])) / DOT));
      for (let i = 0; i <= n; i++) for (let j = 0; i + j <= n; j++) {
        const v = i / n, w = j / n, u = 1 - v - w, px = p[t] * u + p[t + 3] * v + p[t + 6] * w, pz = p[t + 2] * u + p[t + 5] * v + p[t + 8] * w;
        if (px < x || pz < z || px >= x + SIDE || pz >= z + SIDE) continue; // the next box brings it
        const c = Math.floor((px - X0) / step), r = Math.floor((pz - Z0) / step); if (c < 0 || r < 0 || c >= columns || r >= rows) continue;
        const py = p[t + 1] * u + p[t + 4] * v + p[t + 7] * w, l = Math.floor((py - FLOOR) / HIGH), s = r * columns + c, code = (py + 50) * 100; if (l < 0 || l >= LEVELS || (code > cuts[s * 2] && code < cuts[s * 2 + 1])) continue;
        const key = s * LEVELS + l, b = blocks.get(key); if (b) { b.low = Math.min(b.low, py); b.high = Math.max(b.high, py); } else blocks.set(key, { low: py, high: py, group: -1 });
      }
    }
  }

  // 2. Blocks that touch belong together.
  const groups: number[][] = [], beside: number[] = [];
  for (let r = -1; r <= 1; r++) for (let c = -1; c <= 1; c++) for (let l = -1; l <= 1; l++) if (r || c || l) beside.push((r * columns + c) * LEVELS + l);
  for (const [key, block] of blocks) {
    if (block.group >= 0) continue;
    const mine: number[] = [key], id = groups.push(mine) - 1; block.group = id;
    for (let k = 0; k < mine.length; k++) for (const d of beside) { const b = blocks.get(mine[k] + d); if (b && b.group < 0) { b.group = id; mine.push(mine[k] + d); } }
  }

  // Where clean surfaces are, and where the simple model has houses: a wall that was not rebuilt has to stay, even when its foot was cut away.
  const clean3 = new Set<number>(), solid = new Set<number>(), boxes = areas.map(({ box }) => new Roofs([box[0] - 10, box[1] - 10, box[2] + 10, box[3] + 10], site.buildings)), REACH = 3;
  for (const { items } of out.cells.values()) for (const { surface: { kind, position: p, index } } of items) for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3], n = Math.max(1, Math.ceil(Math.max(Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]), Math.hypot(p[a] - p[c], p[a + 1] - p[c + 1], p[a + 2] - p[c + 2]), Math.hypot(p[c] - p[b], p[c + 1] - p[b + 1], p[c + 2] - p[b + 2])) / 0.45));
    for (let i = 0; i <= n; i++) for (let j = 0; i + j <= n; j++) { const v = i / n, w = j / n, u = 1 - v - w, q = Math.floor((p[a] * u + p[b] * v + p[c] * w - X0) / step), r = Math.floor((p[a + 2] * u + p[b + 2] * v + p[c + 2] * w - Z0) / step), l = Math.floor((p[a + 1] * u + p[b + 1] * v + p[c + 1] * w - FLOOR) / HIGH); if (q >= 0 && r >= 0 && q < columns && r < rows && l >= 0 && l < LEVELS) { clean3.add((r * columns + q) * LEVELS + l); if (kind !== 'leaves') solid.add((r * columns + q) * LEVELS + l); } }
  }
  const nearClean = (key: number) => { for (let r = -REACH; r <= REACH; r++) for (let c = -REACH; c <= REACH; c++) for (let l = -1; l <= 1; l++) if (clean3.has(key + (r * columns + c) * LEVELS + l)) return true; return false; };
  const carries = (s: number, y: number) => { const level = Math.floor((y - FLOOR) / HIGH); for (let r = -1; r <= 1; r++) for (let c = -1; c <= 1; c++) for (let l = -1; l <= 1; l++) if (solid.has((s + r * columns + c) * LEVELS + level + l)) return true; return false; };
  const inHouse = (key: number) => { const s = Math.floor(key / LEVELS), x = X(s % columns), z = Z(Math.floor(s / columns)), y = Y(key % LEVELS); return boxes.some((b) => { for (const i of [0, -1.2, 1.2]) for (const j of [0, -1.2, 1.2]) if (b.height(x + i, z + j) > y - 1) return true; return false; }); };

  // 3. What each piece stands on: bare ground, surfaces the builders gave a new height, or other photo.
  // A new height counts only where something solid was built: scraps of an old crown hang in the leaves of the new one.
  const { width, depth } = site.info, cols = Math.ceil(width), { column, row, columns: hc, rows: hr } = out.heightsAt, wet = water(site, X0, Z0, step, columns, rows);
  const rebuilt = (x: number, z: number) => { const c = Math.floor(x + width / 2), r = Math.floor(z + depth / 2), i = (r - row) * hc + c - column; return c < column || r < row || c >= column + hc || r >= row + hr || out.heights[i] === site.tops[r * cols + c] ? -Infinity : height(out.heights[i]); };
  const note = { pieces: groups.length, hanging: 0, crumbs: 0, water: 0, largeLeft: 0, walls: 0, blocked: 0 }, away: number[][] = [], large: string[] = [];
  // Again and again: a piece may have rested on one that has just gone.
  const taken = new Set<number>(), settled = new Set<number>();
  for (let before = -1; before !== taken.size;) { before = taken.size; groups.forEach((mine, id) => {
    if (taken.has(id) || settled.has(id)) return;
    const take = () => { taken.add(id); away.push(mine); };
    const lows = new Map<number, number>(); let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y0 = Infinity, y1 = -Infinity, border = false, church = 0;
    for (const key of mine) {
      const s = Math.floor(key / LEVELS), x = X(s % columns), z = Z(Math.floor(s / columns)), b = blocks.get(key)!; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); y0 = Math.min(y0, b.low); y1 = Math.max(y1, b.high); lows.set(s, Math.min(lows.get(s) ?? Infinity, b.low));
      if (edge(x, z) > EDGE * 0.5) border = true; if (landmark(x, z)) church++;
    }
    if (border || church > mine.length * 0.5) { settled.add(id); return; } // goes on outside, or a church that stays
    const size = Math.max(x1 - x0, z1 - z0, y1 - y0) + step; let gap = Infinity, rests = 0, onRoof = 0, over = 0, clean = 0, tall = 0;
    for (const [s, low] of lows) {
      const x = X(s % columns), z = Z(Math.floor(s / columns)), ground = site.heights.ground(x, z), built = rebuilt(x, z), fresh = built > -Infinity && carries(s, built) ? built : -Infinity; let under = Math.max(ground, wet[s] ? 0.75 : -Infinity, fresh <= low + 0.6 ? fresh : -Infinity);
      for (let l = Math.floor((low - FLOOR) / HIGH) - 1; l >= 0 && Y(l) > under; l--) { const b = blocks.get(s * LEVELS + l); if (b && b.group !== id && !taken.has(b.group)) { under = Math.max(under, b.high); break; } }
      gap = Math.min(gap, low - under); if (low - under <= HANGS) { rests++; if (under === fresh && fresh > ground + 3) onRoof++; } tall = Math.max(tall, y1 - under); if (wet[s]) over++; if (cuts[s * 2] < cuts[s * 2 + 1] && height(cuts[s * 2]) < ground + 0.35) clean++;
    }
    const river = over > lows.size * 0.5, // On a clean roof or parapet a corner is not enough to stand on; a tree may stand on a thin trunk.
      hangs = gap > HANGS || (onRoof === rests && rests < lows.size * 0.3), share = (test: (key: number) => boolean) => mine.filter(test).length / mine.length, doubled = hangs ? share(nearClean) : 0;
    if (hangs && doubled < 0.5 && share(inHouse) > 0.5) { note.walls++; settled.add(id); if (process.env.NEAR_NOTES) console.log('wall', ((x0 + x1) / 2).toFixed(0), ((z0 + z1) / 2).toFixed(0), y0.toFixed(1), y1.toFixed(1), size.toFixed(1)); return; }
    if (hangs && river && y0 > WATER) { note.water++; take(); }
    // Low over new paving nothing large may hang either: torn awnings.
    else if (hangs && (size < SMALL || (doubled > 0.8 && size < 25) || (tall < 4 && clean > lows.size * 0.5))) { note.hanging++; take(); }
    // On new paving: crumbs, and what is left of people and signs.
    else if (!hangs && !river && clean > lows.size * 0.5 && (tall < CRUMB || (tall < 2.2 && size < 3))) { note.crumbs++; take(); }
    else if (hangs) { settled.add(id); note.largeLeft++; large.push(`${((x0 + x1) / 2).toFixed(0)}, ${((z0 + z1) / 2).toFixed(0)} from ${y0.toFixed(0)} to ${y1.toFixed(0)} m, ${size.toFixed(0)} m wide`); }
  }); }

  // 4. Half a metre wider, because coarser versions of the photo are fatter. One square hides one range, so nothing that stays may lie in it.
  const gone = new Set(away.flat()), wide = new Map<number, [number, number]>();
  for (const mine of away) for (const key of mine) {
    const s = Math.floor(key / LEVELS), b = blocks.get(key)!;
    for (let r = -1; r <= 1; r++) for (let c = -1; c <= 1; c++) { const q = s + r * columns + c, range = wide.get(q); if (Math.floor(s / columns) + r < 0 || q < 0 || q >= columns * rows) continue; if (range) { range[0] = Math.min(range[0], b.low - 0.5); range[1] = Math.max(range[1], b.high + 0.5); } else wide.set(q, [b.low - 0.5, b.high + 0.5]); }
  }
  const stays = (s: number, low: number, high: number) => { for (let l = Math.max(0, Math.floor((low - FLOOR) / HIGH)); l <= Math.min(LEVELS - 1, Math.floor((high - FLOOR) / HIGH)); l++) { const key = s * LEVELS + l, b = blocks.get(key); if (b && !gone.has(key) && b.high > low && b.low < high) return true; } return false; };
  const own = new Set([...gone].map((k) => Math.floor(k / LEVELS)));
  for (const [s, [low, high]] of wide) {
    const has = cuts[s * 2] < cuts[s * 2 + 1], a = has ? Math.min(low, height(cuts[s * 2])) : low, b = has ? Math.max(high, height(cuts[s * 2 + 1])) : high;
    if (!stays(s, a, b)) { out.cut(X(s % columns), Z(Math.floor(s / columns)), low, high); continue; }
    if (!own.has(s)) continue;
    // Then exactly the piece, or not at all.
    let l0 = Infinity, l1 = -Infinity; for (let l = 0; l < LEVELS; l++) { const key = s * LEVELS + l; if (gone.has(key)) { const q = blocks.get(key)!; l0 = Math.min(l0, q.low - 0.02); l1 = Math.max(l1, q.high + 0.02); } }
    if (stays(s, has ? Math.min(l0, height(cuts[s * 2])) : l0, has ? Math.max(l1, height(cuts[s * 2 + 1])) : l1)) note.blocked++; else out.cut(X(s % columns), Z(Math.floor(s / columns)), l0, l1);
  }
  console.log(`sweep: ${note.pieces} separate pieces of photo left, taken away ${note.hanging} hanging, ${note.water} over the river, ${note.crumbs} crumbs; ${note.walls} pieces of walls that were not rebuilt stay; ${note.blocked} squares kept a scrap because something else stands in the same range`);
  for (const l of large) console.log(`sweep: hangs but is large, stays: ${l}`);
}

/** A building crane stood behind the south side of the square when the photos were taken. Everything there high above the houses goes. */
const CRANE: [number, number, number, number] = [594, -62, 682, -8];
async function crane(site: Core, out: Collector) {
  const box = CRANE, roofs = new Roofs([box[0] - 5, box[1] - 5, box[2] + 5, box[3] + 5], site.buildings), base = (x: number, z: number) => { let y = site.heights.ground(x, z); for (const i of [-1.5, 0, 1.5]) for (const j of [-1.5, 0, 1.5]) y = Math.max(y, roofs.height(x + i, z + j)); return y; }, found = new Set<string>();
  // Read from the finest mesh itself: the height map misses its thin parts.
  const p = await site.photo.triangles([box[0], 15, box[1]], [box[2], 120, box[3]]);
  for (let t = 0; t < p.length; t += 9) {
    const n = Math.max(1, Math.ceil(Math.max(Math.hypot(p[t] - p[t + 3], p[t + 2] - p[t + 5]), Math.hypot(p[t] - p[t + 6], p[t + 2] - p[t + 8]), Math.hypot(p[t + 3] - p[t + 6], p[t + 5] - p[t + 8])) / 0.4));
    for (let i = 0; i <= n; i++) for (let j = 0; i + j <= n; j++) { const v = i / n, w = j / n, u = 1 - v - w, x = p[t] * u + p[t + 3] * v + p[t + 6] * w, y = p[t + 1] * u + p[t + 4] * v + p[t + 7] * w, z = p[t + 2] * u + p[t + 5] * v + p[t + 8] * w; if (x < box[0] || z < box[1] || x > box[2] || z > box[3]) continue; const key = `${Math.floor(x * 2)},${Math.floor(z * 2)}`; if (!found.has(key) && y > base(x, z) + 6) found.add(key); }
  }
  for (const key of found) { const [a, b] = key.split(',').map((v) => +v / 2 + 0.25), y = base(a, b); for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) out.cut(a + i / 2, b + j / 2, y + 3, 120); }
  console.log(`sweep: took a building crane away over ${found.size} squares`);
}

const ROOM = 1.5, LOW = 0.5, TOP = 12;
/** Cuts the photo from half a metre above the deck to twelve metres above it, a metre and a half around every new statue of the bridge. */
function statues(site: Core, out: Collector) {
  const { step } = out.cutAt, deck = (x: number, z: number) => {
    // The roadway beside it: middle of the bridge at the nearest place.
    let best = Infinity, at: [number, number] = [x, z];
    for (let i = 1; i < BRIDGE.length; i++) { const [ax, az] = BRIDGE[i - 1], dx = BRIDGE[i][0] - ax, dz = BRIDGE[i][1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))), d = Math.hypot(ax + dx * t - x, az + dz * t - z); if (d < best) { best = d; at = [ax + dx * t, az + dz * t]; } }
    return best < 14 ? site.heights.deck(...at) : -Infinity;
  };
  const done = new Set<string>(); let count = 0;
  for (const { items } of out.cells.values()) for (const { by, surface: { position: p } } of items) {
    if (by !== 'statues') continue;
    for (let i = 0; i < p.length; i += 3) {
      const c = Math.floor(p[i] / step), r = Math.floor(p[i + 2] / step), key = `${c},${r}`; if (done.has(key)) continue; done.add(key);
      const y = deck(p[i], p[i + 2]); if (y < -100) continue;
      count++; for (let b = -ROOM; b <= ROOM; b += step) for (let a = -ROOM; a <= ROOM; a += step) if (Math.hypot(a, b) < ROOM + 0.3) out.cut((c + 0.5) * step + a, (r + 0.5) * step + b, y + LOW, y + TOP);
    }
  }
  console.log(`sweep: cleared the photo around new statues, ${count} squares under them`);
}

/** Squares over the river, from the map. */
function water(site: Core, x0: number, z0: number, step: number, columns: number, rows: number): Uint8Array {
  const wet = new Uint8Array(columns * rows), rings = [...site.map.water.outer, ...site.map.water.inner];
  for (let r = 0; r < rows; r++) {
    const z = z0 + (r + 0.5) * step, cuts: number[] = [];
    for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [ax, az] = ring[i], [bx, bz] = ring[j]; if (az > z !== bz > z) cuts.push((((bx - ax) * (z - az)) / (bz - az) + ax - x0) / step); }
    cuts.sort((a, b) => a - b);
    for (let k = 0; k + 1 < cuts.length; k += 2) for (let c = Math.max(0, Math.ceil(cuts[k] - 0.5)); c < Math.min(columns, cuts[k + 1] - 0.5); c++) wet[r * columns + c] = 1;
  }
  return wet;
}
