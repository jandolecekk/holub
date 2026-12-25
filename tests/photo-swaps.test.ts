import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { PhotoMesh } from '../src/city/photo/photo-mesh.ts';
import type { Bundle } from '../src/city/photo/tree.ts';

const SIDE = 400, DEPTH = 13;
/** One square of 400 m on level 10 and all finer ones on it down to level 13; above it a plain chain. */
function town() {
  const nodes: Bundle['nodes'] = {}, limit = (pixels: number) => (pixels ** 2 * Math.PI) / 4;
  let next = 10;
  for (let i = 0; i < 10; i++) nodes[i] = [[SIDE / 2, SIDE / 2, 0], [SIDE / 2, SIDE / 2, 1], limit(1), null, null, [i + 1]];
  const add = (index: number, depth: number, c: number, r: number) => {
    const side = SIDE / 2 ** (depth - 10), children = depth < DEPTH ? [0, 1, 2, 3].map(() => ++next) : [];
    nodes[index] = [[(c + 0.5) * side, (r + 0.5) * side, 0], [side / 2, side / 2, 1], limit(500), index, index, children];
    children.forEach((child, k) => add(child, depth + 1, c * 2 + (k & 1), r * 2 + (k >> 1)));
  };
  add(10, 10, 0, 0);
  return { perPage: 64, bundled: [], nodes, grid: { angle: 0, u: 0, v: 0, side: SIDE } } satisfies Bundle;
}

/** Runs the city without a browser: `wait` milliseconds until a tile is here, `frame` milliseconds per frame. */
function fly(wait: (index: number, now: number) => number, frame = 16) {
  let now = 1000;
  const clock = performance.now, arrivals: { at: number; go: () => void }[] = [];
  Object.assign(globalThis, { innerWidth: 1000, innerHeight: 1000, devicePixelRatio: 1 });
  performance.now = () => now;
  const arrive = <T>(index: number, thing: T) => new Promise<T>((resolve) => { arrivals.push({ at: now + wait(index, now), go: () => { loader.heard = now; resolve(thing); } }); });
  const loader: PhotoMesh['loader'] = { bytes: 0, requests: 0, heard: 0, packed: true, calm() {}, geometry: (tile) => arrive(tile.index, new THREE.PlaneGeometry()), texture: (tile) => arrive(tile.index, { texture: new THREE.Texture(), bytes: 1000 }) };
  const looks = new Map<number, Uint32Array>(), photo = new PhotoMesh(
    { url: '', bundleUrl: '', bundle: town(), center: { x: 0, y: 0 }, scale: 1, datum: 0 },
    {
      materials: { whole: new THREE.Material(), cut: new THREE.Material(), carved: new THREE.Material() }, begin() {}, carve() {},
      look(tile) { const cells = new Uint32Array(64); looks.set(tile.index, cells); return { cells, wet: false, carve() {}, open: () => false, dress() {} }; },
    },
    loader,
  );
  const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 5000);
  const step = async (x: number, y: number, z: number) => {
    now += frame;
    for (const a of arrivals.splice(0)) if (a.at <= now) a.go(); else arrivals.push(a);
    for (let i = 0; i < 8; i++) await Promise.resolve();
    camera.position.set(x, y, z); camera.lookAt(x, 0, z - 0.01); camera.updateMatrixWorld();
    photo.update(camera);
    for (const mesh of photo.children) if (mesh.visible) mesh.onBeforeRender(null as never, null as never, camera, null as never, null as never, null as never);
  };
  /** For a spot of ground: shares of the dots that come in and go out, and how many tiles draw all of it. */
  const at = (x: number, z: number) => {
    const found = { whole: 0, comes: [] as number[], goes: [] as number[] };
    for (const [entry] of (photo as unknown as { masks: Map<{ tile: { index: number; depth: number; column: number; row: number } }, unknown> }).masks) {
      const { index, depth, column, row } = entry.tile, side = SIDE / 2 ** (depth - 10), c = Math.floor((x / side - column) * 16), r = Math.floor((-z / side - row) * 16);
      if (c < 0 || r < 0 || c > 15 || r > 15) continue;
      const state = new Uint8Array(looks.get(index)!.buffer)[r * 16 + c];
      if (state === 255) found.whole++; else if (state > 100) found.goes.push(state - 100); else if (state > 0) found.comes.push(state);
    }
    return found;
  };
  const seen = (x: number, z: number) => { const p = new THREE.Vector3(x, 0, z).project(camera); return Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && p.z < 1; };
  return { photo, step, at, seen, end: () => { performance.now = clock; } };
}

test('no spot is ever left empty while tiles load, change places and fade', async () => {
  const city = fly((index) => 40 + ((index * 97) % 900));
  let fades = 0, checked = 0;
  const covered = new Set<number>();
  for (let i = 0; i < 700; i++) {
    const t = i / 700;
    await city.step(200 + 60 * Math.sin(t * 9), 260 - 230 * Math.sin(t * Math.PI), -200 + 60 * Math.cos(t * 7));
    for (const [x, z] of [[190, -190], [210, -230], [233, -181], [160, -207]]) {
      // Tiles out of the picture are not drawn, and nothing is there before the first tile has come.
      if (!city.seen(x, z)) continue;
      const { whole, comes, goes } = city.at(x, z);
      if (whole) covered.add(x);
      if (!covered.has(x)) continue;
      checked++;
      // Either somebody draws all of it, or what goes out leaves no more dots than what comes in fills.
      assert.ok(whole > 0 || (comes.length > 0 && goes.length > 0 && Math.max(...comes) >= Math.min(...goes)), `frame ${i} at ${x}, ${z}: ${JSON.stringify({ whole, comes, goes })}`);
      fades += goes.length;
    }
  }
  city.end();
  assert.ok(checked > 800, `spots were in view (${checked})`); assert.ok(fades > 50, `levels really faded (${fades})`);
});
test('at rest every spot is drawn by exactly one tile', async () => {
  const city = fly(() => 20);
  for (let i = 0; i < 200; i++) await city.step(200, 120, -200);
  for (const [x, z] of [[190, -190], [210, -230]]) assert.deepEqual(city.at(x, z), { whole: 1, comes: [], goes: [] });
  city.end();
  assert.equal(city.photo.stats.missing, 0); assert.equal(city.photo.fading.size, 0);
});
test('a look through a second camera does not disturb the first', async () => {
  const city = fly(() => 20), other = new THREE.PerspectiveCamera(46, 1, 0.1, 5000);
  other.position.set(20, 15, -20); other.lookAt(60, 0, -60); other.updateMatrixWorld();
  for (let i = 0; i < 260; i++) {
    if (i > 200) city.photo.update(other);
    await city.step(200, 120, -200);
    if (i > 230) assert.deepEqual(city.at(190, -190), { whole: 1, comes: [], goes: [] });
  }
  city.end();
});
test('when nothing answers any more, everything is asked for again', async () => {
  // Until second 30 all answers get lost, as on a dead connection.
  const city = fly((_index, now) => (now < 30000 ? Infinity : 20), 100);
  for (let i = 0; i < 250; i++) await city.step(200, 120, -200);
  assert.equal(city.photo.stats.shown, 0);
  for (let i = 0; i < 300; i++) await city.step(200, 120, -200);
  assert.deepEqual(city.at(190, -190), { whole: 1, comes: [], goes: [] });
  city.end();
  assert.equal(city.photo.stats.missing, 0);
});
