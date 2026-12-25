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
  for (let i = 0; i < cols * rows; i++) {
    data[i * 4] = half(Math.max(dark[i], -1000));
    for (let k = 0; k < 3; k++) data[i * 4 + 1 + k] = half(open(i % cols, Math.floor(i / cols), k));
  }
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

/** Share of the sky above the roofs, seen from 1.5, 8 and 20 m above the ground, or from just above a roof. */
function openSky(heights: HeightField, tops: Float32Array, cols: number, rows: number) {
  const every = COARSE / STEP, w = Math.floor(cols / every), h = Math.floor(rows / every), out = new Float32Array(w * h * 3), REACH = [6, 11, 18, 30, 50, 85], AROUND = 10;
  const rays = Array.from({ length: AROUND }, (_, a) => REACH.map((d) => { const turn = ((a + 0.5) / AROUND) * 2 * Math.PI; return [Math.round((Math.cos(turn) * d) / STEP), Math.round((Math.sin(turn) * d) / STEP), d]; }));
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const cc = Math.floor((c + 0.5) * every), rr = Math.floor((r + 0.5) * every), top = tops[rr * cols + cc], ground = heights.ground((cc + 0.5) * STEP - heights.width / 2, (rr + 0.5) * STEP - heights.depth / 2);
    [1.5, 8, 20].forEach((up, level) => {
      const eye = Math.max(ground + up, top - ground > 3 ? top + 0.5 : -Infinity);
      let seen = 0;
      for (const ray of rays) {
        let steep = 0;
        for (const [u, v, d] of ray) { const i = cc + u, j = rr + v; if (i >= 0 && j >= 0 && i < cols && j < rows) steep = Math.max(steep, (tops[j * cols + i] - eye) / d); }
        seen += 1 / (1 + steep * steep); // weighted by the cosine: 1 - sin² of the roof line
      }
      out[(r * w + c) * 3 + level] = seen / AROUND;
    });
  }
  return (c: number, r: number, level: number) => {
    const gx = Math.min(w - 1.001, Math.max(0, (c + 0.5) / every - 0.5)), gy = Math.min(h - 1.001, Math.max(0, (r + 0.5) / every - 0.5)), i = Math.floor(gx), j = Math.floor(gy), u = gx - i, v = gy - j;
    const get = (a: number, b: number) => out[((j + b) * w + i + a) * 3 + level];
    return (get(0, 0) * (1 - u) + get(1, 0) * u) * (1 - v) + (get(0, 1) * (1 - u) + get(1, 1) * u) * v;
  };
}
