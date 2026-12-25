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
  const file = await readFile(new URL('11_-3.near', url)), cell = unpack(file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer);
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
