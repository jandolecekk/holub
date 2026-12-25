import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eachSquare } from '../src/city/photo/photo-mesh.ts';
import { makeLevels, packBc1 } from '../src/city/photo/picture.ts';
import type { Tile } from '../src/city/photo/tree.ts';

/** A smooth photo with a black strip of the given width in it. */
function photo(width: number, height: number, strip: number) {
  const dots = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const gap = x >= 8 && x < 8 + strip, at = (y * width + x) * 4;
    dots.set(gap ? [0, 0, 0, 255] : [100 + x, 90 + y, 80, 255], at);
  }
  return dots;
}
/** Reads BC1 blocks the way a graphics card does. */
function unpack(blocks: Uint8Array<ArrayBuffer>, width: number, height: number) {
  const words = new Uint16Array(blocks.buffer), out = new Uint8Array(width * height * 3), full = (c: number) => [((c >> 11) * 255) / 31, (((c >> 5) & 63) * 255) / 63, ((c & 31) * 255) / 31];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const b = ((y >> 2) * (width >> 2) + (x >> 2)) * 4, k = (y & 3) * 4 + (x & 3), code = (words[b + 2 + (k >> 3)] >> ((k & 7) * 2)) & 3, p = full(words[b]), q = full(words[b + 1]), four = words[b] > words[b + 1];
    const colour = code === 0 ? p : code === 1 ? q : code === 2 ? p.map((v, i) => (four ? (2 * v + q[i]) / 3 : (v + q[i]) / 2)) : p.map((v, i) => (four ? (v + 2 * q[i]) / 3 : 0));
    out.set(colour, (y * width + x) * 3);
  }
  return out;
}

test('a packed photo stays close to the original and is 8 times smaller', () => {
  const dots = photo(32, 16, 0), blocks = packBc1(dots, 32, 16), back = unpack(blocks, 32, 16);
  assert.equal(blocks.length * 8, dots.length);
  for (let i = 0; i < 32 * 16; i++) for (let k = 0; k < 3; k++) assert.ok(Math.abs(back[i * 3 + k] - dots[i * 4 + k]) < 9, `dot ${i}`);
});
test('black next to a photo stays exactly black in a packed block', () => {
  const back = unpack(packBc1(photo(32, 16, 6), 32, 16), 32, 16);
  for (let y = 0; y < 16; y++) for (let x = 8; x < 14; x++) assert.equal(back[(y * 32 + x) * 3] + back[(y * 32 + x) * 3 + 1] + back[(y * 32 + x) * 3 + 2], 0);
});
test('colours close narrow gaps in the photo, so smaller copies get no dark seams', () => {
  const levels = makeLevels(photo(64, 64, 6), 64, 64, false);
  assert.deepEqual(levels.map((l) => l.width), [64, 32, 16, 8, 4]);
  for (const { data } of levels) for (let i = 0; i < data.length; i += 4) assert.ok(data[i] > 80, 'no black left');
});
test('large black areas are holes and stay black', () => {
  const [{ data }] = makeLevels(photo(256, 64, 200), 256, 64, false), middle = (32 * 256 + 108) * 4;
  assert.equal(data[middle] + data[middle + 1] + data[middle + 2], 0);
});

const tile = (depth: number, column: number, row: number, parent: Tile | null = null) => ({ depth, column, row, parent }) as Tile;
const squares = (of: Tile, spot: Tile) => { const list: number[] = []; eachSquare(of, spot, (at) => list.push(at)); return list; };
test('a tile gives up exactly the ground of a finer one', () => {
  const parent = tile(12, 3, 5), child = tile(13, 7, 10, parent);
  const list = squares(parent, child);
  assert.equal(list.length, 64);
  assert.ok(list.every((at) => at % 16 >= 8 && at < 128)); // right half, first rows
});
test('four children cover their parent once', () => {
  const parent = tile(12, 3, 5), all = [[6, 10], [7, 10], [6, 11], [7, 11]].flatMap(([c, r]) => squares(parent, tile(13, c, r, parent)));
  assert.equal(new Set(all).size, 256); assert.equal(all.length, 256);
});
test('a finer tile is replaced as a whole by a coarser one', () => assert.equal(squares(tile(13, 7, 10), tile(12, 3, 5)).length, 256));
