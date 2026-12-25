/** The builders of paving, bridge, trees and column on a small made-up town. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build as bridge } from '../scripts/near/bridge.ts';
import { COLUMN, build as column } from '../scripts/near/column.ts';
import { build as ground } from '../scripts/near/ground.ts';
import { build as statues } from '../scripts/near/statues.ts';
import { build as trees } from '../scripts/near/trees.ts';
import type { Out, Site, Vec3 } from '../scripts/near/types.ts';
import { HeightField } from '../src/city/height-field.ts';
import type { Surface } from '../src/city/near/format.ts';

const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
  const v = (i: number): Vec3 => [i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0], quads = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 4, 6, 2], [1, 3, 7, 5], [2, 6, 7, 3], [0, 1, 5, 4]];
  return quads.flatMap(([a, b, c, d]) => [a, b, c, a, c, d].flatMap((i) => v(i)));
};
/** What the photo shows: height and colour over a spot. A stall, a tree and a statue stand on grey ground at 5 m; the river is at 0. */
type Look = { y: number; rgb: Vec3 };

function town(photo: (x: number, z: number) => Look, solids: { buildings?: number[]; bridges?: number[]; statue?: [number, number] }, wanted: [number, number, number, number]) {
  const width = 1400, depth = 500, heights = new HeightField(width, depth, 141, 51, Float32Array.from({ length: 141 * 51 }, (_, i) => ((i % 141) * 10 - 700 < -300 ? 0 : 5)));
  const buildings = Float32Array.from(solids.buildings ?? []), bridges = Float32Array.from(solids.bridges ?? []), every = (n: number) => Uint32Array.from({ length: n }, (_, i) => i);
  heights.addBridges(bridges, every(bridges.length / 3));
  heights.setPhoto(Uint16Array.from({ length: width * depth }, (_, i) => { const y = photo((i % width) + 0.5 - width / 2, Math.floor(i / width) + 0.5 - depth / 2).y; return y < 0.5 ? 0 : Math.round((y + 50) * 100); }));
  const site: Site = {
    heights, buildings, bridges, claimed: () => null, wanted: (x, z) => x > wanted[0] && z > wanted[1] && x < wanted[2] && z < wanted[3],
    map: { water: { outer: [[[-700, -250], [-300, -250], [-300, 250], [-700, 250]]], inner: [] }, weirs: [], points: { trees: [], fountains: [], benches: [], terraces: [], statues: solids.statue ? [{ at: solids.statue, name: 'somebody' }] : [] } },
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
  const surfaces: Omit<Surface, 'page'>[] = [], cuts = new Map<string, [number, number]>(), stands = new Map<string, number>(), key = (x: number, z: number, step: number) => `${Math.floor(x / step)},${Math.floor(z / step)}`;
  const out: Out = {
    add(s) { assert.ok(s.position.every(Number.isFinite), `${s.kind}: not a number`); assert.equal(s.normal.length, s.position.length); assert.ok(s.index.every((i) => i < s.position.length / 3)); surfaces.push(s); },
    cut(x, z, low, high) { const k = key(x, z, 0.5), old = cuts.get(k) ?? [Infinity, -Infinity]; cuts.set(k, [Math.min(old[0], low), Math.max(old[1], high)]); }, stand(x, z, y) { stands.set(key(x, z, 1), y); },
  };
  /** Heights of all surfaces of a kind over a spot. */
  const over = (kind: string, x: number, z: number) => surfaces.filter((s) => s.kind === kind).flatMap(({ position: p, index }) => {
    const found: number[] = [];
    for (let t = 0; t < index.length; t += 3) { const [a, b, c] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3], area = (p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[c] - p[a]) * (p[b + 2] - p[a + 2]); if (Math.abs(area) < 1e-9) continue; const v = ((x - p[a]) * (p[c + 2] - p[a + 2]) - (p[c] - p[a]) * (z - p[a + 2])) / area, w = ((p[b] - p[a]) * (z - p[a + 2]) - (x - p[a]) * (p[b + 2] - p[a + 2])) / area; if (v >= 0 && w >= 0 && v + w <= 1) found.push(p[a + 1] * (1 - v - w) + p[b + 1] * v + p[c + 1] * w); }
    return found;
  });
  return { site, out, surfaces, over, cut: (x: number, z: number) => cuts.get(key(x, z, 0.5)), stand: (x: number, z: number) => stands.get(key(x, z, 1)) };
}

const GREY: Vec3 = [120, 120, 120], near = (a: number | undefined, b: number, by: number, what: string) => assert.ok(a !== undefined && Math.abs(a - b) < by, `${what}: ${a}, expected ${b}`);

test('paving reaches under the walls, stalls go and the river stays free', async () => {
  const house = [20, 5, 20, 40, 18, 40], t = town((x, z) => {
    if (x < -300) return { y: 0, rgb: GREY };
    if (x > house[0] && x < house[3] && z > house[2] && z < house[5]) return { y: 18, rgb: [200, 90, 50] };
    if (Math.hypot(x - 10, z - 60) < 2) return { y: 7.6, rgb: [250, 250, 250] }; // a stall
    return { y: 5.1, rgb: GREY };
  }, { buildings: box(20, 4, 20, 40, 18, 40) }, [2, 2, 70, 70]);
  await ground(t.site, t.out);
  for (const [x, z] of [[10.2, 10.3], [19.9, 30.2], [20.3, 30.2], [30.1, 19.8], [10.1, 60.2], [47.9, 48.1]]) near(t.over('cobble', x, z)[0], 5.1, 0.12, `paving at ${x}, ${z}`);
  assert.equal(t.over('cobble', 30.1, 30.2).length, 0); // not inside the house
  assert.ok(t.cut(10, 60)![1] > 7.6, 'the stall is hidden'); assert.ok(t.cut(10, 10)![0] < 4.9); near(t.stand(10, 60), 5.1, 0.12, 'the pigeon stands on the paving');
  // The white stall and its shadow leave no trace in the colour.
  assert.ok(t.surfaces.every((s) => s.kind === 'cobble'));
});

/** Deck from x -370 to -320 at 10 m, 8 m wide, with parapets of 0.4 m, over the river. */
const DECK = [...box(-370, 8, 36, -320, 10, 44), ...box(-370, 10, 36, -320, 11, 36.4), ...box(-370, 10, 43.6, -320, 11, 44)], ON = (x: number, z: number) => x > -370 && x < -320 && Math.abs(z - 40) < 4;

test('a bridge gets paving, parapets with caps and an open arch', async () => {
  // The photo lies 0.2 m higher than the model.
  const t = town((x, z) => ({ y: ON(x, z) ? (Math.abs(z - 40) > 3.6 ? 11.2 : 10.2) : x < -300 ? 0 : 5, rgb: GREY }), { bridges: DECK }, [-365, 10, -325, 70]);
  await bridge(t.site, t.out);
  near(t.over('cobble', -340.3, 40.4)[0], 10.2, 0.08, 'roadway'); near(Math.max(...t.over('sandstone', -340.3, 43.8)), 11.28, 0.1, 'cap');
  assert.ok(t.over('sandstone', -340.3, 44.04).length > 0, 'the cap sticks out');
  assert.ok(t.over('sandstone', -340.3, 40.4).every((y) => y > 7.9 && y < 8.3), 'only the vault below the roadway');
  near(t.stand(-340, 40), 10.2, 0.08, 'one stands on the roadway'); assert.ok(t.cut(-340, 40)![0] < 0 && t.cut(-340, 40)![1] > 12); assert.ok(t.stand(-340, 46)! < 0, 'open river beside it');
  for (const s of t.surfaces.filter((q) => q.kind === 'cobble')) for (let i = 1; i < s.normal.length; i += 3) assert.equal(s.normal[i], 1);
});

test('a statue keeps the place and height of the photographed one', async () => {
  const at: [number, number] = [-340.4, 46.4], t = town((x, z) => ({ y: Math.hypot(x - at[0], z - at[1]) < 0.9 ? 16 : ON(x, z) ? 10 : x < -300 ? 0 : 5, rgb: GREY }), { bridges: DECK, statue: at }, [-365, 10, -325, 70]);
  await statues(t.site, t.out);
  const top = Math.max(...t.surfaces.filter((s) => s.kind === 'darkstone').flatMap((s) => [...s.position].filter((_, i) => i % 3 === 1)));
  near(top, 16, 0.5, 'top'); near(t.stand(...at), 16, 0.3, 'height for the game');
  assert.ok(t.surfaces.filter((s) => s.kind === 'darkstone').every((s) => s.index.length / 3 < 6000));
});

test('a green lump becomes a tree of leaves, a grey one stays', async () => {
  const lump = (cx: number, cz: number, x: number, z: number) => 10 - Math.hypot(x - cx, z - cz) * 0.8 + 0.4 * Math.sin(x * 5) * Math.sin(z * 5);
  const t = town((x, z) => (Math.hypot(x - 30, z - 30) < 4 ? { y: 5 + lump(30, 30, x, z), rgb: [80, 100, 50] } : Math.hypot(x - 60, z - 60) < 3 ? { y: 14, rgb: GREY } : { y: 5, rgb: GREY }), {}, [2, 2, 90, 90]);
  await trees(t.site, t.out);
  assert.ok(t.surfaces.some((s) => s.kind === 'wood')); assert.ok(t.surfaces.some((s) => s.kind === 'leaves' && s.index.length > 60));
  for (const s of t.surfaces) for (let i = 0; i < s.position.length; i += 3) assert.ok(Math.hypot(s.position[i] - 30, s.position[i + 2] - 30) < 7);
  assert.ok(t.cut(30, 30)![1] > 14); assert.equal(t.cut(60, 60), undefined);
});

test('the column stands on the ground with its tip where the photo has it', async () => {
  const t = town(() => ({ y: 5, rgb: GREY }), {}, [COLUMN.x - 20, COLUMN.z - 20, COLUMN.x + 20, COLUMN.z + 20]);
  await column(t.site, t.out);
  const ys = t.surfaces.flatMap((s) => [...s.position].filter((_, i) => i % 3 === 1));
  near(Math.min(...ys), 4.7, 0.15, 'foot'); near(Math.max(...ys), 5 + COLUMN.tip, 0.2, 'tip'); near(t.stand(COLUMN.x, COLUMN.z), 5 + COLUMN.tip, 0.15, 'tip for the game');
});
