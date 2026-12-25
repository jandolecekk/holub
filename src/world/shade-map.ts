import * as THREE from 'three';
import type { HeightField } from '../city/height-field.ts';
import { SUN, shade } from './atmosphere.ts';

/** Metres per dot, and per dot of the slower sky part. */
const STEP = 2, COARSE = 6;
/** Share of open sky on the paving at which a street starts to count as narrow, and at which it fully does. */
const NARROW = [0.42, 0.24];

/**
 * Sun and houses stand still, so one picture made while loading says where the evening sun gets to in the whole town.
 * It needs no drawing in flight and has no edge that travels with the player.
 */
export function makeShadeMap(heights: HeightField): void {
  const cols = Math.floor(heights.width / STEP), rows = Math.floor(heights.depth / STEP), tops = new Float32Array(cols * rows), data = new Uint16Array(cols * rows * 4), half = THREE.DataUtils.toHalfFloat;
  const x = (c: number) => (c + 0.5) * STEP - heights.width / 2, z = (r: number) => (r + 0.5) * STEP - heights.depth / 2;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) tops[r * cols + c] = heights.surface(x(c), z(r));

  const dark = shadowHeights(tops, cols, rows), open = openSky(heights, tops, dark, cols, rows);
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

/**
 * Share of the sky above the roofs, seen from 1.5 and 8 m above the ground, or from just above a roof. Third value: how much a narrow
 * street gets back from its own walls, 0 in open places, more where the sun still reaches the upper floors. Returns what writes it into the picture.
 */
function openSky(heights: HeightField, tops: Float32Array, dark: Float32Array, cols: number, rows: number) {
  const every = COARSE / STEP, w = Math.floor(cols / every), h = Math.floor(rows / every), out = new Float32Array(w * h * 3), REACH = [6, 11, 18, 30, 50, 85], AROUND = 10, UP = [1.5, 8];
  // Flat lists and no function per dot: this runs some twenty million times behind the loading screen.
  const COUNT = AROUND * REACH.length, us = new Int32Array(COUNT), vs = new Int32Array(COUNT), far = Math.ceil(Math.max(...REACH) / STEP) + 1, seenTops = new Float32Array(COUNT);
  for (let k = 0; k < COUNT; k++) { const turn = ((Math.floor(k / REACH.length) + 0.5) / AROUND) * 2 * Math.PI, d = REACH[k % REACH.length]; us[k] = Math.round((Math.cos(turn) * d) / STEP); vs[k] = Math.round((Math.sin(turn) * d) / STEP); }
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const cc = Math.floor((c + 0.5) * every), rr = Math.floor((r + 0.5) * every), top = tops[rr * cols + cc], ground = heights.ground((cc + 0.5) * STEP - heights.width / 2, (rr + 0.5) * STEP - heights.depth / 2);
    const inner = cc >= far && rr >= far && cc < cols - far && rr < rows - far;
    for (let k = 0; k < COUNT; k++) { const i = cc + us[k], j = rr + vs[k]; seenTops[k] = inner || (i >= 0 && j >= 0 && i < cols && j < rows) ? tops[j * cols + i] : -Infinity; }
    for (let level = 0; level < 2; level++) {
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
  // Streets: from the lowest dot of each place, because a lane of 6 m often lies between the dots above.
  const street = new Float32Array(w * h).fill(-1);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    let at = -1, low = 1;
    for (let v = 0; v < every; v++) for (let u = 0; u < every; u++) {
      const i = (r * every + v) * cols + c * every + u, above = tops[i] - heights.ground((c * every + u + 0.5) * STEP - heights.width / 2, (r * every + v + 0.5) * STEP - heights.depth / 2);
      if (above < low) { low = above; at = i; }
    }
    if (at < 0) continue; // roofs only
    const cc = at % cols, rr = (at - cc) / cols, eye = tops[at] + 1.5;
    let seen = 0, lit = 0;
    for (let k = 0; k < COUNT;) {
      let steep = 0, wall = -1;
      for (let n = 0; n < REACH.length; n++, k++) {
        const i = cc + us[k], j = rr + vs[k];
        if (i < 0 || j < 0 || i >= cols || j >= rows) continue;
        const s = (tops[j * cols + i] - eye) / REACH[n]; if (s > steep) { steep = s; wall = j * cols + i; }
      }
      seen += 1 / (1 + steep * steep);
      if (wall >= 0 && tops[wall] > dark[wall] + 1) lit++;
    }
    const t = Math.min(1, Math.max(0, (NARROW[0] - seen / AROUND) / (NARROW[0] - NARROW[1])));
    street[r * w + c] = t * t * (3 - 2 * t) * (0.6 + (0.4 * lit) / AROUND);
  }
  // Places with nothing but roofs take it from the lane beside them, because walls stand right at their edge.
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    let most = Math.max(0, street[r * w + c]);
    if (street[r * w + c] < 0) for (let v = Math.max(0, r - 1); v <= Math.min(h - 1, r + 1); v++) for (let u = Math.max(0, c - 1); u <= Math.min(w - 1, c + 1); u++) most = Math.max(most, street[v * w + u]);
    out[(r * w + c) * 3 + 2] = most;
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
