/** The builders of paving, bridge, trees and column on a small made-up town. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build as bridge } from '../scripts/near/bridge.ts';
import { COLUMN, build as column } from '../scripts/near/column.ts';
import { build as ground } from '../scripts/near/ground.ts';
import { groundAt } from '../scripts/near/shadows.ts';
import { build as statues } from '../scripts/near/statues.ts';
import { build as trees } from '../scripts/near/trees.ts';
import type { Out, Site, Vec3 } from '../scripts/near/types.ts';
import { HeightField } from '../src/city/height-field.ts';
import type { Surface } from '../src/city/near/format.ts';

const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
  const v = (i: number): Vec3 => [i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0], quads = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 4, 6, 2], [1, 3, 7, 5], [2, 6, 7, 3], [0, 1, 5, 4]];
  return quads.flatMap(([a, b, c, d]) => [a, b, c, a, c, d].flatMap((i) => v(i)));
};
type Part = [x0: number, z0: number, x1: number, z1: number];
const PARTS = { street: [468, -70, 514, -10], bridge: [398, -112, 430, -86], park: [484, -170, 528, -124], column: [COLUMN.x - 20, COLUMN.z - 20, COLUMN.x + 20, COLUMN.z + 20] } satisfies Record<string, Part>;
/** What the photo shows: height and colour over a spot. */
type Look = { y: number; rgb: Vec3 };

function town(photo: (x: number, z: number) => Look, solids: { buildings: number[]; bridges: number[]; statue: [number, number] }) {
  /** Metres to rebuild: everything while the ground is read, then those of one check. */
  let wanted: Part[] = Object.values(PARTS);
  const width = 1400, depth = 500, heights = new HeightField(width, depth, 141, 51, Float32Array.from({ length: 141 * 51 }, (_, i) => ((i % 141) * 10 - 700 < BANK ? 0 : 5)));
  const buildings = Float32Array.from(solids.buildings), bridges = Float32Array.from(solids.bridges), every = (n: number) => Uint32Array.from({ length: n }, (_, i) => i);
  heights.addBridges(bridges, every(bridges.length / 3));
  heights.setPhoto(Uint16Array.from({ length: width * depth }, (_, i) => { const y = photo((i % width) + 0.5 - width / 2, Math.floor(i / width) + 0.5 - depth / 2).y; return y < 0.5 ? 0 : Math.round((y + 50) * 100); }));
  const site: Site = {
    heights, buildings, bridges, claimed: () => null, wanted: (x, z) => wanted.some(([x0, z0, x1, z1]) => x > x0 && z > z0 && x < x1 && z < z1),
    map: { water: { outer: [[[-700, -250], [BANK, -250], [BANK, 250], [-700, 250]]], inner: [] }, weirs: [], points: { trees: [], fountains: [], benches: [], terraces: [], statues: [{ at: solids.statue, name: 'somebody' }] } },
    photo: {
      // Only ever asked from above here.
      async look({ origin, width: w, height: h, texel, behind, before }) {
        const cols = Math.round(w / texel), rows = Math.round(h / texel), shot = { w: cols, h: rows, rgb: new Uint8Array(cols * rows * 3), depth: new Float32Array(cols * rows), known: new Uint8Array(cols * rows) };
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const { y, rgb } = photo(origin[0] + (c + 0.5) * texel, origin[2] - h + (r + 0.5) * texel), i = r * cols + c, d = y - origin[1]; if (d > -behind && d < before) { shot.known[i] = 1; shot.depth[i] = d; shot.rgb.set(rgb, i * 3); } }
        return shot;
      },
      async triangles(low, high) {
        const out: number[] = [];
        for (let x = Math.floor(low[0]); x < high[0]; x++) for (let z = Math.floor(low[2]); z < high[2]; z++) { const p = (u: number, v: number): Vec3 => [x + u, photo(x + u, z + v).y, z + v]; out.push(...p(0, 0), ...p(0, 1), ...p(1, 0), ...p(1, 0), ...p(0, 1), ...p(1, 1)); }
        return Float32Array.from(out);
      },
    },
  };
  /** The same town for one check: only these metres are wanted, and what it builds is kept apart. */
  const read = groundAt(site, COLUMN.x, COLUMN.z);
  return async (part: Part) => {
    await read; wanted = [part];
    const surfaces: Omit<Surface, 'page'>[] = [], cuts = new Map<string, [number, number]>(), stands = new Map<string, number>(), key = (x: number, z: number, step: number) => `${Math.floor(x / step)},${Math.floor(z / step)}`;
    const out: Out = {
      add(s) { assert.ok(s.position.every(Number.isFinite), `${s.kind}: not a number`); assert.equal(s.normal.length, s.position.length); assert.ok(s.index.every((i) => i < s.position.length / 3)); surfaces.push(s); },
      cut(x, z, low, high) { const k = key(x, z, 0.5), old = cuts.get(k) ?? [Infinity, -Infinity]; cuts.set(k, [Math.min(old[0], low), Math.max(old[1], high)]); }, stand(x, z, y) { stands.set(key(x, z, 1), y); }, gate() {},
    };
    /** Heights of all surfaces of a kind over a spot. */
    const over = (kind: string, x: number, z: number) => surfaces.filter((s) => s.kind === kind).flatMap(({ position: p, index }) => {
      const found: number[] = [];
      for (let t = 0; t < index.length; t += 3) { const [a, b, c] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3], area = (p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[c] - p[a]) * (p[b + 2] - p[a + 2]); if (Math.abs(area) < 1e-9) continue; const v = ((x - p[a]) * (p[c + 2] - p[a + 2]) - (p[c] - p[a]) * (z - p[a + 2])) / area, w = ((p[b] - p[a]) * (z - p[a + 2]) - (x - p[a]) * (p[b + 2] - p[a + 2])) / area; if (v >= 0 && w >= 0 && v + w <= 1) found.push(p[a + 1] * (1 - v - w) + p[b + 1] * v + p[c + 1] * w); }
      return found;
    });
    return { site, out, surfaces, over, cut: (x: number, z: number) => cuts.get(key(x, z, 0.5)), stand: (x: number, z: number) => stands.get(key(x, z, 1)) };
  };
}

const GREY: Vec3 = [120, 120, 120], near = (a: number | undefined, b: number, by: number, what: string) => assert.ok(a !== undefined && Math.abs(a - b) < by, `${what}: ${a}, expected ${b}`);

/** West of here lies the river. */
const BANK = 460;
/** Deck from x 390 to 440 at 10 m, 8 m wide, with parapets of 0.4 m, over the river. */
const DECK = [...box(390, 8, -104, 440, 10, -96), ...box(390, 10, -104, 440, 11, -103.6), ...box(390, 10, -96.4, 440, 11, -96)], ON = (x: number, z: number) => x > 390 && x < 440 && Math.abs(z + 100) < 4;
const HOUSE = [482, 5, -56, 502, 18, -36], STATUE: [number, number] = [404.6, -93.6];
const lump = (x: number, z: number) => 15 - Math.hypot(x - 492, z + 162) * 0.8 + 0.4 * Math.sin(x * 5) * Math.sin(z * 5);
/** Reading the ground of a square of 192 m is nearly all the work here, whatever stands on it. So everything stands in the one square that holds the column, on grey ground at 5 m. */
const only = town((x, z) => {
  if (Math.hypot(x - STATUE[0], z - STATUE[1]) < 0.9) return { y: 16, rgb: GREY };
  // The photo of the bridge lies 0.2 m higher than the model.
  if (ON(x, z)) return { y: Math.abs(z + 100) > 3.6 ? 11.2 : 10.2, rgb: GREY };
  if (x < BANK) return { y: 0, rgb: GREY };
  if (x > HOUSE[0] && x < HOUSE[3] && z > HOUSE[2] && z < HOUSE[5]) return { y: 18, rgb: [200, 90, 50] };
  if (Math.hypot(x - 472, z + 16) < 2) return { y: 7.6, rgb: [250, 250, 250] }; // a stall
  if (Math.hypot(x - 492, z + 162) < 4) return { y: lump(x, z), rgb: [80, 100, 50] }; // a tree
  if (Math.hypot(x - 522, z + 132) < 3) return { y: 14, rgb: GREY }; // a monument
  return { y: z > -75 ? 5.1 : 5, rgb: GREY }; // the paving lies 0.1 m above the terrain
}, { buildings: box(482, 4, -56, 502, 18, -36), bridges: DECK, statue: STATUE });

test('paving reaches under the walls, stalls go and the river stays free', async () => {
  const t = await only(PARTS.street);
  await ground(t.site, t.out);
  for (const [x, z] of [[472.2, -65.7], [481.9, -45.8], [482.3, -45.8], [492.1, -56.2], [472.1, -15.8], [509.9, -27.9]]) near(t.over('cobble', x, z)[0], 5.1, 0.12, `paving at ${x}, ${z}`);
  assert.equal(t.over('cobble', 492.1, -45.8).length, 0); // not inside the house
  assert.ok(t.cut(472, -16)![1] > 7.6, 'the stall is hidden'); assert.ok(t.cut(472, -66)![0] < 4.9); near(t.stand(472, -16), 5.1, 0.12, 'the pigeon stands on the paving');
  // The white stall and its shadow leave no trace in the colour.
  assert.ok(t.surfaces.every((s) => s.kind === 'cobble'));
});

test('a bridge gets paving, parapets with caps and an open arch', async () => {
  const t = await only(PARTS.bridge);
  await bridge(t.site, t.out);
  near(t.over('cobble', 419.7, -99.6)[0], 10.2, 0.08, 'roadway'); near(Math.max(...t.over('sandstone', 419.7, -96.2)), 11.28, 0.1, 'cap');
  assert.ok(t.over('sandstone', 419.7, -95.96).length > 0, 'the cap sticks out');
  assert.ok(t.over('sandstone', 419.7, -99.6).every((y) => y > 7.9 && y < 8.3), 'only the vault below the roadway');
  near(t.stand(420, -100), 10.2, 0.08, 'one stands on the roadway'); assert.ok(t.cut(420, -100)![0] < 0 && t.cut(420, -100)![1] > 12); assert.ok(t.stand(420, -94)! < 0, 'open river beside it');
  for (const s of t.surfaces.filter((q) => q.kind === 'cobble')) for (let i = 1; i < s.normal.length; i += 3) assert.equal(s.normal[i], 1);
});

test('a statue keeps the place and height of the photographed one', async () => {
  const t = await only(PARTS.bridge);
  await statues(t.site, t.out);
  const top = Math.max(...t.surfaces.filter((s) => s.kind === 'darkstone').flatMap((s) => [...s.position].filter((_, i) => i % 3 === 1)));
  near(top, 16, 0.5, 'top'); near(t.stand(...STATUE), 16, 0.3, 'height for the game');
  assert.ok(t.surfaces.filter((s) => s.kind === 'darkstone').every((s) => s.index.length / 3 < 6000));
});

test('a green lump becomes a tree of leaves, a grey one stays', async () => {
  const t = await only(PARTS.park);
  await trees(t.site, t.out);
  assert.ok(t.surfaces.some((s) => s.kind === 'wood')); assert.ok(t.surfaces.some((s) => s.kind === 'leaves' && s.index.length > 60));
  for (const s of t.surfaces) for (let i = 0; i < s.position.length; i += 3) assert.ok(Math.hypot(s.position[i] - 492, s.position[i + 2] + 162) < 7);
  assert.ok(t.cut(492, -162)![1] > 14); assert.equal(t.cut(522, -132), undefined);
});

test('the column stands on the ground with its tip where the photo has it', async () => {
  const t = await only(PARTS.column);
  await column(t.site, t.out);
  const ys = t.surfaces.flatMap((s) => [...s.position].filter((_, i) => i % 3 === 1));
  near(Math.min(...ys), 4.7, 0.15, 'foot'); near(Math.max(...ys), 5 + COLUMN.tip, 0.2, 'tip'); near(t.stand(COLUMN.x, COLUMN.z), 5 + COLUMN.tip, 0.15, 'tip for the game');
});
