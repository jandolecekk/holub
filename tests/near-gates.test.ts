import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { HeightField } from '../src/city/height-field.ts';
import { toCut } from '../src/city/near/format.ts';
import { openGates, type Gate } from '../src/city/near/gates.ts';
import { footing } from '../src/pigeon/flight.ts';

const read = (file: string) => { const b = readFileSync(new URL(`../public/data/${file}`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; };
const info = JSON.parse(readFileSync(new URL('../public/data/city.json', import.meta.url), 'utf8')), { width, depth } = info, height = (v: number) => info.yMin + (v / 65535) * (info.yMax - info.yMin) - 184;
const data = read('bridges.bin'), [n, count] = new Uint32Array(data, 0, 2), index = new Uint32Array(data, 8, count);
const bridges = Float32Array.from(new Uint16Array(data, 8 + count * 4, n * 3), (v, i) => (i % 3 === 0 ? (v / 65535 - 0.5) * width : i % 3 === 1 ? height(v) : (v / 65535 - 0.5) * depth));
const photo = new Uint16Array(new Uint8Array(gunzipSync(new Uint8Array(read('photo/heights.bin.gz')))).buffer);

/** The Old Town Bridge Tower as in scripts/near/tower.ts: u along the bridge to the east, v to the south. */
const angle = (15.6 * Math.PI) / 180, ROOF = 37.4, place = (u: number, v: number): [number, number] => [-10 + u * Math.cos(angle) - v * Math.sin(angle), 37 + u * Math.sin(angle) + v * Math.cos(angle)];
const [gx, gz] = place(-0.05, -0.1), GATE: Gate = { x: gx, z: gz, angle, length: 11.9, top: 20.5, bottom: 20.05 };

function town(gates: Gate[]) {
  const heights = new HeightField(width, depth, info.terrain.nx, info.terrain.nz, Float32Array.from(new Uint16Array(read('terrain.bin')), height)), tops = photo.slice(), columns = Math.ceil(width);
  // As the builder writes it: the top of the tower all over its outline, the passage included.
  for (let r = 0; r < Math.ceil(depth); r++) for (let c = 0; c < columns; c++) {
    const x = c + 0.5 - width / 2 + 10, z = r + 0.5 - depth / 2 - 37, u = x * Math.cos(angle) + z * Math.sin(angle), v = z * Math.cos(angle) - x * Math.sin(angle);
    if (u > -6 && u < 5.9 && v > -6.2 && v < 5.9) tops[r * columns + c] = toCut(ROOF);
  }
  const slab = openGates(gates, heights, tops);
  heights.addBridges(Float32Array.from([...bridges, ...slab.positions]), Uint32Array.from([...index, ...slab.indices.map((i) => i + n)]));
  heights.setPhoto(tops);
  return heights;
}
const open = town([GATE]), shut = town([]);

test('one flies through the gate of the bridge tower', () => {
  for (const v of [-1.6, -0.1, 1.4]) for (const y of [13, 14, 17]) for (let u = -14; u <= 14; u += 0.25) {
    const [x, z] = place(u, v), floor = footing(open, x, z, y);
    assert.ok(floor > 9.5 && floor < 12.2, `u ${u}, v ${v}, y ${y}: ${floor.toFixed(1)}`);
  }
  assert.equal(shut.surface(...place(0, 0), 14).toFixed(1), ROOF.toFixed(1), 'without the gate it is a solid block');
  // The floor meets the roadway in front of the gate; it does not drop to the river bank.
  for (let u = -9; u <= 8; u += 0.5) { const [x, z] = place(u, 0); assert.ok(Math.abs(open.surface(x, z, 14) - 11) < 0.7, `u ${u}: ${open.surface(x, z, 14).toFixed(2)}`); }
});

test('above the arch the tower is solid and its roof is stood on', () => {
  for (const y of [19.5, 25, 36]) assert.ok(open.surface(...place(-5, 0), y) > y, `${y}`);
  for (let u = -4.5; u <= 4.5; u++) for (let v = -5; v <= 5; v++) for (const y of [40, 60, Infinity]) assert.equal(open.surface(...place(u, v), y).toFixed(1), ROOF.toFixed(1), `u ${u}, v ${v}`);
});

test('the walls beside the passage stay solid', () => {
  for (let u = -4.5; u <= 4.5; u += 0.5) for (const v of [-5.4, -5, 5, 5.4]) assert.ok(open.surface(...place(u, v), 14) > 30, `u ${u}, v ${v}`);
});

test('a gate changes nothing else in the city', () => {
  const a = open.arches().image.data as Uint16Array, b = shut.arches().image.data as Uint16Array;
  assert.deepEqual(a, b, 'the photo is cut under bridges only, not beside the gate');
  assert.deepEqual(open.openWater().image.data, shut.openWater().image.data);
  let far = 0; const cx = -10, cz = 37;
  for (let z = -40; z <= 40; z++) for (let x = -40; x <= 40; x++) if (Math.hypot(x, z) > 9.5) for (const y of [2, 14, Infinity]) if (open.surface(cx + x, cz + z, y) !== shut.surface(cx + x, cz + z, y)) far++;
  assert.equal(far, 0);
  for (let i = 0; i < 200; i++) { const x = -110 + i * 0.5, z = 7.5 + (i * 0.5 * 26.5) / 108; if (Math.hypot(x - cx, z - cz) > 9.5) assert.equal(open.vault(x, z), shut.vault(x, z)); }
});
