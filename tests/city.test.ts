import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HeightField } from '../src/city/height-field.ts';
import { PEDESTAL, placePedestals } from '../src/city/pedestals.ts';
import { layOutFacades } from '../src/city/walls.ts';

const flat = () => new HeightField(200, 200, 2, 2, new Float32Array(4));

/** One upright wall on the ground, facing south, from x = 0 to `width`. */
function wall(width: number, height: number, corners = [[0, 0], [width, 0], [width, height], [0, height]]) {
  const positions = Float32Array.from(corners.flatMap(([x, y]) => [x, y, 0]));
  const info = Float32Array.from(corners.flatMap(() => [0, 0.5]));
  const { cells, walls } = layOutFacades(positions, info, Uint32Array.of(0, 1, 2, 0, 2, 3), flat(), [], () => null);
  // The second record is the wall, the first one belongs to the roof.
  const [, cols, rows, , margin, step, ground, floor] = (walls.image.data as Float32Array).slice(12);
  return { cols, rows, margin, step, ground, floor, cells: [...(cells.image.data as Uint8Array).slice(0, cols * rows)] };
}

test('a plain wall has windows on every floor', () => {
  const w = wall(20, 16);
  assert.ok(w.cols >= 5 && w.rows >= 4, `${w.cols} x ${w.rows}`);
  assert.ok(w.cells.every((cell) => cell > 0));
  assert.ok(w.ground + (w.rows - 1) * w.floor <= 16);
});
test('a wall too narrow for a window has none', () => assert.equal(wall(1.5, 16).cols, 0));
test('windows that would cross a sloping edge are left out', () => {
  const w = wall(20, 16, [[0, 0], [20, 0], [20, 6], [0, 16]]), top = w.cells.slice(-w.cols);
  assert.ok(top.some((cell) => cell === 0) && w.cells.some((cell) => cell > 0));
});
test('a statue on a bridge gets a pedestal that counts as its surface', () => {
  const heights = flat();
  heights.addBridges(Float32Array.of(-50, 10, -5, 50, 10, -5, 50, 10, 5, -50, 10, 5), Uint32Array.of(0, 1, 2, 0, 2, 3));
  const pedestals = placePedestals([[0.5, 0.5], [0.5, 60]], heights);
  assert.equal(pedestals.length, 1);
  assert.ok(Math.abs(heights.surface(0.5, 0.5) - (10 + PEDESTAL.above)) < 1e-4);
});
