import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { findCurrent, isWater } from '../src/city/current.ts';
import type { Water } from '../src/city/load.ts';
import { HeightField } from '../src/city/height-field.ts';
import { shadowHeights } from '../src/world/shade-map.ts';

test('a wall keeps the ground behind it in shadow, less and less further away', () => {
  // One wall 20 m high at column 10, sun low in the west (towards smaller columns), 2 m per dot.
  const cols = 100, rows = 5, tops = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) tops[r * cols + 10] = 20;
  const sun = new Vector3(-Math.cos(0.2), Math.sin(0.2), 0), dark = shadowHeights(tops, cols, rows, sun), at = (c: number) => dark[2 * cols + c];
  assert.ok(at(9) <= 0.01, 'the side towards the sun is lit');
  assert.ok(Math.abs(at(20) - (20 - 20 * Math.tan(0.2))) < 0.01);
  assert.ok(at(30) < at(20) && at(80) < 1);
});

test('the river runs from its higher end to its lower one and lies flat between sloping banks', () => {
  // 400 x 400 m. The river crosses from south (z = 200) to north, its bed falls by 2 m; the land rises beside it.
  const n = 41, terrain = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = i * 10 - 200, z = j * 10 - 200; terrain[j * n + i] = (z + 200) / 200 + Math.max(0, Math.abs(x) - 30) * 0.5; }
  const river = findCurrent({ outer: [[[-50, -200], [50, -200], [50, 200], [-50, 200]]], inner: [] }, new HeightField(400, 400, n, n, terrain));
  const [u, v] = river.at(0, 0);
  assert.ok(v < -0.5 && Math.abs(u) < 0.1, `flows ${u}, ${v}`);
  assert.ok(Math.abs(river.levelAt(0, 0) - river.levelAt(45, 0)) < 0.3);
  assert.deepEqual(river.at(150, 0), [0, 0]);
});

test('the quick search for water agrees with walking along every bank of the real map', () => {
  const { water } = JSON.parse(readFileSync(new URL('../public/data/map.json', import.meta.url)).toString()) as { water: Water };
  const inside = (x: number, z: number) => (ring: [number, number][]) => ring.reduce((odd, [ax, az], i) => { const [bx, bz] = ring.at(i - 1)!; return az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax ? !odd : odd; }, false);
  const slow = (x: number, z: number) => water.outer.some(inside(x, z)) && !water.inner.some(inside(x, z));
  let wet = 0;
  const check = (x: number, z: number) => { const answer = isWater(water, x, z); if (answer) wet++; assert.equal(answer, slow(x, z), `at ${x}, ${z}`); };
  for (let z = -1500; z < 1500; z += 61) for (let x = -1500; x < 1500; x += 59) check(x, z);
  // Corners of the banks are where a wrong band would show.
  for (const ring of [...water.outer, ...water.inner]) for (let i = 0; i < ring.length; i += 5) for (const [u, v] of [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) check(ring[i][0] + u, ring[i][1] + v);
  assert.ok(wet > 100);
});
