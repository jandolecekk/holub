import type { Site } from './site.ts';
import { findWindows, type FacadeWindow } from './windows.ts';
import { fillGaps } from './fill.ts';

/** One photographed tile as it comes from the loader. Positions are metres around `center`; the photo has its first row at uv.y = 0. */
export interface TileInput {
  center: [number, number, number];
  position: Float32Array; index: ArrayLike<number>; uv: ArrayLike<number>;
  image: { width: number; height: number; data: ArrayLike<number> };
}
export interface Parts { windows: boolean; roofs: boolean; ground: boolean; normals: boolean; lumps: boolean }
export interface TileDetail {
  position: Float32Array<ArrayBuffer>; normal: Int8Array<ArrayBuffer>; uv: Float32Array<ArrayBuffer>; index: Uint32Array<ArrayBuffer>;
  /** What a corner belongs to (KIND), how much of cut stone it is (0 to 255), two spare. */
  kind: Uint8Array<ArrayBuffer>;
  /** The photo without lumps, old windows and gaps. sRGB, alpha unused. */
  photo: Uint8Array<ArrayBuffer>;
  /** Same layout as the photo. RG place in the window, B its size, A its number; A = 0 where there is none. Null without windows. */
  windows: Uint8Array<ArrayBuffer> | null;
  stats: { ms: number; parts: Record<string, number>; faces: number; planes: number; windows: number; lumps: number; texel: number };
}
export const KIND = { free: 0, wall: 1, ground: 2, tiles: 3, slate: 4, copper: 5 } as const;
/** The window picture reaches this far around each window, in metres. The shader needs the same number. */
export const HALO = 0.35;

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => (i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
const ENCODE = Uint8Array.from({ length: 4097 }, (_, i) => { const v = i / 4096; return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)); });
const encode = (v: number) => ENCODE[v <= 0 ? 0 : v >= 1 ? 4096 : (v * 4096 + 0.5) | 0];

export interface Plane { nx: number; ny: number; nz: number; d: number; kind: number; area: number; stone: number; faces: number[] }

/** Works out everything procedural about one tile. Numbers in, numbers out: no three.js and no page, so it can run in the tile worker. */
export function detailTile(input: TileInput, site: Site, parts: Parts, seen?: (grid: WallGrid, found: FacadeWindow[]) => void): TileDetail {
  const started = performance.now(), times: Record<string, number> = {};
  let last = started;
  const mark = (name: string) => { const now = performance.now(); times[name] = (times[name] ?? 0) + now - last; last = now; };

  const [cx, cy, cz] = input.center, p = Float32Array.from(input.position), { uv } = input, index = input.index, { width: W, height: H, data } = input.image;
  const count = p.length / 3, faces = index.length / 3;
  const same = weld(p), corner = new Uint32Array(faces * 3);
  for (let i = 0; i < corner.length; i++) corner[i] = same[index[i]];

  // ---- Faces: normal, size, neighbours
  const fn = new Float32Array(faces * 3), area = new Float32Array(faces);
  let metres = 0, texels = 0;
  const measureFace = (f: number) => {
    const a = corner[f * 3] * 3, b = corner[f * 3 + 1] * 3, c = corner[f * 3 + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z);
    area[f] = l / 2;
    if (l > 1e-9) { fn[f * 3] = x / l; fn[f * 3 + 1] = y / l; fn[f * 3 + 2] = z / l; }
  };
  for (let f = 0; f < faces; f++) {
    measureFace(f);
    const a = index[f * 3] * 2, b = index[f * 3 + 1] * 2, c = index[f * 3 + 2] * 2;
    metres += area[f]; texels += Math.abs((uv[b] - uv[a]) * (uv[c + 1] - uv[a + 1]) - (uv[c] - uv[a]) * (uv[b + 1] - uv[a + 1])) * 0.5 * W * H;
  }
  const texel = Math.sqrt(metres / Math.max(1, texels)), fine = texel < 0.35;
  const { beside, edge } = neighbours(corner, faces, count);
  mark('mesh');

  // ---- Atlas: which dots of the photo belong to a face
  const photo = new Uint8Array(W * H * 4), owned = new Uint8Array(W * H);
  photo.set(data as Uint8ClampedArray);
  /** Visits the dots of a face, `reach` dots beyond its edges, with the weights of its corners. */
  const paint = (f: number, reach: number, visit: (at: number, u: number, v: number, w: number) => void) => {
    const a = index[f * 3] * 2, b = index[f * 3 + 1] * 2, c = index[f * 3 + 2] * 2;
    const ax = uv[a] * W, ay = uv[a + 1] * H, bx = uv[b] * W, by = uv[b + 1] * H, dx = uv[c] * W, dy = uv[c + 1] * H, whole = (bx - ax) * (dy - ay) - (dx - ax) * (by - ay);
    if (Math.abs(whole) < 1e-3) return;
    const c0 = Math.max(0, Math.floor(Math.min(ax, bx, dx) - reach)), c1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, dx) + reach)), r0 = Math.max(0, Math.floor(Math.min(ay, by, dy) - reach)), r1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, dy) + reach));
    // Distance beyond an edge in dots = weight * whole / length of that edge.
    const ea = (-reach * Math.hypot(dx - bx, dy - by)) / Math.abs(whole), eb = (-reach * Math.hypot(dx - ax, dy - ay)) / Math.abs(whole), ec = (-reach * Math.hypot(bx - ax, by - ay)) / Math.abs(whole);
    const vx = (dy - ay) / whole, vy = -(dx - ax) / whole, wx = -(by - ay) / whole, wy = (bx - ax) / whole;
    for (let r = r0; r <= r1; r++) {
      const py = r + 0.5 - ay;
      let v = (c0 + 0.5 - ax) * vx + py * vy, w = (c0 + 0.5 - ax) * wx + py * wy;
      for (let q = c0; q <= c1; q++, v += vx, w += wx) if (v >= eb && w >= ec && 1 - v - w >= ea) visit(r * W + q, 1 - v - w, v, w);
    }
  };
  if (fine) for (let f = 0; f < faces; f++) paint(f, 0, (at) => { owned[at] = 1; });
  mark('atlas');

  // ---- Ground: its level under people, stalls and cars
  const isGround = new Uint8Array(faces), smeared = new Uint8Array(faces);
  const floor = parts.ground || parts.lumps ? levelGround(p, corner, fn, area, faces, input.center, site, fine && parts.lumps) : null;
  if (floor) {
    for (let v = 0; v < count; v++) {
      if (same[v] !== v) continue;
      const x = p[v * 3], z = p[v * 3 + 2], level = floor.level(x, z), above = p[v * 3 + 1] - level;
      if (Math.abs(above) > 3) continue;
      if (floor.lump(x, z) && above > -0.6) p[v * 3 + 1] = level;
      else if (Math.abs(above) < 0.16 && !edge[v]) p[v * 3 + 1] = level + above * 0.25;
    }
    for (let f = 0; f < faces; f++) {
      const a = corner[f * 3] * 3, b = corner[f * 3 + 1] * 3, c = corner[f * 3 + 2] * 3;
      const lump = +floor.lump(p[a], p[a + 2]) + +floor.lump(p[b], p[b + 2]) + +floor.lump(p[c], p[c + 2]);
      if (lump) { if (lump === 3 || fn[f * 3 + 1] < 0.9) smeared[f] = 1; const before = area[f]; measureFace(f); if (area[f] < before * 0.02) smeared[f] = 1; }
      const mx = (p[a] + p[b] + p[c]) / 3, mz = (p[a + 2] + p[b + 2] + p[c + 2]) / 3, my = (p[a + 1] + p[b + 1] + p[c + 1]) / 3;
      const y = [p[a + 1] - floor.level(p[a], p[a + 2]), p[b + 1] - floor.level(p[b], p[b + 2]), p[c + 1] - floor.level(p[c], p[c + 2])];
      const flat = fn[f * 3 + 1] > 0.86 || (lump > 0 && Math.max(...y.map(Math.abs)) < 0.12);
      if (flat && Math.abs(my - floor.level(mx, mz)) < 0.3 && site.near(mx + cx, mz + cz) !== 1) isGround[f] = 1;
    }
  }
  mark('ground');

  // ---- Flat pieces: walls and roofs grown over neighbouring faces
  const plane = new Int32Array(faces).fill(-1), planes: Plane[] = [];
  growPlanes(p, corner, fn, area, faces, beside, isGround, input.center, site, plane, planes, fine ? 0.28 : 0.5, fine ? 2.5 : 12);
  mark('planes');

  // ---- What the planes are made of
  const colorOf = (f: number, sum: number[]) => {
    const a = index[f * 3] * 2, b = index[f * 3 + 1] * 2, c = index[f * 3 + 2] * 2;
    for (const [u, v, w] of [[0.34, 0.33, 0.33], [0.7, 0.15, 0.15], [0.15, 0.7, 0.15], [0.15, 0.15, 0.7]]) {
      const x = Math.min(W - 1, Math.max(0, Math.floor((uv[a] * u + uv[b] * v + uv[c] * w) * W))), y = Math.min(H - 1, Math.max(0, Math.floor((uv[a + 1] * u + uv[b + 1] * v + uv[c + 1] * w) * H))), at = (y * W + x) * 4;
      if (data[at] + data[at + 1] + data[at + 2] < 4) continue;
      sum[0] += LINEAR[data[at]] * area[f]; sum[1] += LINEAR[data[at + 1]] * area[f]; sum[2] += LINEAR[data[at + 2]] * area[f]; sum[3] += area[f];
    }
  };
  for (const at of planes) {
    // Statues, trees and stalls have flat spots too, but no plaster, windows or roof tiles.
    let house = 0, high = 0;
    for (const f of at.faces) { const v = corner[f * 3] * 3, x = p[v] + cx, z = p[v + 2] + cz; if (site.near(x, z)) house += area[f]; high += (p[v + 1] + cy - site.ground(x, z)) * area[f]; }
    if (fine && house < at.area * 0.5) { at.kind = KIND.free; continue; }
    if (at.kind !== KIND.wall && high < at.area * 3.5) { at.kind = KIND.free; continue; }
    const sum = [0, 0, 0, 1e-9];
    for (const f of at.faces) colorOf(f, sum);
    const [r, g, b] = sum.map((v) => v / sum[3]), light = 0.25 * r + 0.6 * g + 0.15 * b;
    if (at.kind === KIND.wall) {
      // Bare stone: brown and dim even in the sun, or nearly black in the shade. Plaster is lighter or has more colour.
      const inSun = smooth(0.26, 0.16, light) * smooth(1.2, 1.4, r / (b + 1e-4)) * smooth(1.4, 1.25, r / (g + 1e-4)), inShade = smooth(0.034, 0.022, light);
      at.stone = Math.max(inSun, inShade);
    }
    else if (at.ny > 0.3) at.kind = !parts.roofs ? KIND.free : r > g * 1.35 ? KIND.tiles : g > r * 1.06 && g > b * 0.98 ? KIND.copper : light < 0.12 && at.ny < 0.97 ? KIND.slate : KIND.free;
    else at.kind = KIND.free;
  }
  mark('materials');

  // ---- Windows
  let windowPicture: Uint8Array<ArrayBuffer> | null = null, found = 0;
  if (parts.windows && texel < 0.2) {
    const walls = joinWalls(planes), taken = new Uint8Array(faces);
    for (const wall of walls) {
      const grid = wallGrid(wall, texel, p, corner, index, uv, fn, faces, isGround, taken, data, W, H);
      if (!grid) continue;
      const list = findWindows(grid);
      seen?.(grid, list);
      if (!list.length) continue;
      found += list.length;
      windowPicture ??= new Uint8Array(W * H * 4);
      drawWindows(wall, grid, list, windowPicture);
    }
    mark('windows');
  }
  function drawWindows(wall: Wall, grid: WallGrid, list: FacadeWindow[], picture: Uint8Array) {
    const { cols, rows, cell, s0, y0, has, color } = grid, near = new Int16Array(cols * rows).fill(-1), miss = new Float32Array(cols * rows).fill(9), known = Uint8Array.from(has);
    list.forEach((w, n) => {
      const hw = w.width / 2, hh = w.height / 2;
      for (let r = Math.max(0, Math.floor((w.y - hh - HALO - y0) / cell)); r <= Math.min(rows - 1, (w.y + hh + HALO - y0) / cell); r++) for (let c = Math.max(0, Math.floor((w.s - hw - HALO - s0) / cell)); c <= Math.min(cols - 1, (w.s + hw + HALO - s0) / cell); c++) {
        const away = Math.max(Math.abs(s0 + (c + 0.5) * cell - w.s) - hw, Math.abs(y0 + (r + 0.5) * cell - w.y) - hh), at = r * cols + c;
        if (away < miss[at]) { miss[at] = away; near[at] = n; }
        if (away < 0.16) known[at] = 0;
      }
    });
    // Plaster in place of the photographed windows.
    fillGaps(color, 3, cols, rows, known);
    const home = wall.members[0], planeAt = planes[home];
    for (const f of grid.faces) {
      if (isGround[f]) continue;
      const a = corner[f * 3] * 3, b = corner[f * 3 + 1] * 3, c = corner[f * 3 + 2] * 3;
      const sa = p[a] * wall.tx + p[a + 2] * wall.tz, sb = p[b] * wall.tx + p[b + 2] * wall.tz, sc = p[c] * wall.tx + p[c + 2] * wall.tz;
      let touched = false;
      paint(f, 1.6, (at, u, v, w) => {
        const s = sa * u + sb * v + sc * w, y = p[a + 1] * u + p[b + 1] * v + p[c + 1] * w, gx = (s - s0) / cell, gy = (y - y0) / cell, gi = Math.floor(gx), gj = Math.floor(gy);
        if (gi < 0 || gj < 0 || gi >= cols || gj >= rows) return;
        const n = near[gj * cols + gi];
        if (n < 0) return;
        if (u >= 0 && v >= 0 && w >= 0) touched = true; else if (owned[at]) return;
        const win = list[n], hw = win.width / 2, hh = win.height / 2, ds = s - win.s, dy = y - win.y, to = at * 4;
        picture[to] = byte(ds / (hw + HALO)); picture[to + 1] = byte(dy / (hh + HALO)); picture[to + 2] = win.code; picture[to + 3] = win.number;
        const keep = smooth(0.09, 0.2, Math.max(Math.abs(ds) - hw, Math.abs(dy) - hh));
        if (keep < 1) {
          const x = Math.min(cols - 1.001, Math.max(0, gx - 0.5)), z = Math.min(rows - 1.001, Math.max(0, gy - 0.5)), i = Math.floor(x), j = Math.floor(z), e = x - i, g = z - j, q = (j * cols + i) * 3, row = cols * 3;
          for (let k = 0; k < 3; k++) {
            const plain = (color[q + k] * (1 - e) + color[q + 3 + k] * e) * (1 - g) + (color[q + row + k] * (1 - e) + color[q + row + 3 + k] * e) * g;
            photo[to + k] = encode(plain + (LINEAR[photo[to + k]] - plain) * keep);
          }
        }
      });
      // Photographed reveals and sills become part of the wall; the window is drawn with depth of its own.
      if (touched && plane[f] !== home && !(plane[f] >= 0 && planes[plane[f]].kind === KIND.wall)) { plane[f] = home; planeAt.faces.push(f); }
    }
  }

  // ---- Smooth the shape, keep its edges
  if (parts.normals) smoothShape(p, corner, fn, area, faces, count, beside, edge, isGround, plane, planes, measureFace);
  mark('smoothing');

  // ---- Paving: only soft colour stays of the photo
  if (floor && fine && parts.ground) paveGround();
  mark('paving');
  function paveGround() {
    const { x0, z0, side } = floor!, size = Math.max(0.25, side / 96), cols = Math.ceil(side / size) + 1, soft = new Float32Array(cols * cols * 3), n = new Float32Array(cols * cols);
    const cellAt = (x: number, z: number) => Math.min(cols - 1, Math.max(0, Math.floor((z - z0) / size))) * cols + Math.min(cols - 1, Math.max(0, Math.floor((x - x0) / size)));
    for (let f = 0; f < faces; f++) {
      if (!isGround[f] || smeared[f]) continue;
      const a = corner[f * 3] * 3, b = corner[f * 3 + 1] * 3, c = corner[f * 3 + 2] * 3;
      paint(f, 0, (at, u, v, w) => {
        const to = at * 4, r = photo[to], g = photo[to + 1], bl = photo[to + 2];
        if (r + g + bl < 4) return;
        const q = cellAt(p[a] * u + p[b] * v + p[c] * w, p[a + 2] * u + p[b + 2] * v + p[c + 2] * w);
        soft[q * 3] += LINEAR[r]; soft[q * 3 + 1] += LINEAR[g]; soft[q * 3 + 2] += LINEAR[bl]; n[q]++;
      });
    }
    const known = new Uint8Array(cols * cols);
    for (let q = 0; q < n.length; q++) if (n[q] > 2) { known[q] = 1; for (let k = 0; k < 3; k++) soft[q * 3 + k] /= n[q]; }
    dayless(soft, known, cols);
    const plain = closeSpots(soft, known, cols, Math.max(1, Math.round(0.7 / size)));
    fillGaps(plain, 3, cols, cols, known);
    for (let k = 0; k < 2; k++) blur(plain, cols);
    for (let f = 0; f < faces; f++) {
      if (!isGround[f]) continue;
      const a = corner[f * 3] * 3, b = corner[f * 3 + 1] * 3, c = corner[f * 3 + 2] * 3;
      paint(f, 1.6, (at, u, v, w) => {
        if (owned[at] && (u < 0 || v < 0 || w < 0)) return;
        const x = Math.min(cols - 1.001, Math.max(0, (p[a] * u + p[b] * v + p[c] * w - x0) / size - 0.5)), z = Math.min(cols - 1.001, Math.max(0, (p[a + 2] * u + p[b + 2] * v + p[c + 2] * w - z0) / size - 0.5));
        const i = Math.floor(x), j = Math.floor(z), e = x - i, g = z - j, q = (j * cols + i) * 3, row = cols * 3, to = at * 4;
        for (let k = 0; k < 3; k++) photo[to + k] = encode((plain[q + k] * (1 - e) + plain[q + 3 + k] * e) * (1 - g) + (plain[q + row + k] * (1 - e) + plain[q + row + 3 + k] * e) * g);
        if (photo[to] + photo[to + 1] + photo[to + 2] < 4) photo[to] = photo[to + 1] = photo[to + 2] = 2;
      });
    }
  }

  // ---- No black between the pieces of photo, so it can have mipmaps
  const known = new Uint8Array(W * H);
  for (let i = 0; i < known.length; i++) known[i] = photo[i * 4] + photo[i * 4 + 1] + photo[i * 4 + 2] > 3 ? 1 : 0;
  fillGaps(photo, 4, W, H, known, 5);
  mark('gaps');

  const out = assemble(p, corner, index, uv, fn, area, faces, count, beside, isGround, plane, planes, floor, parts, site, input.center);
  mark('output');
  return { ...out, photo, windows: windowPicture, stats: { ms: performance.now() - started, parts: times, faces, planes: planes.length, windows: found, lumps: floor?.lumps ?? 0, texel } };
}

// ---------------------------------------------------------------- helpers

export const smooth = (from: number, to: number, v: number) => { const t = Math.min(1, Math.max(0, (v - from) / (to - from))); return t * t * (3 - 2 * t); };
const byte = (v: number) => Math.min(255, Math.max(0, Math.round((v * 0.5 + 0.5) * 255)));

/**
 * Midday sun and shade of the photo evened out: what lies in shade is lifted as a whole, so patterns of the paving
 * survive, and loses its blue. Fixed numbers, so tiles agree with each other.
 */
function dayless(color: Float32Array, known: Uint8Array, cols: number) {
  const light = (q: number) => 0.25 * color[q * 3] + 0.6 * color[q * 3 + 1] + 0.15 * color[q * 3 + 2], shade = new Float32Array(cols * cols);
  for (let r = 0; r < cols; r++) for (let c = 0; c < cols; c++) {
    let sum = 0, n = 0;
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const q = (r + v) * cols + c + u; if (r + v >= 0 && c + u >= 0 && r + v < cols && c + u < cols && known[q]) { sum += light(q); n++; } }
    shade[r * cols + c] = n ? smooth(0.19, 0.085, sum / n) : 0;
  }
  const warm = [1.12, 1.0, 0.78], grey = 0.35;
  for (let q = 0; q < known.length; q++) {
    if (!known[q]) continue;
    const was = Math.max(0.004, light(q)), lifted = was * (1 + 2.1 * shade[q]), to = 0.2 * Math.min(1.8, Math.max(0.45, (lifted / 0.2) ** 0.8));
    for (let k = 0; k < 3; k++) { let t = color[q * 3 + k] / was; t += (t * warm[k] - t) * shade[q]; t = Math.min(1.7, Math.max(0.5, t)); color[q * 3 + k] = to * (t + (1 - t) * grey); }
  }
}

/** Takes out dark streaks and spots narrower than about twice `reach` cells: shadows of people. */
function closeSpots(from: Float32Array, known: Uint8Array, cols: number, reach: number): Float32Array {
  const light = new Float32Array(cols * cols), pass = (src: Float32Array, sign: number) => {
    const mid = new Float32Array(src.length), out = new Float32Array(src.length);
    for (let r = 0; r < cols; r++) for (let c = 0; c < cols; c++) { let m = -Infinity; for (let k = Math.max(0, c - reach); k <= Math.min(cols - 1, c + reach); k++) if (known[r * cols + k]) m = Math.max(m, sign * src[r * cols + k]); mid[r * cols + c] = m; }
    for (let r = 0; r < cols; r++) for (let c = 0; c < cols; c++) { let m = -Infinity; for (let k = Math.max(0, r - reach); k <= Math.min(cols - 1, r + reach); k++) m = Math.max(m, mid[k * cols + c]); out[r * cols + c] = sign * m; }
    return out;
  };
  for (let i = 0; i < light.length; i++) light[i] = from[i * 3] * 0.25 + from[i * 3 + 1] * 0.6 + from[i * 3 + 2] * 0.15;
  const closed = pass(pass(light, 1), -1), out = Float32Array.from(from);
  for (let i = 0; i < light.length; i++) if (known[i] && closed[i] > light[i] * 1.06) known[i] = 0; // filled in from around
  return out;
}

function blur(grid: Float32Array, cols: number) {
  const row = new Float32Array(cols * 3);
  for (const [step, line] of [[3, cols * 3], [cols * 3, 3]]) for (let l = 0; l < cols; l++) {
    const from = l * line;
    for (let i = 0; i < cols; i++) for (let k = 0; k < 3; k++) { const at = from + i * step + k, a = i ? at - step : at, b = i < cols - 1 ? at + step : at; row[i * 3 + k] = (grid[a] + grid[at] * 2 + grid[b]) / 4; }
    for (let i = 0; i < cols; i++) for (let k = 0; k < 3; k++) grid[from + i * step + k] = row[i * 3 + k];
  }
}

/** The same corner appears once per piece of photo. Points every copy to the first one. */
function weld(p: Float32Array): Uint32Array {
  const count = p.length / 3, same = new Uint32Array(count), seen = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    const key = (Math.round(p[i * 3] * 200) + 2 ** 20) * 2 ** 32 + ((Math.round(p[i * 3 + 1] * 200) & 0xffff) * 65536 + (Math.round(p[i * 3 + 2] * 200) & 0xffff)), first = seen.get(key);
    if (first === undefined) { seen.set(key, i); same[i] = i; } else same[i] = first;
  }
  return same;
}

/** For every side of a face the face behind it, or -1; and the corners on an open edge. */
function neighbours(corner: Uint32Array, faces: number, count: number) {
  const beside = new Int32Array(faces * 3).fill(-1), edge = new Uint8Array(count), open = new Map<number, number>();
  for (let i = 0; i < corner.length; i++) {
    const a = corner[i], b = corner[i % 3 === 2 ? i - 2 : i + 1], key = a < b ? a * count + b : b * count + a, other = open.get(key);
    if (other === undefined) open.set(key, i);
    else { beside[i] = (other / 3) | 0; beside[other] = (i / 3) | 0; open.delete(key); }
  }
  for (const i of open.values()) { edge[corner[i]] = 1; edge[corner[i % 3 === 2 ? i - 2 : i + 1]] = 1; }
  return { beside, edge };
}

interface Floor { x0: number; z0: number; side: number; lumps: number; level(x: number, z: number): number; lump(x: number, z: number): boolean }

/**
 * Finds the level of the ground from the lowest surface around every spot, and what stands on it as a small separate lump:
 * people, stalls, cars. Kept: whatever is taller than 2.4 m, long like a wall, or belongs to a building or the parapet of a bridge.
 */
function levelGround(p: Float32Array, corner: Uint32Array, fn: Float32Array, area: Float32Array, faces: number, [cx, cy, cz]: [number, number, number], site: Site, lumpsToo: boolean): Floor {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < corner.length; i++) { const v = corner[i] * 3; x0 = Math.min(x0, p[v]); x1 = Math.max(x1, p[v]); z0 = Math.min(z0, p[v + 2]); z1 = Math.max(z1, p[v + 2]); }
  const side = Math.max(x1 - x0, z1 - z0, 1), size = Math.max(0.5, side / 80), cols = Math.ceil(side / size) + 1, all = cols * cols;
  const base = new Float32Array(all), onDeck = new Uint8Array(all), blocked = new Uint8Array(all), low = new Float32Array(all).fill(Infinity), high = new Float32Array(all).fill(-Infinity);
  for (let r = 0; r < cols; r++) for (let c = 0; c < cols; c++) {
    const x = x0 + (c + 0.5) * size + cx, z = z0 + (r + 0.5) * size + cz, ground = site.ground(x, z), deck = site.deck(x, z), at = r * cols + c;
    onDeck[at] = deck > ground + 1.5 ? 1 : 0;
    // The bridge model ends at the top of its parapet or roadway; the lowest surface near it decides.
    base[at] = (onDeck[at] ? deck : ground) - cy;
    if (site.near(x, z)) blocked[at] = 1;
    if (onDeck[at]) for (const [u, v] of [[1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]]) if (site.deck(x + u, z + v) < -100) blocked[at] = 1;
  }
  for (let f = 0; f < faces; f++) {
    if (area[f] < 1e-6) continue;
    const a = corner[f * 3] * 3, b = corner[f * 3 + 1] * 3, c = corner[f * 3 + 2] * 3, ax = (p[a] - x0) / size, az = (p[a + 2] - z0) / size, bx = (p[b] - x0) / size, bz = (p[b + 2] - z0) / size, dx = (p[c] - x0) / size, dz = (p[c + 2] - z0) / size;
    const whole = (bx - ax) * (dz - az) - (dx - ax) * (bz - az), steep = Math.abs(fn[f * 3 + 1]) < 0.15 || Math.abs(whole) < 1e-6;
    const c0 = Math.max(0, Math.floor(Math.min(ax, bx, dx))), c1 = Math.min(cols - 1, Math.floor(Math.max(ax, bx, dx))), r0 = Math.max(0, Math.floor(Math.min(az, bz, dz))), r1 = Math.min(cols - 1, Math.floor(Math.max(az, bz, dz)));
    const lowest = Math.min(p[a + 1], p[b + 1], p[c + 1]), highest = Math.max(p[a + 1], p[b + 1], p[c + 1]);
    for (let r = r0; r <= r1; r++) for (let q = c0; q <= c1; q++) {
      const at = r * cols + q;
      if (steep) { if (highest > base[at] - 1.5) high[at] = Math.max(high[at], highest); continue; }
      let v = ((q + 0.5 - ax) * (dz - az) - (dx - ax) * (r + 0.5 - az)) / whole, w = ((bx - ax) * (r + 0.5 - az) - (q + 0.5 - ax) * (bz - az)) / whole;
      const inside = v >= 0 && w >= 0 && v + w <= 1, y = Math.min(highest, Math.max(lowest, p[a + 1] * (1 - v - w) + p[b + 1] * v + p[c + 1] * w));
      if (y < base[at] - 1.8 || !inside && c1 - c0 > 1 && r1 - r0 > 1) continue;
      high[at] = Math.max(high[at], y);
      if (inside && y < base[at] + 3 && y < low[at]) low[at] = y;
    }
  }
  // Lowest around, then highest of those: small things vanish, slopes stay.
  const rest = new Float32Array(all);
  for (let i = 0; i < all; i++) rest[i] = low[i] === Infinity ? NaN : low[i] - base[i];
  const reach = Math.max(1, Math.round(1.9 / size)), opened = spread(spread(rest, cols, reach, -1), cols, reach, 1);
  let level = opened;
  for (let n = 0; n < 3; n++) {
    const next = new Float32Array(all);
    for (let r = 0; r < cols; r++) for (let c = 0; c < cols; c++) {
      let sum = 0, weight = 0;
      for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const h = r + v >= 0 && c + u >= 0 && r + v < cols && c + u < cols ? level[(r + v) * cols + c + u] : NaN; if (h === h) { const w = u || v ? 1 : 2; sum += h * w; weight += w; } }
      next[r * cols + c] = weight ? sum / weight : NaN;
    }
    level = next;
  }
  const rise = new Float32Array(all);
  for (let i = 0; i < all; i++) rise[i] = base[i] + (level[i] === level[i] ? level[i] : 0);
  const at = (x: number, z: number) => Math.min(cols - 1, Math.max(0, Math.floor((z - z0) / size))) * cols + Math.min(cols - 1, Math.max(0, Math.floor((x - x0) / size)));

  const lump = new Uint8Array(all);
  let lumps = 0;
  if (lumpsToo) {
    const mark = new Uint8Array(all);
    for (let i = 0; i < all; i++) if (!blocked[i] && level[i] === level[i] && high[i] > rise[i] + 0.2 && high[i] < rise[i] + 2.4) mark[i] = 1;
    for (let start = 0; start < all; start++) {
      if (mark[start] !== 1) continue;
      const list = [start]; mark[start] = 2;
      let top = 0, a0 = cols, a1 = 0, b0 = cols, b1 = 0, rim = false;
      for (let k = 0; k < list.length; k++) {
        const i = list[k], c = i % cols, r = (i - c) / cols;
        top = Math.max(top, high[i] - rise[i]); a0 = Math.min(a0, c); a1 = Math.max(a1, c); b0 = Math.min(b0, r); b1 = Math.max(b1, r);
        const wx = x0 + (c + 0.5) * size, wz = z0 + (r + 0.5) * size;
        if (wx < x0 + 0.6 || wz < z0 + 0.6 || wx > x1 - 0.6 || wz > z1 - 0.6) rim = true;
        for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) if (r + v >= 0 && c + u >= 0 && r + v < cols && c + u < cols) { const to = (r + v) * cols + c + u; if (mark[to] === 1) { mark[to] = 2; list.push(to); } }
      }
      const long = Math.max(a1 - a0, b1 - b0) * size + size, room = list.length * size * size;
      // Chairs, tables and people in front of a cafe form one low cluster.
      const low = top < 1.75;
      if (long > (low ? 11 : rim ? 4 : 6) || room > (low ? 45 : 16) || (long > 6 && room < long * 0.9)) continue;
      lumps++;
      for (const i of list) { const c = i % cols, r = (i - c) / cols; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) if (r + v >= 0 && c + u >= 0 && r + v < cols && c + u < cols) { const to = (r + v) * cols + c + u; if (!blocked[to]) lump[to] = 1; } }
    }
  }
  return {
    x0, z0, side, lumps, lump: (x, z) => lump[at(x, z)] === 1,
    level(x, z) {
      const gx = Math.min(cols - 1.001, Math.max(0, (x - x0) / size - 0.5)), gz = Math.min(cols - 1.001, Math.max(0, (z - z0) / size - 0.5)), i = Math.floor(gx), j = Math.floor(gz), u = gx - i, v = gz - j, q = j * cols + i;
      return (rise[q] * (1 - u) + rise[q + 1] * u) * (1 - v) + (rise[q + cols] * (1 - u) + rise[q + cols + 1] * u) * v;
    },
  };
}

/** Highest (sign 1) or lowest (sign -1) value within `reach` cells; unknown cells are left out. */
function spread(from: Float32Array, cols: number, reach: number, sign: number) {
  const mid = new Float32Array(from.length), out = new Float32Array(from.length);
  const best = (src: Float32Array, start: number, step: number, i: number) => { let m = NaN; for (let k = Math.max(0, i - reach); k <= Math.min(cols - 1, i + reach); k++) { const v = src[start + k * step]; if (v === v && !(sign * v <= sign * m)) m = v; } return m; };
  for (let r = 0; r < cols; r++) for (let c = 0; c < cols; c++) mid[r * cols + c] = best(from, r * cols, 1, c);
  for (let r = 0; r < cols; r++) for (let c = 0; c < cols; c++) out[r * cols + c] = best(mid, c, cols, r);
  return out;
}

/** Grows flat pieces from the largest faces. Walls take the direction of the building model where it agrees. */
function growPlanes(p: Float32Array, corner: Uint32Array, fn: Float32Array, area: Float32Array, faces: number, beside: Int32Array, skip: Uint8Array, [cx, , cz]: [number, number, number], site: Site, plane: Int32Array, planes: Plane[], slack: number, least: number) {
  const order = Uint32Array.from({ length: faces }, (_, i) => i).sort((a, b) => area[b] - area[a]), tried = new Uint8Array(faces);
  const settle = (at: Plane, list: number[]) => {
    let x = 0, y = 0, z = 0, sum = 0, mx = 0, my = 0, mz = 0;
    for (const f of list) {
      const w = area[f]; x += fn[f * 3] * w; y += fn[f * 3 + 1] * w; z += fn[f * 3 + 2] * w; sum += w;
      for (let k = 0; k < 3; k++) { const v = corner[f * 3 + k] * 3; mx += (p[v] * w) / 3; my += (p[v + 1] * w) / 3; mz += (p[v + 2] * w) / 3; }
    }
    const l = Math.hypot(x, y, z) || 1;
    at.nx = x / l; at.ny = y / l; at.nz = z / l; at.area = sum;
    mx /= sum; my /= sum; mz /= sum;
    if (Math.abs(at.ny) < 0.16) {
      const flat = Math.hypot(at.nx, at.nz); at.nx /= flat; at.nz /= flat; at.ny = 0;
      const wall = site.wall(mx + cx, mz + cz, at.nx, at.nz);
      if (wall) { at.nx = wall.nx; at.nz = wall.nz; }
    }
    at.d = at.nx * mx + at.ny * my + at.nz * mz;
  };
  const off = (at: Plane, f: number) => { let m = 0; for (let k = 0; k < 3; k++) { const v = corner[f * 3 + k] * 3; m = Math.max(m, Math.abs(p[v] * at.nx + p[v + 1] * at.ny + p[v + 2] * at.nz - at.d)); } return m; };
  const mark = new Int32Array(faces).fill(-1);
  /** Houses may be pressed flat; statues, columns and trees only where they are flat already. */
  const isHouse = (f: number) => { const v = corner[f * 3] * 3; return site.near(p[v] + cx, p[v + 2] + cz) !== 0; };
  let round = 0;
  for (const seed of order) {
    if (plane[seed] >= 0 || skip[seed] || tried[seed] || area[seed] < 1e-5) continue;
    if (area[seed] < least * 0.02) break;
    const at: Plane = { nx: fn[seed * 3], ny: fn[seed * 3 + 1], nz: fn[seed * 3 + 2], d: 0, kind: 0, area: 0, stone: 0, faces: [] };
    settle(at, [seed]);
    let list: number[] = [];
    const house = isHouse(seed), give = house ? slack : slack * 0.3;
    for (let pass = 0; pass < 2; pass++) {
      list = [seed]; mark[seed] = ++round;
      for (let i = 0; i < list.length; i++) for (let k = 0; k < 3; k++) {
        const f = beside[list[i] * 3 + k];
        if (f < 0 || mark[f] === round || plane[f] >= 0 || skip[f]) continue;
        const facing = fn[f * 3] * at.nx + fn[f * 3 + 1] * at.ny + fn[f * 3 + 2] * at.nz;
        if (facing < 0.7 && area[f] > 1e-5 && !(facing > 0.2 && area[f] < 0.06) || off(at, f) > give) continue;
        mark[f] = round; list.push(f);
      }
      settle(at, list);
    }
    if (at.area < (house ? least : least * 3) || at.ny < -0.3) { for (const f of list) tried[f] = 1; continue; }
    at.kind = Math.abs(at.ny) < 0.01 ? KIND.wall : KIND.free; at.faces = list;
    for (const f of list) plane[f] = planes.length;
    planes.push(at);
  }
}

// ---------------------------------------------------------------- walls

/** Planes in one line, looked at from outside: `s` runs to the right along (tx, tz), y up. */
interface Wall { nx: number; nz: number; d: number; tx: number; tz: number; members: number[]; area: number }
export interface WallGrid {
  cols: number; rows: number; cell: number; s0: number; y0: number; faces: number[];
  /** Linear colour of the photo, and where there is any. */
  color: Float32Array; has: Uint8Array;
}

function joinWalls(planes: Plane[]): Wall[] {
  // Rough dark stone has spots that only look like windows; towers keep those of the photo.
  const walls: Wall[] = [], order = planes.map((at, i) => ({ at, i })).filter(({ at }) => at.kind === KIND.wall && at.area > 5 && at.stone < 0.5).sort((a, b) => b.at.area - a.at.area);
  for (const { at, i } of order) {
    const home = walls.find((w) => w.nx * at.nx + w.nz * at.nz > 0.996 && Math.abs(w.d - at.d) < 0.4);
    if (home) { home.members.push(i); home.area += at.area; } else walls.push({ nx: at.nx, nz: at.nz, d: at.d, tx: at.nz, tz: -at.nx, members: [i], area: at.area });
  }
  return walls.filter((w) => w.area > 9);
}

function wallGrid(wall: Wall, texel: number, p: Float32Array, corner: Uint32Array, index: ArrayLike<number>, uv: ArrayLike<number>, fn: Float32Array, faces: number, isGround: Uint8Array, taken: Uint8Array, data: ArrayLike<number>, W: number, H: number): WallGrid | null {
  // Everything close to the plane and facing roughly the same way: also the glass and bars set back in it.
  const list: number[] = [];
  let s0 = Infinity, s1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let f = 0; f < faces; f++) {
    if (isGround[f] || taken[f] || fn[f * 3] * wall.nx + fn[f * 3 + 2] * wall.nz < -0.2) continue;
    let far = 0;
    for (let k = 0; k < 3; k++) { const v = corner[f * 3 + k] * 3; far = Math.max(far, Math.abs(p[v] * wall.nx + p[v + 2] * wall.nz - wall.d)); }
    if (far > 0.55) continue;
    list.push(f);
    for (let k = 0; k < 3; k++) { const v = corner[f * 3 + k] * 3, s = p[v] * wall.tx + p[v + 2] * wall.tz; s0 = Math.min(s0, s); s1 = Math.max(s1, s); y0 = Math.min(y0, p[v + 1]); y1 = Math.max(y1, p[v + 1]); }
  }
  // A face belongs to one wall only, the largest that reaches it.
  for (const f of list) taken[f] = 1;
  if (s1 - s0 < 1.5 || y1 - y0 < 2) return null;
  const cell = Math.min(0.14, Math.max(0.065, texel)), cols = Math.ceil((s1 - s0) / cell), rows = Math.ceil((y1 - y0) / cell);
  if (cols * rows > 500000) return null;
  const color = new Float32Array(cols * rows * 3), has = new Uint8Array(cols * rows), best = new Float32Array(cols * rows).fill(-1);
  for (const f of list) {
    const a = corner[f * 3] * 3, b = corner[f * 3 + 1] * 3, c = corner[f * 3 + 2] * 3, facing = fn[f * 3] * wall.nx + fn[f * 3 + 2] * wall.nz;
    if (facing < 0.25) continue;
    const ax = (p[a] * wall.tx + p[a + 2] * wall.tz - s0) / cell, ay = (p[a + 1] - y0) / cell, bx = (p[b] * wall.tx + p[b + 2] * wall.tz - s0) / cell, by = (p[b + 1] - y0) / cell, dx = (p[c] * wall.tx + p[c + 2] * wall.tz - s0) / cell, dy = (p[c + 1] - y0) / cell, whole = (bx - ax) * (dy - ay) - (dx - ax) * (by - ay);
    if (Math.abs(whole) < 1e-4) continue;
    const ua = index[f * 3] * 2, ub = index[f * 3 + 1] * 2, uc = index[f * 3 + 2] * 2;
    for (let r = Math.max(0, Math.floor(Math.min(ay, by, dy))); r <= Math.min(rows - 1, Math.max(ay, by, dy)); r++) for (let q = Math.max(0, Math.floor(Math.min(ax, bx, dx))); q <= Math.min(cols - 1, Math.max(ax, bx, dx)); q++) {
      const v = ((q + 0.5 - ax) * (dy - ay) - (dx - ax) * (r + 0.5 - ay)) / whole, w = ((bx - ax) * (r + 0.5 - ay) - (q + 0.5 - ax) * (by - ay)) / whole, u = 1 - v - w, at = r * cols + q;
      if (v < -1e-3 || w < -1e-3 || u < -1e-3 || facing <= best[at]) continue;
      const x = Math.min(W - 1, Math.max(0, Math.floor((uv[ua] * u + uv[ub] * v + uv[uc] * w) * W))), y = Math.min(H - 1, Math.max(0, Math.floor((uv[ua + 1] * u + uv[ub + 1] * v + uv[uc + 1] * w) * H))), from = (y * W + x) * 4;
      if (data[from] + data[from + 1] + data[from + 2] < 4) continue;
      best[at] = facing; has[at] = 1; color[at * 3] = LINEAR[data[from]]; color[at * 3 + 1] = LINEAR[data[from + 1]]; color[at * 3 + 2] = LINEAR[data[from + 2]];
    }
  }
  return { cols, rows, cell, s0, y0, faces: list, color, has };
}

// ---------------------------------------------------------------- shape

/** Flat pieces become flat; everything else loses its waves but keeps its edges (two-sided filter on the directions of faces). */
function smoothShape(p: Float32Array, corner: Uint32Array, fn: Float32Array, area: Float32Array, faces: number, count: number, beside: Int32Array, edge: Uint8Array, isGround: Uint8Array, plane: Int32Array, planes: Plane[], measure: (f: number) => void) {
  const before = Float32Array.from(p), held = new Uint8Array(count);
  for (let i = 0; i < corner.length; i++) if (isGround[(i / 3) | 0]) held[corner[i]] = 1;
  for (let v = 0; v < count; v++) if (edge[v]) held[v] = 1;
  const shift = new Float32Array(p.length), weight = new Float32Array(count);
  const apply = (most: number) => {
    for (let v = 0; v < count; v++) {
      if (!weight[v] || held[v]) continue;
      let x = p[v * 3] + shift[v * 3] / weight[v] - before[v * 3], y = p[v * 3 + 1] + shift[v * 3 + 1] / weight[v] - before[v * 3 + 1], z = p[v * 3 + 2] + shift[v * 3 + 2] / weight[v] - before[v * 3 + 2];
      const l = Math.hypot(x, y, z), k = l > most ? most / l : 1;
      p[v * 3] = before[v * 3] + x * k; p[v * 3 + 1] = before[v * 3 + 1] + y * k; p[v * 3 + 2] = before[v * 3 + 2] + z * k;
    }
    shift.fill(0); weight.fill(0);
  };
  for (let n = 0; n < 4; n++) {
    for (let f = 0; f < faces; f++) {
      if (plane[f] < 0) continue;
      const at = planes[plane[f]];
      for (let k = 0; k < 3; k++) {
        const v = corner[f * 3 + k], off = (p[v * 3] * at.nx + p[v * 3 + 1] * at.ny + p[v * 3 + 2] * at.nz - at.d) * area[f];
        shift[v * 3] -= at.nx * off; shift[v * 3 + 1] -= at.ny * off; shift[v * 3 + 2] -= at.nz * off; weight[v] += area[f];
      }
    }
    apply(0.5);
  }
  for (let f = 0; f < faces; f++) if (plane[f] < 0 && !isGround[f]) measure(f);
  // Directions of the remaining faces, averaged with those neighbours that already face nearly the same way.
  let now = Float32Array.from(fn);
  for (let f = 0; f < faces; f++) if (plane[f] >= 0) { const at = planes[plane[f]]; now[f * 3] = at.nx; now[f * 3 + 1] = at.ny; now[f * 3 + 2] = at.nz; }
  for (let n = 0; n < 4; n++) {
    const next = Float32Array.from(now);
    for (let f = 0; f < faces; f++) {
      if (plane[f] >= 0 || isGround[f]) continue;
      let x = now[f * 3] * area[f], y = now[f * 3 + 1] * area[f], z = now[f * 3 + 2] * area[f];
      for (let k = 0; k < 3; k++) {
        const g = beside[f * 3 + k];
        if (g < 0) continue;
        const d = now[f * 3] * now[g * 3] + now[f * 3 + 1] * now[g * 3 + 1] + now[f * 3 + 2] * now[g * 3 + 2];
        if (d < 0.3) continue;
        const w = area[g] * Math.exp((d - 1) / 0.12);
        x += now[g * 3] * w; y += now[g * 3 + 1] * w; z += now[g * 3 + 2] * w;
      }
      const l = Math.hypot(x, y, z);
      if (l > 1e-9) { next[f * 3] = x / l; next[f * 3 + 1] = y / l; next[f * 3 + 2] = z / l; }
    }
    now = next;
  }
  const flat = new Uint8Array(count);
  for (let i = 0; i < corner.length; i++) if (plane[(i / 3) | 0] >= 0) flat[corner[i]] = 1;
  for (let n = 0; n < 4; n++) {
    for (let f = 0; f < faces; f++) {
      if (plane[f] >= 0 || isGround[f] || area[f] < 1e-7) continue;
      const a = corner[f * 3], b = corner[f * 3 + 1], c = corner[f * 3 + 2], mx = (p[a * 3] + p[b * 3] + p[c * 3]) / 3, my = (p[a * 3 + 1] + p[b * 3 + 1] + p[c * 3 + 1]) / 3, mz = (p[a * 3 + 2] + p[b * 3 + 2] + p[c * 3 + 2]) / 3;
      for (const v of [a, b, c]) {
        if (flat[v]) continue;
        const off = (now[f * 3] * (mx - p[v * 3]) + now[f * 3 + 1] * (my - p[v * 3 + 1]) + now[f * 3 + 2] * (mz - p[v * 3 + 2])) * area[f];
        shift[v * 3] += now[f * 3] * off; shift[v * 3 + 1] += now[f * 3 + 1] * off; shift[v * 3 + 2] += now[f * 3 + 2] * off; weight[v] += area[f];
      }
    }
    apply(0.22);
  }
  fn.set(now);
}

/** Splits corners where materials or sharp edges meet and writes the finished arrays. */
function assemble(p: Float32Array, corner: Uint32Array, index: ArrayLike<number>, uv: ArrayLike<number>, fn: Float32Array, area: Float32Array, faces: number, count: number, beside: Int32Array, isGround: Uint8Array, plane: Int32Array, planes: Plane[], floor: Floor | null, parts: Parts, site: Site, center: [number, number, number]) {
  // Faces around every corner.
  const start = new Uint32Array(count + 1);
  for (let i = 0; i < corner.length; i++) start[corner[i] + 1]++;
  for (let v = 0; v < count; v++) start[v + 1] += start[v];
  const fill = Uint32Array.from(start), around = new Uint32Array(corner.length);
  for (let i = 0; i < corner.length; i++) around[fill[corner[i]]++] = (i / 3) | 0;

  const made = new Map<number, number>(), position: number[] = [], normal: number[] = [], uvs: number[] = [], kinds: number[] = [], out = new Uint32Array(corner.length);
  let used = 0;
  for (let f = 0; f < faces; f++) {
    const home = plane[f], at = home >= 0 ? planes[home] : null, kind = isGround[f] && parts.ground ? KIND.ground : at ? at.kind : KIND.free;
    // Triangles pressed flat take no room; leave them out.
    if (area[f] < 1e-7) continue;
    for (let k = 0; k < 3; k++) {
      const i = index[f * 3 + k], v = corner[f * 3 + k];
      let x = fn[f * 3], y = fn[f * 3 + 1], z = fn[f * 3 + 2];
      if (isGround[f] && floor) {
        const px = p[v * 3], pz = p[v * 3 + 2], e = 1.5;
        x = -0.7 * (floor.level(px + e, pz) - floor.level(px - e, pz)) / (2 * e); z = -0.7 * (floor.level(px, pz + e) - floor.level(px, pz - e)) / (2 * e); y = 1;
      } else if (!at || !parts.normals) {
        // Crisp ledges on houses, soft statues and trees.
        const ex = x, ey = y, ez = z, crease = !parts.normals ? -1 : site.near(p[v * 3] + center[0], p[v * 3 + 2] + center[2]) ? 0.72 : 0.1; x = y = z = 0;
        for (let j = start[v]; j < start[v + 1]; j++) { const g = around[j], d = fn[g * 3] * ex + fn[g * 3 + 1] * ey + fn[g * 3 + 2] * ez; if (d > crease) { x += fn[g * 3] * area[g]; y += fn[g * 3 + 1] * area[g]; z += fn[g * 3 + 2] * area[g]; } }
      }
      const l = Math.hypot(x, y, z) || 1, nx = Math.round((x / l) * 127), ny = Math.round((y / l) * 127), nz = Math.round((z / l) * 127), stone = at ? Math.round(at.stone * 15) : 0;
      // Corner, direction to a 64th, and material make one number.
      const key = ((i * 128 + ((nx + 127) >> 1)) * 128 + ((ny + 127) >> 1)) * 1024 + ((nz + 127) >> 1) * 8 + kind;
      let to = made.get(key);
      if (to === undefined) {
        made.set(key, to = kinds.length / 4);
        position.push(p[v * 3], p[v * 3 + 1], p[v * 3 + 2]); normal.push(nx, ny, nz, 0); uvs.push(uv[i * 2], uv[i * 2 + 1]); kinds.push(kind, stone * 17, 0, 0);
      }
      out[used++] = to;
    }
  }
  // A strip hanging down along open edges of the ground: neighbouring tiles may differ by a few centimetres.
  const strip: number[] = [];
  if (floor) for (let i = 0; i < corner.length; i++) {
    const f = (i / 3) | 0;
    if (beside[i] >= 0 || !isGround[f] || area[f] < 1e-7) continue;
    const j = i % 3 === 2 ? i - 2 : i + 1, at = kinds.length / 4;
    for (const [k, fall] of [[i, 0], [j, 0], [i, 0.3], [j, 0.3]]) { const v = corner[k] * 3, q = index[k] * 2; position.push(p[v], p[v + 1] - fall, p[v + 2]); normal.push(0, 127, 0, 0); uvs.push(uv[q], uv[q + 1]); kinds.push(parts.ground ? KIND.ground : KIND.free, 0, 0, 0); }
    strip.push(at, at + 2, at + 1, at + 1, at + 2, at + 3);
  }
  const whole = new Uint32Array(used + strip.length);
  whole.set(out.subarray(0, used)); whole.set(strip, used);
  return { position: Float32Array.from(position), normal: Int8Array.from(normal), uv: Float32Array.from(uvs), kind: Uint8Array.from(kinds), index: whole };
}
