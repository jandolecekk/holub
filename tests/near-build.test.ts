import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { toCut, unpack, type NearIndex, type Surface } from '../src/city/near/format.ts';

// The tools of the script are installed on their own: npm install --prefix scripts/near
const skip = existsSync(new URL('../scripts/near/node_modules/sharp', import.meta.url)) ? false : 'tools of scripts/near are not installed';
const core = async () => ({ ...(await import('../scripts/near/out.ts')), ...(await import('../scripts/near/site.ts')) });
const site = { places: ['square'], info: { width: 2107.07, depth: 1558.47 }, tops: new Uint16Array(2108 * 1559).fill(6000) } as never;
const wall = (x: number): Omit<Surface, 'page'> => ({ kind: 'plaster', position: Float32Array.of(x, 8, -100, x + 4, 8, -100, x + 4, 14, -100, x, 14, -100), normal: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1), index: Uint32Array.of(0, 1, 2, 0, 2, 3), uv: Float32Array.of(0, 1, 1, 1, 1, 0, 0, 0) });
const plain = (w: number, h: number, v: number) => ({ w, h, rgb: new Uint8Array(w * h * 3).fill(v) });

test('surfaces, pictures, cuts and heights come back from the written files', { skip }, async () => {
  const { Collector } = await core(), out = new Collector(site), patch = plain(100, 60, 200), folder = await mkdtemp(join(tmpdir(), 'near-')), url = pathToFileURL(`${folder}/`);
  out.add(wall(545), patch); out.add(wall(550), patch); out.add(wall(560), plain(300, 50, 40)); out.add({ ...wall(480), uv: undefined });
  out.cut(545.2, -100.2, 7, 9); out.cut(545.4, -100.4, 8, 15); out.stand(545.5, -99.5, 14);
  const { sizes } = await out.write(url), index: NearIndex = JSON.parse(await readFile(new URL('near.json', url), 'utf8'));
  assert.deepEqual(index.cells.map((c) => [c.column, c.row]), [[10, -3], [11, -3]]);
  assert.equal(sizes[1].triangles, 6);
  const file = gunzipSync(await readFile(new URL('11_-3.near', url))), cell = unpack(file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer);
  assert.equal(cell.pages.length, 1);
  // Both walls with the same picture read the same place on the page.
  const spots = [0, 1, 2].map((n) => [...cell.uv.slice(n * 8, n * 8 + 8)].join()); assert.equal(new Set(spots).size, 2);
  const read = async (name: string) => { const b = gunzipSync(await readFile(new URL(name, url))); return new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
  const cuts = await read('cut.bin.gz'), { cut, heights } = index, i = (Math.floor((-100.2 - cut.z) / cut.step) * cut.columns + Math.floor((545.2 - cut.x) / cut.step)) * 2;
  assert.deepEqual([cuts[i], cuts[i + 1], cuts[i + 2] >= cuts[i + 3]], [toCut(7), toCut(15), true]);
  const tops = await read('heights.bin.gz'), at = (Math.floor(-99.5 + 1558.47 / 2) - heights.row) * heights.columns + Math.floor(545.5 + 2107.07 / 2) - heights.column;
  assert.deepEqual([tops[at], tops[at + 1]], [toCut(14), 6000]);
  await rm(folder, { recursive: true });
});
test('a builder that hands over lists of different length is stopped', { skip }, async () => {
  const { Collector } = await core(), out = new Collector(site); out.by = 'trial';
  assert.throws(() => out.add({ ...wall(545), uv: Float32Array.of(0, 1) }, plain(4, 4, 0)), /trial: lists/);
  assert.throws(() => out.add(wall(545), plain(2000, 4, 0)), /does not fit/);
});
test('the places cover the square, the whole bridge and the banks beside its towers, not the rest', { skip }, async () => {
  const { BRIDGE, PLACES } = await core();
  assert.ok(PLACES.square.edge(541, -96) < 0 && PLACES.square.edge(300, 0) > 0);
  for (const [x, z] of BRIDGE) assert.ok(PLACES.bridge.edge(x, z) <= -60);
  assert.ok(PLACES.bridge.edge(20, 0) < 0 && PLACES.bridge.edge(-250, 80) > 0);
});

test('a wall with windows and an arch has no gaps and the right area', { skip }, async () => {
  const { Mesh, archLine, fillWall, straight } = await import('../scripts/near/solid.ts'), mesh = new Mesh('plaster'), points: [number, number][] = [], ids = new Map<string, number>();
  const place = (u: number, v: number) => { const key = `${u},${v}`; let i = ids.get(key); if (i === undefined) { ids.set(key, i = mesh.point([u, v, 0], [0, 0, 1], [1, 1, 1])); points[i] = [u, v]; } return i; };
  const arch = archLine(6, 9, 2, 3.5, 10);
  fillWall(mesh, 0, 10, 0, [0, 8, 4, 8, 5, 11, 6, 8, 10, 8], [{ low: 5, top: straight(1, 2, 7) }, { low: 5, top: straight(3, 4, 7) }, { low: 0, top: arch }], place);
  const parts: { index: Uint32Array }[] = []; mesh.hand({ add: (s) => { parts.push(s); }, cut() {}, stand() {} });
  const { index } = parts[0], edges = new Map<string, number>(); let area = 0, hole = 0;
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [points[index[t]], points[index[t + 1]], points[index[t + 2]]]; area += ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
    for (let k = 0; k < 3; k++) { const p = index[t + k], q = index[t + ((k + 1) % 3)], key = p < q ? `${p},${q}` : `${q},${p}`; edges.set(key, (edges.get(key) ?? 0) + 1); }
  }
  for (let i = 2; i < arch.length; i += 2) hole += ((arch[i] - arch[i - 2]) * (arch[i + 1] + arch[i - 1])) / 2;
  assert.ok(Math.abs(area - (80 + 3 - 4 - hole)) < 0.01, `area ${area}`);
  // Edges used once lie on the outline or on a hole, never in the middle of the wall.
  for (const [key, uses] of edges) {
    if (uses === 2) continue;
    const [p, q] = key.split(',').map((i) => points[+i]), u = (p[0] + q[0]) / 2, v = (p[1] + q[1]) / 2, border = u === 0 || u === 10 || v === 0 || v >= 7.99, window_ = v >= 5 && v <= 7 && u >= 1 && u <= 4, door = u >= 6 && u <= 9 && v <= 3.6;
    assert.ok(uses === 1 && (border || window_ || door), `open edge at ${u}, ${v}`);
  }
});
test('windows are found in rows, a single dark spot is not one', { skip }, async () => {
  const { findWindows } = await import('../scripts/near/windows.ts'), w = 150, h = 120, light = new Float32Array(w * h).fill(0.6), known = new Uint8Array(w * h).fill(1);
  const dark = (x: number, y: number) => { for (let j = 0; j < 18; j++) for (let i = 0; i < 11; i++) light[(y + j) * w + x + i] = 0.2; };
  for (const x of [20, 55, 90]) for (const y of [30, 75]) dark(x, y);
  dark(130, 52);
  const found = findWindows({ w, h, texel: 0.1, light, known });
  assert.equal(found.length, 6);
  assert.ok(found.every((o) => Math.abs(o.u1 - o.u0 - 1.1) < 0.15 && Math.abs(o.v1 - o.v0 - 1.8) < 0.15 && o.arch === 0));
});
test('shade loses its blue and comes up, dark stone stays dark', { skip }, async () => {
  const { luma, plain } = await import('../scripts/near/colour.ts'), north: [number, number, number] = [0, 0, -1], south: [number, number, number] = [0.5, 0, 0.866];
  const shade = plain([0.09, 0.115, 0.17], north), sun = plain([0.55, 0.52, 0.45], south), stone = plain([0.006, 0.009, 0.018], north);
  assert.ok(shade[2] < shade[0] * 1.1 && luma(shade) > 0.13 && luma(sun) > 0.13 && luma(sun) < 0.32);
  assert.ok(luma(stone) < 0.06);
});
