import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { Cuts } from '../src/city/near/cut.ts';
import { CELL, VERSION, pack, unpack, type NearIndex } from '../src/city/near/format.ts';
import { NearCity } from '../src/city/near/near-city.ts';
import { prepare, type Prepared } from '../src/city/near/prepare.ts';
import { Dropped, Queue } from '../src/city/near/queue.ts';

// A clock of its own: what takes a second and a half here takes no time to test.
let clock = 1000, timers: { at: number; go: () => void }[] = [];
performance.now = () => clock;
const wait = (ms: number, signal?: AbortSignal) => new Promise<void>((go, fail) => { timers.push({ at: clock + ms, go }); signal?.addEventListener('abort', () => fail(new Error('aborted'))); });
const pass = async (ms: number) => { clock += ms; const due = timers.filter((t) => t.at <= clock).sort((a, b) => a.at - b.at); timers = timers.filter((t) => t.at > clock); for (const t of due) t.go(); await new Promise((r) => setImmediate(r)); };

test('the most urgent cell overtakes everything that has not begun', async () => {
  const begun: string[] = [], loads: string[] = [], ranks: Record<string, number> = { a: 1, b: 2, c: 3, d: 4 };
  const queue = new Queue<string, string>(2, async (url, signal) => { loads.push(url); await wait(10, signal); return url; }, async (_worker, url) => { begun.push(url); await wait(1000); return url; });
  const ask = (url: string) => queue.cell(url, 0, 0, () => ranks[url]);
  const first = ['a', 'b', 'c', 'd'].map(ask);
  await pass(10); await pass(10);
  assert.deepEqual(begun, ['a', 'b'], 'one cell per worker, the others wait here');
  ranks.near = 0; const near = ask('near'); await pass(10);
  ranks.d = 2.5; ranks.c = Infinity; first[2].catch(() => {}); // the pigeon has turned away from c
  await pass(1000); await pass(1000);
  assert.deepEqual(begun, ['a', 'b', 'near', 'd']);
  await assert.rejects(first[2], Dropped);
  await pass(1000); assert.equal(await near, 'near');
});

test('a late cell close by is prepared the quick way, one behind the loading screen is not', async () => {
  const how: Record<string, boolean> = {}, start = clock;
  const queue = new Queue<string, string>(1, async (url) => url, async (_w, url, _c, _r, hurry) => { how[url] = hurry; await wait(600); return url; });
  const late = () => clock - start > 500, all = [queue.cell('first', 0, 0, () => 0, late), queue.cell('close', 0, 0, () => 1, late), queue.cell('opening', 0, 0, () => 2)];
  await pass(0); // the first one begins at once
  for (let i = 0; i < 4; i++) await pass(600);
  await Promise.all(all);
  assert.deepEqual(how, { first: false, close: true, opening: false });
});

test('a worker takes the next cell while the pictures of the last one are on their way', async () => {
  const begun: string[] = [];
  const queue = new Queue<string, string>(1, async (url) => url, async (_w, url, _c, _r, _hurry, rest) => { begun.push(url); if (url === 'slow') { rest(); await wait(5000); } return url; });
  const slow = queue.cell('slow', 0, 0, () => 0), next = queue.cell('next', 0, 0, () => 1);
  assert.equal(await next, 'next'); assert.deepEqual(begun, ['slow', 'next']);
  await pass(5000); assert.equal(await slow, 'slow');
  assert.equal(await queue.cell('last', 0, 0, () => 0), 'last');
});

test('an urgent download takes the place of the least urgent one', async () => {
  const loads: string[] = [], ranks: Record<string, number> = {};
  const queue = new Queue<string, string>(1, async (url, signal) => { loads.push(url); await wait(100, signal); return url; }, async (_w, url) => url);
  const all = Array.from({ length: 8 }, (_, i) => { ranks[`c${i}`] = 10 + i; return queue.cell(`c${i}`, 0, 0, () => ranks[`c${i}`]); });
  assert.equal(loads.length, 6);
  ranks.near = 0; const near = queue.cell('near', 0, 0, () => 0);
  assert.equal(loads[6], 'near');
  for (let i = 0; i < 6; i++) await pass(100);
  assert.deepEqual([await near, ...(await Promise.all(all))], ['near', 'c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'], 'the interrupted one is fetched again');
});

test('cells that wait for their pictures are spread over all workers', async () => {
  const hands = [0, 0, 0, 0];
  const queue = new Queue<string, string>(4, async (url) => url, async (worker, url, _c, _r, _hurry, rest) => { hands[worker]++; rest(); await wait(500); return url; });
  const all = Array.from({ length: 8 }, (_, i) => queue.cell(`c${i}`, 0, 0, () => i));
  await pass(0); assert.deepEqual(hands, [2, 2, 2, 2]);
  await pass(500); await Promise.all(all);
});

test('a worker that fails is free for the next cell', async () => {
  const queue = new Queue<string, string>(1, async (url) => url, async (_w, url) => { if (url === 'bad') throw new Error('broken'); return url; });
  const bad = queue.cell('bad', 0, 0, () => 0), good = queue.cell('good', 0, 0, () => 1);
  await assert.rejects(bad, /broken/); assert.equal(await good, 'good');
});

test('at 35 m/s two slow workers, 1.5 s per cell, keep a street of cells ahead of the pigeon', async () => {
  const count = 40, index: NearIndex = { version: VERSION, cells: Array.from({ length: count }, (_, column) => ({ column, row: 0, bytes: 1, low: 2, high: 3 })), cut: { x: 0, z: 0, step: 0.5, columns: 96 * count, rows: 96 }, heights: { column: 0, row: 0, columns: 1, rows: 1 } };
  const cell = (c: number): Prepared => { const x = c * CELL; return prepare(unpack(pack({ column: c, row: 0, pages: [], surfaces: [{ kind: 'metal', position: Float32Array.of(x, 2, 0, x + 40, 2, 0, x, 2, 40), normal: Float32Array.of(0, 1, 0, 0, 1, 0, 0, 1, 0), index: Uint32Array.of(0, 1, 2) }] }).buffer), [], 0, 0); };
  let slow = false;
  const queue = new Queue<number, Prepared>(2, async (url, signal) => { await wait(100, signal); return Number(url.split('_')[0]); }, async (_w, c) => { await wait(1500); return cell(c); });
  const near = new NearCity(index, new Cuts(index, new Uint16Array(96 * count * 96 * 2)), { cell: (url, c, r, rank) => (slow ? queue.cell(url, c, r, rank) : Promise.resolve(cell(Number(url.split('_')[0])))) }, '', new THREE.Texture()), camera = new THREE.PerspectiveCamera();
  await near.warmUp(new THREE.Vector3(10, 10, 24)); near.eager = false; slow = true;
  near.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.onBeforeRender({ initTexture() {} } as never, null as never, null as never, null as never, null as never, null as never); });
  camera.rotation.y = -Math.PI / 2; let nearest = Infinity;
  const order = (near as unknown as { order: { away: number; show: number }[] }).order;
  for (let x = 10; x < 34 * CELL; x += 35 / 60) { camera.position.set(x, 10, 24); camera.updateMatrixWorld(); await pass(1000 / 60); near.update(camera); for (const e of order) if (!e.show) nearest = Math.min(nearest, e.away); }
  assert.ok(nearest > 120, `a cell was still missing at ${nearest.toFixed(0)} m, ${((120 - nearest) / 35).toFixed(1)} s behind`);
});
