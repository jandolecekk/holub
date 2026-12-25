import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { HeightField } from '../src/city/height-field.ts';
import { Cuts } from '../src/city/near/cut.ts';
import { LAYERS } from '../src/city/near/details.ts';
import { CELL, KINDS, VERSION, pack, toCut, unpack, type NearIndex, type Surface } from '../src/city/near/format.ts';
import { overlayHeights } from '../src/city/near/heights.ts';
import { LEAF_EDGE, leafLevels } from '../src/city/near/leaves.ts';
import type { CellSource } from '../src/city/near/loader.ts';
import { NearCity } from '../src/city/near/near-city.ts';
import { NO_CARD, prepare, shrink, type Prepared } from '../src/city/near/prepare.ts';
import { Skin } from '../src/life/skin.ts';

// Frames of a sixtieth of a second, however fast the test runs.
let clock = 1000;
performance.now = () => clock;

const quad = (kind: Surface['kind'], x: number, y: number, z: number, w: number, d: number, more: Partial<Surface> = {}): Surface => ({
  kind, position: Float32Array.of(x, y, z, x + w, y, z, x + w, y, z + d, x, y, z + d), normal: Float32Array.of(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0), index: Uint32Array.of(0, 2, 1, 0, 3, 2), ...more,
});
const ready = (column: number, row: number, surfaces: Surface[], first = [0, 0]): Prepared => prepare(unpack(pack({ column, row, surfaces, pages: [] }).buffer), [], first[0], first[1]);

/** A row of cells from 0 east, each a floor at y = 2, and a photo hidden from 0 to 6 m all over them. */
function town(count: number, floor: (column: number) => Surface = (c) => quad('cobble', c * CELL, 2, 0, CELL, CELL), broken: number[] = []) {
  const columns = (count * CELL) / 0.5, rows = CELL / 0.5, codes = new Uint16Array(columns * rows * 2);
  for (let i = 0; i < codes.length; i += 2) { codes[i] = toCut(0); codes[i + 1] = toCut(6); }
  const index: NearIndex = { version: VERSION, cells: Array.from({ length: count }, (_, column) => ({ column, row: 0, bytes: 1, low: 2, high: 2 })), cut: { x: 0, z: 0, step: 0.5, columns, rows }, heights: { column: 0, row: 0, columns: 1, rows: 1 } };
  const cuts = new Cuts(index, codes), asked: string[] = [], source: CellSource = {
    async cell(url, column, row) {
      const c = Number(url.split('_')[0]); asked.push(url);
      if (broken.includes(c)) throw new Error('HTTP 404');
      return ready(c, 0, [floor(c)], [column, row]);
    },
  };
  const near = new NearCity(index, cuts, source, '', new THREE.Texture()), camera = new THREE.PerspectiveCamera();
  const look = async (x: number, frames = 120) => { camera.position.set(x, 10, 24); camera.updateMatrixWorld(); for (let i = 0; i < frames; i++) { clock += 16; near.update(camera); if (i % 5 === 0) await new Promise((r) => setTimeout(r, 1)); } };
  const cells = () => { const found: THREE.Mesh[] = []; near.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.userData.casts !== undefined) found.push(o as THREE.Mesh); }); return found; };
  return { near, cuts, asked, look, cells };
}

test('stains find a packed cell as part of the city', async () => {
  const { near } = town(1), scene = new THREE.Scene();
  await near.warmUp(new THREE.Vector3(20, 10, 20));
  scene.add(near);
  assert.equal(near.userData.near, true, 'stains find the clean surfaces by this mark');
  const patch = new Skin(scene, new THREE.Object3D()).patch({ x: 20, y: 2.3, z: 20 } as never, new THREE.Vector3(0, -1, 0), 0.5);
  assert.ok(patch);
  assert.ok(Math.abs(patch.point.y - 2) < 0.001 && Math.abs(patch.point.x - 20) < 0.001);
  assert.ok(patch.normal.y > 0.999);
  // Small things such as one lamp count too.
  const lamp = town(1, () => quad('metal', 20, 2, 20, 0.4, 0.4)), other = new THREE.Scene();
  await lamp.near.warmUp(new THREE.Vector3(20, 10, 20)); other.add(lamp.near);
  assert.ok(new Skin(other, new THREE.Object3D()).patch({ x: 20.2, y: 2.3, z: 20.2 } as never, new THREE.Vector3(0, -1, 0), 0.5));
});

test('cells come behind the loading screen, fade out behind the pigeon and take the photo back', async () => {
  const { near, cuts, look, cells } = town(12), shares: number[] = [];
  await near.warmUp(new THREE.Vector3(10, 10, 24), (s) => shares.push(s));
  assert.equal(shares.at(-1), 1);
  assert.ok(near.stats.cells >= 5 && near.stats.cells < 12);
  assert.ok(cuts.hides(20, 3, 20) && !cuts.hides(20, 7, 20), 'the photo is hidden between the two heights only');
  assert.ok(!cuts.hides(11 * CELL + 5, 3, 20), 'far away the photo stays');
  await look(12 * CELL);
  assert.ok(!cuts.hides(20, 3, 20) && cuts.hides(11 * CELL + 5, 3, 20));
  assert.ok(cells().some((m) => !m.visible) && cells().some((m) => m.visible));
  for (const m of cells()) assert.equal(m.castShadow, m.visible);
});

test('the photo stays where a neighbour with surfaces over this cell is missing', async () => {
  // Every floor reaches 10 m into the next cell to the east.
  const wide = town(3, (c) => quad('cobble', c * CELL, 2, 0, CELL + 10, CELL), [0]);
  await wide.near.warmUp(new THREE.Vector3(70, 10, 24));
  assert.ok(!wide.cuts.hides(5, 3, 5), 'its own cell failed');
  assert.ok(!wide.cuts.hides(CELL + 5, 3, 5), 'the missing one may reach in here');
  assert.ok(wide.cuts.hides(CELL * 2 + 5, 3, 5));
});

test('a cell that never comes is asked for three times and the rest goes on', async () => {
  const { near, asked, look } = town(2, undefined, [1]);
  await near.warmUp(new THREE.Vector3(10, 10, 24));
  for (let i = 0; i < 6; i++) { clock += 5000; await look(10, 21); }
  assert.equal(asked.filter((u) => u.startsWith('1_')).length, 3);
  assert.equal(near.stats.failed, 1); assert.equal(near.stats.cells, 1);
});

test('far cells leave memory when it is full', async () => {
  const { near, look } = town(30);
  await near.warmUp(new THREE.Vector3(10, 10, 24));
  const before = near.stats.memory;
  near.memoryLimit = 1;
  await look(28 * CELL);
  assert.ok(near.stats.memory > 0 && near.stats.memory <= before * 2);
  assert.ok(near.stats.cells >= 5);
  await look(10);
  assert.ok(near.stats.cells >= 5, 'they come back');
});

test('one picture per frame goes to the graphics card and its cell waits for it', async () => {
  const { near, look, cells } = town(1), sent: THREE.Texture[] = [];
  const page = { width: 8, height: 8, data: new Uint8Array(256).fill(200) };
  (near as unknown as { source: CellSource }).source = { cell: async () => prepare(unpack(pack({ column: 0, row: 0, pages: [0, 1].map(() => ({ width: 8, height: 8, webp: Uint8Array.of(1) })), surfaces: [0, 1].map((p) => quad('plaster', 0, 2, 0, 40, 40, { page: p, uv: new Float32Array(8) })) }).buffer), [page, page], 0, 0) };
  near.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.onBeforeRender({ initTexture: (t: THREE.Texture) => sent.push(t) } as never, null as never, null as never, null as never, null as never, null as never); });
  await look(10, 1); await new Promise((r) => setTimeout(r, 5));
  assert.ok(cells().every((m) => !m.visible));
  await look(10, 1); assert.equal(sent.length, 1); assert.equal(near.stats.cells, 0);
  await look(10, 1); assert.equal(sent.length, 2); assert.equal(near.stats.cells, 1);
  const texture = sent[0] as THREE.DataTexture;
  assert.equal(texture.colorSpace, THREE.NoColorSpace); assert.equal(texture.mipmaps!.length, 4); assert.equal(texture.generateMipmaps, false);
});

test('tiles away from the near city are left alone', () => {
  const { cuts } = town(2), box = (x: number, y: number, z: number) => cuts.touches(new THREE.Vector3(x - 5, y - 5, z - 5), new THREE.Vector3(x + 5, y + 5, z + 5));
  assert.ok(box(20, 5, 20)); assert.ok(!box(20, 40, 20)); assert.ok(!box(-50, 5, 20)); assert.ok(!box(20, 5, 80));
});

test('a window is lit as a whole, a leaf card knows its corners', () => {
  const p = ready(3, 1, [quad('glass', 150, 2, 50, 0.5, 0.5), quad('glass', 150.6, 2, 50, 0.5, 0.5), quad('glass', 160, 2, 50, 0.5, 0.5), quad('leaves', 170, 3, 60, 1, 1), { ...quad('leaves', 172, 3, 60, 1, 1), index: Uint32Array.of(0, 2, 1) }], [1, 0]);
  const of = (point: number) => p.kind[point * 4 + 3], start = (kind: string, nth: number) => { const all = [...Array(p.kind.length / 4).keys()].filter((i) => KINDS[p.kind[i * 4]] === kind); return all[nth * 4]; };
  assert.deepEqual([p.kind[1], p.kind[2]], [2, 1], 'place in the map of shown cells');
  assert.equal(of(start('glass', 0)), of(start('glass', 1)), 'two panes with a bar between them');
  assert.notEqual(of(start('glass', 0)), of(start('glass', 2)));
  const card = start('leaves', 0);
  assert.deepEqual([0, 1, 2, 3].map((i) => of(card + i) % 4).sort(), [0, 1, 2, 3]);
  assert.equal(Math.abs((of(card) % 4) - (of(card + 2) % 4)), 2, 'corners across lie opposite each other');
  assert.equal(of(start('leaves', 1)), NO_CARD);
});

test('smaller pictures keep the light of the large one', () => {
  const data = new Uint8Array(16 * 16 * 4); for (let i = 0; i < data.length; i += 4) data.fill((i / 4 + Math.floor(i / 64)) % 2 ? 255 : 0, i, i + 3);
  const levels = shrink({ width: 16, height: 16, data });
  assert.deepEqual(levels.map((l) => l.width), [16, 8, 4, 2, 1]);
  assert.equal(levels[1].data[0], 188); // half the light, not half the byte
  assert.equal(shrink({ width: 1024, height: 512, data: new Uint8Array(1024 * 512 * 4) }).length, 6);
});

test('crowns keep their leaves in the distance', () => {
  const share = leafLevels().map(({ data }) => { let n = 0; for (let i = 1; i < data.length; i += 4) if (data[i] >= LEAF_EDGE * 255) n++; return n / (data.length / 4); });
  assert.ok(share[0] > 0.25 && share[0] < 0.8, `${share[0]}`);
  for (const s of share.slice(1, 6)) assert.ok(Math.abs(s - share[0]) < 0.08, share.map((v) => v.toFixed(2)).join(' '));
});

test('detail layers are all there and light to load', () => {
  const bytes = LAYERS.map((name) => statSync(new URL(`../public/data/near/detail/${name}.webp`, import.meta.url)).size);
  assert.ok(bytes.reduce((a, b) => a + b) < 3e6);
});

test('new heights are stood on, and one still flies under a new bridge deck', () => {
  const read = (file: string) => { const b = readFileSync(new URL(`../public/data/${file}`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; };
  const info = JSON.parse(readFileSync(new URL('../public/data/city.json', import.meta.url), 'utf8')), { width, depth } = info, height = (v: number) => info.yMin + (v / 65535) * (info.yMax - info.yMin) - 184;
  const data = read('bridges.bin'), [n, count] = new Uint32Array(data, 0, 2), packed = new Uint16Array(data, 8 + count * 4, n * 3);
  const bridges = Float32Array.from(packed, (v, i) => (i % 3 === 0 ? (v / 65535 - 0.5) * width : i % 3 === 1 ? height(v) : (v / 65535 - 0.5) * depth));
  const make = (over: boolean) => {
    const heights = new HeightField(width, depth, info.terrain.nx, info.terrain.nz, Float32Array.from(new Uint16Array(read('terrain.bin')), height)), tops = new Uint16Array(new Uint8Array(gunzipSync(new Uint8Array(read('photo/heights.bin.gz')))).buffer);
    heights.addBridges(bridges, new Uint32Array(data, 8, count));
    // A new deck at 13.25 m in a square of 6 m around the middle of Charles Bridge; the first row is left as it was.
    const at = { column: Math.floor(-62 + width / 2) - 3, row: Math.floor(23.3 + depth / 2) - 3, columns: 6, rows: 6 };
    if (over) overlayHeights(tops, Math.ceil(width), at, Uint16Array.from({ length: 36 }, (_, i) => (i < 6 ? 0 : toCut(13.25))));
    heights.setPhoto(tops);
    return heights;
  }, before = make(false), after = make(true), x = -62, z = 23.3;
  assert.ok(before.deck(x, z) > -Infinity, 'this spot is on the bridge');
  assert.equal(after.surface(x, z), 13.25); assert.equal(after.deck(x, z), 13.25);
  assert.ok(after.surface(x, z, 3) < 5, 'under the deck the river counts');
  assert.equal(after.surface(x, z - 2.6), before.surface(x, z - 2.6), '0 keeps the height of the photo');
  assert.equal(after.surface(x + 8, z), before.surface(x + 8, z));
});
