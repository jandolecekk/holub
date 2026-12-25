import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { eachSquare, roughTown } from '../src/city/photo/photo-mesh.ts';
import { makeLevels, packBc1 } from '../src/city/photo/picture.ts';
import { TileTree, type Bundle, type Tile } from '../src/city/photo/tree.ts';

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
  const levels = makeLevels(photo(128, 128, 6), 128, 128, false);
  assert.deepEqual(levels.map((l) => l.width), [64, 32, 16, 8, 4]); // half the size, because nothing packs it
  for (const { data } of levels) for (let i = 0; i < data.length; i += 4) assert.ok(data[i] > 80, 'no black left');
});
test('large black areas are holes and stay black', () => {
  const [{ data, width }] = makeLevels(photo(256, 64, 200), 256, 64, false), middle = (16 * width + 54) * 4;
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

/** The real index of tiles, without the network. */
function prague() {
  const read = (file: string) => readFileSync(new URL(`../public/data/${file}`, import.meta.url)), info = JSON.parse(read('city.json').toString()), bundle: Bundle = JSON.parse(gunzipSync(read('photo/tree.json.gz')).toString());
  const tree = new TileTree({ url: 'http://nowhere.invalid', bundle, bundleUrl: '', center: info.center, scale: info.scale, datum: 184 });
  return { tree, width: info.width as number, depth: info.depth as number };
}
test('the rough town leaves no spot without a tile, also across the edge of the map', () => {
  const { tree, width, depth } = prague(), town = new Set(roughTown(tree, width, depth)), bare: string[] = [];
  const visit = (tile: Tile, held: boolean) => {
    held ||= town.has(tile);
    const outside = Math.max(Math.abs(tile.center.x) - width / 2, Math.abs(tile.center.z) - depth / 2) - tile.radius * 0.7;
    if (outside > 1800) return;
    const known = tile.childIndices.length > 0 && tile.childIndices.every((i) => i in (tree as unknown as { source: { bundle: Bundle } }).source.bundle.nodes);
    if (tile.depth < 12 && known) { for (const child of tree.expand(tile)!) visit(child, held); return; }
    if (!held && tile.geometry !== null) bare.push(`${tile.depth}: ${tile.center.x.toFixed(0)}, ${tile.center.z.toFixed(0)}`);
  };
  visit(tree.start()!, false);
  assert.ok(town.size > 90); assert.deepEqual(bare, []);
});
test('the lookout tower on Petrin is part of it, although it stands outside the map', () => {
  const { tree, width, depth } = prague(), tower = roughTown(tree, width, depth).filter((t) => t.landmark).map((t) => t.depth);
  assert.ok(tower.includes(12), String(tower));
});
test('the rough town fits a phone that cannot read packed photos', () => {
  const { tree, width, depth } = prague();
  /** Width and height stand in the header of a JPEG, after the mark of its first frame. */
  const dots = (index: number) => {
    const file = readFileSync(new URL(`../public/data/photo/tiles/${index}.tile`, import.meta.url)), jpeg = file.subarray(4 + file.readUInt32LE(0));
    for (let at = 2; ;) { const mark = jpeg[at + 1]; if (mark >= 0xc0 && mark <= 0xc2) return jpeg.readUInt16BE(at + 5) * jpeg.readUInt16BE(at + 7); at += 2 + jpeg.readUInt16BE(at + 2); }
  };
  const bytes = roughTown(tree, width, depth).reduce((sum, tile) => sum + dots(tile.index) * 4 * (4 / 3), 0) / 4;
  assert.ok(bytes < 100e6, `${(bytes / 1e6).toFixed(0)} MB, ${((bytes * 4) / 1e6).toFixed(0)} at full size`);
  console.log(`rough town: ${(bytes / 1e6).toFixed(0)} MB, at full size ${((bytes * 4) / 1e6).toFixed(0)} MB`);
});
