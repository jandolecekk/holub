import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { HeightField } from '../src/city/height-field.ts';
import { packTrue } from '../src/city/near/blocks.ts';
import { Cuts } from '../src/city/near/cut.ts';
import { LAYERS, LOOKS } from '../src/city/near/details.ts';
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

/** The graphics card, once the first frame was drawn. */
const draw = (near: NearCity, initTexture: (t: THREE.Texture) => void = () => {}) => near.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.onBeforeRender({ initTexture } as never, null as never, null as never, null as never, null as never, null as never); });
const partly = (near: NearCity) => near.index.cells.map(({ column, row }) => ({ column, show: (near.cuts.own.image.data as Uint8Array)[(row - near.cuts.showRow) * near.cuts.showColumns + column - near.cuts.showColumn] / 255 }));

test('after a jump what is loaded is there at once, and what is late comes alone and quickly', async () => {
  const { near, look } = town(30), late = town(30);
  for (const t of [near, late.near]) { await t.warmUp(new THREE.Vector3(10, 10, 24)); draw(t); }
  await look(10, 200); await look(25 * CELL, 300); // the whole row is loaded by now
  await look(10, 1);
  const now = partly(near), gone = now.filter((c) => c.column > 20);
  assert.ok(now.slice(0, 3).every((c) => c.show === 1) && gone.every((c) => c.show === 0), JSON.stringify(now));
  late.near.eager = false; await late.look(10, 3);
  // Far from anything loaded: the cells come one after the other, the nearest first.
  let most = 0, first = -1;
  for (let i = 0; i < 160; i++) { await late.look(25 * CELL + 10, 1); await new Promise((r) => setTimeout(r)); const fading = partly(late.near).filter((c) => c.show > 0 && c.show < 1 && Math.abs(c.column - 25) * CELL < 100); most = Math.max(most, fading.length); if (first < 0 && fading.length) first = fading[0].column; }
  assert.equal(most, 1); assert.equal(first, 25);
  assert.ok(partly(late.near).filter((c) => Math.abs(c.column - 25) < 3).every((c) => c.show === 1));
});

for (const speed of [15, 35]) test(`at ${speed} m/s every cell is there before it is near, even when it takes 0.8 s to load`, async () => {
  const { near } = town(30), camera = new THREE.PerspectiveCamera(), late: { due: number; go: () => void }[] = [];
  const own = (near as unknown as { source: CellSource }).source;
  await near.warmUp(new THREE.Vector3(10, 10, 24)); draw(near); near.eager = false;
  (near as unknown as { source: CellSource }).source = { cell: async (...asked) => { await new Promise<void>((go) => late.push({ due: clock + 800, go })); return own.cell(...asked); } };
  let nearest = Infinity;
  // Seven cells are here from the start; twenty give the flight enough new ones.
  for (let x = 10; x < 20 * CELL; x += speed * 0.016) {
    clock += 16; camera.position.set(x, 10, 24); camera.rotation.y = -Math.PI / 2; camera.updateMatrixWorld(); near.update(camera);
    // The clock is not the real one. The test only has to let go of the processor when a cell arrives.
    const due = late.filter((l) => l.due <= clock);
    if (due.length) { late.splice(0, late.length, ...late.filter((l) => l.due > clock)); for (const l of due) l.go(); await new Promise((r) => setImmediate(r)); }
    for (const { column, show } of partly(near)) if (show < 1 && column * CELL > x) nearest = Math.min(nearest, column * CELL - x);
  }
  assert.ok(nearest > 150, `a cell was not finished at ${nearest.toFixed(0)} m`);
});

test('one picture per frame goes to the graphics card and its cell waits for it', async () => {
  const { near, look, cells } = town(1), sent: THREE.Texture[] = [];
  draw(near, (t) => sent.push(t)); (near as unknown as { opening: boolean }).opening = false; await look(10, 1); clock += 1100;
  for (const e of (near as unknown as { order: { state: string }[] }).order) e.state = 'away';
  const page = { width: 8, height: 8, data: new Uint8Array(256).fill(200) };
  (near as unknown as { source: CellSource }).source = { cell: async () => prepare(unpack(pack({ column: 0, row: 0, pages: [0, 1].map(() => ({ width: 8, height: 8, webp: Uint8Array.of(1) })), surfaces: [0, 1].map((p) => quad('plaster', 0, 2, 0, 40, 40, { page: p, uv: new Float32Array(8) })) }).buffer), [page, page], 0, 0) };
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

test('packed pictures are an eighth of the size in every size', () => {
  const page = { width: 1004, height: 716, data: new Uint8Array(1004 * 716 * 4).fill(120) }, file = () => unpack(pack({ column: 0, row: 0, pages: [{ width: 1004, height: 716, webp: Uint8Array.of(1) }], surfaces: [quad('plaster', 0, 0, 0, 9, 9, { page: 0, uv: new Float32Array(8) })] }).buffer);
  const [levels] = prepare(file(), [page], 0, 0, true).pages;
  for (const { width, height, data } of levels) assert.equal(data.length, Math.ceil(width / 4) * Math.ceil(height / 4) * 8);
  assert.deepEqual([levels[1].width, levels[1].height, levels.length], [502, 358, 6]);
});

test('packed paving keeps its colour, and black stays black', () => {
  // Dark and almost even, as between two setts of the photographed ground: the worst case for 5 and 6 bits.
  const side = 64, data = new Uint8Array(side * side * 4).fill(255), tone = (x: number, y: number) => [74 + x / 9 + (y % 3), 68 + x / 10 + (y % 3), 60 + y / 11 + (x % 2)];
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) data.set(y < 4 ? [0, 0, 0] : tone(x, y).map(Math.round), (y * side + x) * 4);
  const blocks = new Uint32Array(packTrue(data, side, side).buffer), ends = (v: number) => [((v >> 11) * 527 + 23) >> 6, (((v >> 5) & 63) * 259 + 33) >> 6, ((v & 31) * 527 + 23) >> 6];
  let worst = 0, sum = 0;
  for (let i = 16; i < 256; i++) {
    const p = blocks[i * 2] & 65535, q = blocks[i * 2] >>> 16, a = ends(p), b = ends(q), mix = p > q ? [0, 1, 1 / 3, 2 / 3] : [0, 1, 0.5, NaN], off = [0, 0, 0];
    for (let k = 0; k < 16; k++) { const w = mix[(blocks[i * 2 + 1] >>> (k * 2)) & 3], from = ((Math.floor(i / 16) * 4 + (k >> 2)) * side + (i % 16) * 4 + (k & 3)) * 4; for (let c = 0; c < 3; c++) off[c] += (a[c] + (b[c] - a[c]) * w - data[from + c]) / 16; }
    const shift = Math.hypot(off[0] - off[1], off[2] - off[1]); worst = Math.max(worst, shift); sum += shift / 240;
  }
  assert.ok(sum < 1.2 && worst < 4, `mean ${sum.toFixed(2)}, worst ${worst.toFixed(2)}`);
  for (let i = 0; i < 16; i++) assert.deepEqual([blocks[i * 2], blocks[i * 2 + 1]], [0, 0xffffffff]);
});

test('a shop is open or closed as a whole and knows its height', () => {
  // Three windows a metre apart and one far off, each 3 m high.
  const window = (x: number): Surface => ({ kind: 'shopglass', position: Float32Array.of(x, 1, 5, x + 2, 1, 5, x + 2, 4, 5, x, 4, 5), normal: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1), index: Uint32Array.of(0, 1, 2, 0, 2, 3) });
  const p = ready(0, 0, [window(2), window(5), window(8), window(20)]), of = (i: number) => p.kind[i * 4 + 3];
  assert.deepEqual(KINDS.slice(11), ['glass', 'leaves', 'shopglass', 'lamp'], 'new ones at the end, or old files change their meaning');
  assert.ok([4, 8].every((i) => of(i) === of(0)) && of(12) !== of(0));
  assert.deepEqual([0, 2, 9, 11].map((i) => p.uv[i * 2 + 1]), [0, 65535, 0, 65535]);
  let open = 0; for (let i = 0; i < 400; i++) { const one = ready(0, 0, [window((i % 20) * 2.1), { ...quad('metal', 0, i / 10, 0, 40, 40) }]); if (one.kind[[...Array(8).keys()].find((k) => KINDS[one.kind[k * 4]] === 'shopglass')! * 4 + 3] < 153) open++; }
  assert.ok(open > 180 && open < 300, `${open} of 400 open`);
});

test('a street lamp is always lit, mirrors nothing and shows no goods', () => {
  assert.ok(LOOKS.lamp.lit! > 0.38 && LOOKS.lamp.lit! < 0.6, 'as bright as an open shop');
  assert.equal(LOOKS.lamp.mirror, 0);
  for (const [kind, look] of Object.entries(LOOKS)) if (kind !== 'lamp') assert.equal(look.lit, undefined, `${kind} is not lit by itself`);
  // From 1 up the fourth number stands for an open shop with goods, see material.ts.
  assert.ok((LOOKS.lamp.until ?? 0.04) < 0.99);
  // Every lamp gets the same, wherever it stands: no number of its own that could switch it off.
  const p = ready(0, 0, [3, 9, 20, 31].map((x) => quad('lamp', x, 4, 7, 0.2, 0.2)));
  assert.deepEqual([0, 4, 8, 12].map((i) => [KINDS[p.kind[i * 4]], p.kind[i * 4 + 3]]), Array(4).fill(['lamp', 0]));
});

test('only paving is packed with care, in every size of the page', () => {
  const page = { width: 260, height: 132, data: new Uint8Array(260 * 132 * 4) };
  for (let i = 0; i < page.data.length; i += 4) page.data.set([75 + (i % 7), 69 + (i % 5), 61 + (i % 3), 255], i);
  const cell = (kind: Surface['kind']) => prepare(unpack(pack({ column: 0, row: 0, pages: [{ width: 260, height: 132, webp: Uint8Array.of(1) }], surfaces: [quad(kind, 0, 0, 0, 9, 9, { page: 0, uv: Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1) })] }).buffer), [{ ...page, data: page.data.slice() }], 0, 0, true).pages[0];
  const paving = cell('cobble'), wall = cell('plaster');
  paving.forEach((level, i) => { assert.equal(level.data.length, wall[i].data.length); assert.notDeepEqual(level.data, wall[i].data, `size ${i}`); });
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

test('a cell reaches only as far as its surfaces, however coarse the scale of its numbers', () => {
  const wall: Surface = { kind: 'plaster', position: Float32Array.of(3, 0, 5, 40, 0, 5, 40, 12, 44), normal: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1), index: Uint32Array.of(0, 1, 2) };
  const { reach, size } = prepare(unpack(pack({ column: 0, row: 0, surfaces: [wall], pages: [] }).buffer), [], 0, 0);
  [3, 40, 5, 44].forEach((wanted, i) => assert.ok(Math.abs(reach[i] - wanted) < 0.01, `${reach}`));
  assert.ok(size[0] > 100, 'the scale is the same for every cell');
});
