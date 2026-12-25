import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Surface } from '../src/city/near/format.ts';
import { TRADES, buildFront, lettering, type Front } from '../scripts/near/kit.ts';
import { Mason, plane } from '../scripts/near/masonry.ts';
import { PLACES, STREET } from '../scripts/near/site.ts';
import { axesOf, storeys, widthsOf } from '../scripts/near/street.ts';
import type { Out, Patch } from '../scripts/near/types.ts';
import type { Window } from '../scripts/near/windows.ts';

type Piece = Omit<Surface, 'page'> & { patch?: Patch };
const front = (seed: number, wide = 11): Front => ({ plane: plane([100, 50], [100 + wide, 50]), wide, foot: (a) => 5 + a * 0.02, eave: 22, axes: axesOf([], wide, seed), ...storeys([], 5, 5, 22, seed), colour: [0.4, 0.33, 0.22], seed, entrance: true, pipe: true });
const make = (f: Front) => { const pieces: Piece[] = [], m = new Mason({ add: (s, patch) => { pieces.push({ ...s, patch }); } } as Out, { at: [0, 0], angle: 0 }, () => ({ tint: [0, 0, 0] })), count = buildFront(m, f); m.finish(); return { pieces, count, triangles: m.triangles }; };
const window = (u: number, v0: number, v1 = v0 + 1.8, half = 0.5): Window => ({ u0: u - half, u1: u + half, v0, v1, arch: 0 });

test('every invented front is whole, small enough and stays in front of its wall', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const f = front(seed * 37, 4 + (seed % 9)), { pieces, count, triangles } = make(f);
    assert.ok(count.windows >= f.rows.length && count.doors >= 1, `seed ${seed} has ${count.windows} windows, ${count.doors} doors`); assert.ok(triangles < 6000, `${triangles} triangles`);
    for (const { position: p, uv, patch, index } of pieces) {
      assert.ok(p.every(Number.isFinite) && index.every((i) => i < p.length / 3)); assert.equal(!!uv, !!patch);
      if (uv) assert.ok(uv.every((v) => v > -0.01 && v < 1.01));
      for (let i = 0; i < p.length; i += 3) assert.ok(p[i] > 99.4 && p[i] < 100.6 + f.wide && p[i + 2] > 46 && p[i + 2] < 51.4 && p[i + 1] < 22.3 && p[i + 1] > 4, `seed ${seed}: ${p[i]}, ${p[i + 1]}, ${p[i + 2]}`);
    }
  }
});

test('the same house comes out the same, another one differently', () => {
  assert.deepEqual(make(front(5)).pieces, make(front(5)).pieces);
  assert.ok(new Set(Array.from({ length: 12 }, (_, i) => make(front(i * 101 + 3)).triangles)).size > 6);
});

test('windows seen in the photo keep their places', () => {
  const seen = [1.5, 4, 9].flatMap((u) => [window(u, 8), window(u + 0.1, 11.8)]);
  const axes = axesOf(seen, 10.5, 1); assert.equal(axes.length, 4); assert.ok(Math.abs(axes[0] - 1.55) < 0.1 && Math.abs(axes[2] - 6.5) < 0.3, axes.join());
  const { rows, ground } = storeys(seen, 5, 5, 21, 1);
  assert.ok(rows.some((r) => Math.abs(r.low - 13) < 0.01) && rows.some((r) => Math.abs(r.low - 16.8) < 0.01)); assert.ok(ground > 7.8 && ground < rows[0].low);
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i].low > rows[i - 1].high + 0.3);
});

test('without windows in the photo the rhythm is that of an old house', () => {
  for (let seed = 1; seed < 60; seed++) for (const [wide, tall] of [[5, 12], [9, 16], [14, 20]]) {
    const axes = axesOf([], wide, seed), { rows, ground } = storeys([], 5, 5, 5 + tall, seed); assert.ok(axes.length && rows.length);
    for (let i = 1; i < axes.length; i++) assert.ok(axes[i] - axes[i - 1] > 1.5 && axes[i] - axes[i - 1] < 3.9);
    for (let i = 1; i < rows.length; i++) assert.ok(rows[i].low - rows[i - 1].low > 2.3 && rows[i].low - rows[i - 1].low < 4.8);
    assert.ok(ground > 7.8 && ground < rows[0].low + 0.01 && rows[rows.length - 1].high < 5 + tall - 0.6);
  }
});

test('all words on signs can be drawn', () => { for (const w of TRADES) { const p = lettering(w, 0); assert.equal(p.rgb.length, p.w * p.h * 3); assert.ok(p.w < 300); for (const c of w) assert.ok('ACEGHIKLNOPRSTVY'.includes(c), c); } });

test('windows of one house differ a little in width and never touch', () => {
  let odd = 0;
  for (let seed = 1; seed < 40; seed++) { const axes = axesOf([], 12, seed), w = widthsOf(axes, 12, seed); assert.ok(w.every((v) => v >= 0.84 && v <= 1.16)); for (let i = 1; i < axes.length; i++) assert.ok(axes[i] - axes[i - 1] > 0.6 * (w[i] + w[i - 1]) + 0.1); if (Math.max(...w) - Math.min(...w) > 0.05) odd++; }
  assert.ok(odd > 10);
});

test('the street meets the bridge and the square: no gap, nothing twice', () => {
  const { bridge, square, karlova } = PLACES, line: [number, number][] = [[20, 46], ...STREET.map(([x, z]): [number, number] => [x, z]), [490, -40]];
  for (let i = 1; i < line.length; i++) for (let t = 0; t <= 1; t += 0.02) {
    const x = line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, z = line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t, inside = [bridge, square, karlova].filter((p) => p.edge(x, z) < 0).length;
    assert.ok(inside === 1 || Math.min(...[bridge, square, karlova].map((p) => Math.abs(p.edge(x, z)))) < 0.01, `${x.toFixed(1)}, ${z.toFixed(1)} belongs to ${inside} places`);
  }
});
