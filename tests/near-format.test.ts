import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KINDS, pack, unpack, type Surface } from '../src/city/near/format.ts';

const triangle = (kind: Surface['kind'], more: Partial<Surface> = {}): Surface => ({
  kind, position: Float32Array.of(100, 5, -40, 110, 5, -40, 100, 17, -40), normal: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1), index: Uint32Array.of(0, 1, 2), ...more,
});

test('a cell comes back from its file within a millimetre', () => {
  const p = unpack(pack({ column: 2, row: -1, pages: [], surfaces: [triangle('plaster', { tint: Uint8Array.of(9, 8, 7, 9, 8, 7, 9, 8, 7) })] }).buffer);
  const world = (i: number) => [0, 1, 2].map((k) => (p.position[i * 4 + k] / 65535) * p.size[k] + p.low[k]);
  [[100, 5, -40], [110, 5, -40], [100, 17, -40]].forEach((wanted, i) => world(i).forEach((v, k) => assert.ok(Math.abs(v - wanted[k]) < 0.001)));
  assert.deepEqual([...p.tint.slice(0, 4)], [9, 8, 7, 255]);
  assert.deepEqual([p.column, p.row], [2, -1]);
});
test('surfaces with the same page are drawn together, leaves and pictures apart', () => {
  const page = { width: 2, height: 2, webp: Uint8Array.of(1, 2, 3) }, uv = Float32Array.of(0, 0, 1, 0, 0, 1);
  const p = unpack(pack({ column: 0, row: 0, pages: [page], surfaces: [triangle('plaster', { uv, page: 0 }), triangle('leaves'), triangle('cobble', { uv, page: 0 }), triangle('metal')] }).buffer);
  assert.deepEqual(p.groups.map((g) => [g.page, g.leaves, g.count]), [[-1, false, 3], [-1, true, 3], [0, false, 6]]);
  assert.deepEqual([...p.pages[0].webp], [1, 2, 3]);
  assert.deepEqual([...p.index.slice(6)], [6, 7, 8, 9, 10, 11]);
  assert.equal(KINDS[p.kind[6 * 4]], 'plaster');
});
test('broken surfaces stop the build instead of the game', () => {
  assert.throws(() => pack({ column: 0, row: 0, pages: [], surfaces: [triangle('metal', { index: Uint32Array.of(0, 1, 3) })] }), /past its end/);
  assert.throws(() => pack({ column: 0, row: 0, pages: [], surfaces: [triangle('metal', { position: new Float32Array(9).fill(NaN) })] }), /not a number/);
});
