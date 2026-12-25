import * as THREE from 'three';
import type { HeightField } from '../city/height-field.ts';
import { SUN, shade } from './atmosphere.ts';

/** Metres per dot, and per dot of the slower sky part. */
const STEP = 2, COARSE = 6;

/**
 * Sun and houses stand still, so one picture made while loading says where the evening sun gets to in the whole town.
 * It needs no drawing in flight and has no edge that travels with the player.
 */
export function makeShadeMap(heights: HeightField): void {
  const cols = Math.floor(heights.width / STEP), rows = Math.floor(heights.depth / STEP), tops = new Float32Array(cols * rows), data = new Uint16Array(cols * rows * 4), half = THREE.DataUtils.toHalfFloat;
  const x = (c: number) => (c + 0.5) * STEP - heights.width / 2, z = (r: number) => (r + 0.5) * STEP - heights.depth / 2;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) tops[r * cols + c] = heights.surface(x(c), z(r));

  const dark = shadowHeights(tops, cols, rows), open = openSky(heights, tops, cols, rows);
  for (let i = 0; i < cols * rows; i++) data[i * 4] = half(Math.max(dark[i], -1000));
  open(data);
  const texture = new THREE.DataTexture(data, cols, rows, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter; texture.needsUpdate = true;
  shade.uShade.value = texture;
  shade.uShadeArea.value.set(-heights.width / 2, -heights.depth / 2, 1 / (cols * STEP), 1 / (rows * STEP));
}

/** For every dot the height below which something towards the sun hides it. Sweeps away from the sun, column by column. */
export function shadowHeights(tops: Float32Array, cols: number, rows: number, sun = SUN): Float32Array {
  const out = new Float32Array(cols * rows).fill(-Infinity), alongX = Math.abs(sun.x) >= Math.abs(sun.z);
  const [major, minor] = alongX ? [sun.x, sun.z] : [sun.z, sun.x], [long, wide] = alongX ? [cols, rows] : [rows, cols];
  const at = (a: number, b: number) => (alongX ? b * cols + a : a * cols + b), way = Math.sign(major), slide = minor / Math.abs(major);
  const drop = (STEP * Math.hypot(1, slide) * sun.y) / Math.hypot(sun.x, sun.z);
  for (let k = 1; k < long; k++) {
    const a = way > 0 ? long - 1 - k : k, before = a + way;
    for (let b = 0; b < wide; b++) {
      const from = b + slide, low = Math.floor(from), t = from - low;
      if (low < 0 || low + 1 >= wide) continue;
      const i = at(before, low), j = at(before, low + 1), one = Math.max(tops[i], out[i]), two = Math.max(tops[j], out[j]);
      out[at(a, b)] = one * (1 - t) + two * t - drop;
    }
  }
  return out;
}

/** Share of the sky above the roofs, seen from 1.5, 8 and 20 m above the ground, or from just above a roof. Returns what writes it into the picture. */
function openSky(heights: HeightField, tops: Float32Array, cols: number, rows: number) {
  const every = COARSE / STEP, w = Math.floor(cols / every), h = Math.floor(rows / every), out = new Float32Array(w * h * 3), REACH = [6, 11, 18, 30, 50, 85], AROUND = 10, UP = [1.5, 8, 20];
  // Flat lists and no function per dot: this runs some twenty million times behind the loading screen.
  const COUNT = AROUND * REACH.length, us = new Int32Array(COUNT), vs = new Int32Array(COUNT), far = Math.ceil(Math.max(...REACH) / STEP) + 1, seenTops = new Float32Array(COUNT);
  for (let k = 0; k < COUNT; k++) { const turn = ((Math.floor(k / REACH.length) + 0.5) / AROUND) * 2 * Math.PI, d = REACH[k % REACH.length]; us[k] = Math.round((Math.cos(turn) * d) / STEP); vs[k] = Math.round((Math.sin(turn) * d) / STEP); }
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const cc = Math.floor((c + 0.5) * every), rr = Math.floor((r + 0.5) * every), top = tops[rr * cols + cc], ground = heights.ground((cc + 0.5) * STEP - heights.width / 2, (rr + 0.5) * STEP - heights.depth / 2);
    const inner = cc >= far && rr >= far && cc < cols - far && rr < rows - far;
    for (let k = 0; k < COUNT; k++) { const i = cc + us[k], j = rr + vs[k]; seenTops[k] = inner || (i >= 0 && j >= 0 && i < cols && j < rows) ? tops[j * cols + i] : -Infinity; }
    for (let level = 0; level < 3; level++) {
      const eye = Math.max(ground + UP[level], top - ground > 3 ? top + 0.5 : -Infinity);
      let seen = 0;
      for (let k = 0; k < COUNT;) {
        let steep = 0;
        for (let n = 0; n < REACH.length; n++, k++) { const s = (seenTops[k] - eye) / REACH[n]; if (s > steep) steep = s; }
        seen += 1 / (1 + steep * steep); // weighted by the cosine: 1 - sin² of the roof line
      }
      out[(r * w + c) * 3 + level] = seen / AROUND;
    }
  }
  return (data: Uint16Array) => {
    const half = THREE.DataUtils.toHalfFloat;
    for (let r = 0; r < rows; r++) {
      const gy = Math.min(h - 1.001, Math.max(0, (r + 0.5) / every - 0.5)), j = Math.floor(gy), v = gy - j;
      for (let c = 0; c < cols; c++) {
        const gx = Math.min(w - 1.001, Math.max(0, (c + 0.5) / every - 0.5)), i = Math.floor(gx), u = gx - i, at = (j * w + i) * 3, below = at + w * 3, to = (r * cols + c) * 4 + 1;
        for (let k = 0; k < 3; k++) data[to + k] = half((out[at + k] * (1 - u) + out[at + 3 + k] * u) * (1 - v) + (out[below + k] * (1 - u) + out[below + 3 + k] * u) * v);
      }
    }
  };
}
