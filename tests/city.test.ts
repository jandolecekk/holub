import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HeightField } from '../src/city/height-field.ts';
import { TileTree, type Bundle } from '../src/city/photo/tree.ts';

/** 100 x 100 m of flat ground with a bridge 10 m up along x, 10 m wide, open below. */
function town() {
  const heights = new HeightField(100, 100, 2, 2, new Float32Array(4)), slab = (y: number) => [-50, y, -5, 50, y, -5, 50, y, 5, -50, y, 5];
  heights.addBridges(Float32Array.from([...slab(10), ...slab(8)]), Uint32Array.of(0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7));
  const grid = new Uint16Array(100 * 100).fill(5000), set = (x: number, z: number, y: number) => { grid[(z + 50) * 100 + x + 50] = y === -Infinity ? 0 : (y + 50) * 100; };
  for (let x = -50; x < 50; x++) for (let z = -6; z < 6; z++) set(x, z, 10.2);
  set(10, 0, 8.2); set(20, 30, 17); set(-20, 30, -Infinity);
  heights.setPhoto(grid);
  return heights;
}

test('the pigeon stands on what the photographed mesh shows', () => assert.ok(Math.abs(town().surface(20.5, 30.5) - 17) < 0.02));
test('open water lets it down to the river', () => assert.equal(town().surface(-19.5, 30.5), 0));
test('a bridge carries from above and lets through from below, also at its edge', () => {
  const heights = town();
  for (const z of [0.5, 5.5]) {
    assert.ok(Math.abs(heights.surface(0.5, z, 20) - 10.2) < 0.02);
    assert.equal(heights.surface(0.5, z, 4), 0);
  }
});
test('a dip in the photographed deck still carries, and one can fly under it', () => {
  const heights = town();
  assert.ok(Math.abs(heights.surface(10.5, 0.5, 8.4) - 8.2) < 0.02);
  assert.equal(heights.surface(10.5, 0.5, 4), 0);
});
test('the vault of a bridge is known, and only where one can pass', () => {
  assert.equal(town().vault(0.5, 0.5), 8);
  assert.equal(town().vault(0.5, 30.5), -Infinity);
});
test('bundled tiles are found without the network and in game metres', () => {
  const bundle: Bundle = { perPage: 64, grid: { angle: 0, u: 0, v: 0, side: 100 * 2 ** -9 }, bundled: [1], nodes: { 0: [[1000, 2000, 200], [100, 100, 10], 0, null, null, [1]], 1: [[1100, 2100, 194], [30, 40, 0], 7854, 5, 6, []] } };
  const tree = new TileTree({ url: 'http://nowhere.invalid', bundle, bundleUrl: '', center: { x: 1000, y: 2000 }, scale: 0.5, datum: 184 });
  const [tile] = tree.expand(tree.start()!)!;
  assert.deepEqual(tile.center.toArray(), [50, 10, -50]); // east and north of the centre
  assert.equal(tile.radius, 25); assert.equal(Math.round(tile.limit), 100);
  assert.ok(tile.local); assert.deepEqual([tile.column, tile.row], [0, 0]); // the square from 0 to 100 m east and north assert.equal(tree.requests, 0);
});
