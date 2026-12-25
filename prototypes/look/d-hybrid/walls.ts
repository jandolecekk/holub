import type { City } from '../../../src/city/load.ts';
import { nearGate } from './bridge.ts';
import { CELLS, type Piece, type Survey } from './survey.ts';

/** All walls of the simple model that lie in one plane. `u` runs along the wall, `h` is height; both in bins. */
interface Wall {
  nx: number; nz: number; off: number; from: number; bins: number; low: number; rows: number;
  bottom: Float32Array; top: Float32Array; samples: (number[] | undefined)[]; target: Float32Array; color: Float32Array;
}
const BIN = 1, ROW = 0.4, NEAR = 1.0, HASH = 3;

export interface Backing { position: number[]; normal: number[]; color: number[]; run: number[] }

/** Vertical planes of the simple buildings inside the area. */
function findWalls(city: City, inside: (x: number, z: number) => boolean) {
  const p = city.buildings.attributes.position.array, groups = new Map<string, { nx: number; nz: number; off: number; list: number[] }>();
  for (let t = 0; t < p.length; t += 9) {
    if (!inside(p[t], p[t + 2])) continue;
    const ux = p[t + 3] - p[t], uy = p[t + 4] - p[t + 1], uz = p[t + 5] - p[t + 2], vx = p[t + 6] - p[t], vy = p[t + 7] - p[t + 1], vz = p[t + 8] - p[t + 2];
    let nx = uy * vz - uz * vy, nz = ux * vy - uy * vx; const ny = uz * vx - ux * vz, l = Math.hypot(nx, ny, nz);
    if (l < 0.02 || Math.abs(ny) / l > 0.06) continue;
    const f = Math.hypot(nx, nz); nx /= f; nz /= f;
    const off = nx * p[t] + nz * p[t + 2], angle = Math.round((Math.atan2(nz, nx) * 180) / Math.PI / 1.5);
    let home;
    for (let a = -1; a <= 1 && !home; a++) for (let o = -1; o <= 1 && !home; o++) { const g = groups.get(`${angle + a},${Math.round(off / 0.35) + o}`); if (g && g.nx * nx + g.nz * nz > 0.9995 && [0, 3, 6].every((k) => Math.abs(g.nx * p[t + k] + g.nz * p[t + k + 2] - g.off) < 0.2)) home = g; }
    if (!home) groups.set(`${angle},${Math.round(off / 0.35)}`, home = { nx, nz, off, list: [] });
    home.list.push(t);
  }
  const walls: Wall[] = [];
  for (const { nx, nz, off, list } of groups.values()) {
    let from = Infinity, to = -Infinity, low = Infinity, high = -Infinity;
    for (const t of list) for (let k = 0; k < 9; k += 3) { const u = -nz * p[t + k] + nx * p[t + k + 2]; from = Math.min(from, u); to = Math.max(to, u); low = Math.min(low, p[t + k + 1]); high = Math.max(high, p[t + k + 1]); }
    if (to - from < 1.2 || high - low < 2) continue;
    const bins = Math.ceil((to - from) / BIN), rows = Math.ceil((high - low + 1.5) / ROW), bottom = new Float32Array(bins).fill(Infinity), top = new Float32Array(bins).fill(-Infinity);
    for (const t of list) {
      const us = [0, 3, 6].map((k) => -nz * p[t + k] + nx * p[t + k + 2] - from), a = Math.min(...us), b = Math.max(...us), ys = [p[t + 1], p[t + 4], p[t + 7]];
      for (let i = Math.max(0, Math.floor(a / BIN + 0.2)); i <= Math.min(bins - 1, Math.ceil(b / BIN - 0.2) - 1); i++) {
        // Height of the triangle over the middle of this bin.
        const u = Math.min(b, Math.max(a, (i + 0.5) * BIN)), hits: number[] = [];
        for (let k = 0; k < 3; k++) { const m = (k + 1) % 3, s = us[k], e = us[m]; if ((s <= u && e >= u) || (s >= u && e <= u)) hits.push(Math.abs(e - s) < 1e-3 ? Math.max(ys[k], ys[m]) : ys[k] + ((ys[m] - ys[k]) * (u - s)) / (e - s), Math.abs(e - s) < 1e-3 ? Math.min(ys[k], ys[m]) : ys[k] + ((ys[m] - ys[k]) * (u - s)) / (e - s)); }
        for (const h of hits) { bottom[i] = Math.min(bottom[i], h); top[i] = Math.max(top[i], h); }
      }
    }
    walls.push({ nx, nz, off, from, bins, low: low - 0.5, rows, bottom, top, samples: new Array(bins * rows), target: new Float32Array(bins * rows).fill(NaN), color: new Float32Array(bins * 4) });
  }
  return walls;
}

/**
 * Pulls the wavy photographed facades straight. Along each wall and for each height the usual distance from the plane is found first,
 * so cornices, ledges and set-back ground floors stay, but as clean straight lines. Works on copies: `position` and `normal` are changed in place.
 */
export function straighten(city: City, pieces: (Piece & { normal: Int8Array })[], survey: Survey, flatten: boolean): Backing {
  const { x0, z0, side } = survey.area, inside = (x: number, z: number) => x > x0 && z > z0 && x < x0 + side && z < z0 + side;
  const walls = findWalls(city, inside), hash = new Map<number, number[]>(), key = (a: number, b: number) => a * 4096 + b;
  walls.forEach((w, n) => {
    for (let i = 0; i < w.bins; i++) if (w.top[i] > -Infinity) for (let s = 0; s < 1; s += 0.5) for (const d of [-2.4, -1.2, 0, 1.2]) {
      const u = w.from + (i + s) * BIN, x = w.nx * (w.off + d) - w.nz * u, z = w.nz * (w.off + d) + w.nx * u, k = key(Math.floor((x - x0) / HASH) + 4, Math.floor((z - z0) / HASH) + 4), list = hash.get(k);
      if (!list) hash.set(k, [n]); else if (!list.includes(n)) list.push(n);
    }
  });
  /** Place of a point on a wall, or false if it does not belong to it. */
  const spot = { u: 0, h: 0, d: 0, i: 0, j: 0 };
  const on = (w: Wall, x: number, y: number, z: number) => {
    spot.d = w.nx * x + w.nz * z - w.off;
    if (Math.abs(spot.d) > NEAR) return false;
    spot.u = (-w.nz * x + w.nx * z - w.from) / BIN; spot.i = Math.floor(spot.u);
    if (spot.u < -0.3 || spot.u > w.bins + 0.3) return false;
    spot.i = Math.min(w.bins - 1, Math.max(0, spot.i));
    if (y > w.top[spot.i] + 0.5 || y < w.bottom[spot.i] - 0.8) return false;
    spot.h = (y - w.low) / ROW; spot.j = Math.floor(spot.h);
    return spot.j >= 0 && spot.j < w.rows;
  };
  const near = (x: number, z: number) => hash.get(key(Math.floor((x - x0) / HASH) + 4, Math.floor((z - z0) / HASH) + 4));
  const linear = (v: number) => (v / 255) ** 2.2;

  for (const { position: p, index, uv, normal, x: cx, y: cy, z: cz, reach, picture } of pieces) {
    if (cx < x0 - reach || cz < z0 - reach || cx > x0 + side + reach || cz > z0 + side + reach) continue;
    for (let t = 0; t < index.length; t += 3) {
      const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
      const x = (p[a] + p[b] + p[c]) / 3 + cx, y = (p[a + 1] + p[b + 1] + p[c + 1]) / 3 + cy, z = (p[a + 2] + p[b + 2] + p[c + 2]) / 3 + cz, list = near(x, z);
      if (!list) continue;
      const v = index[t], nx = normal[v * 4] / 127, nz = normal[v * 4 + 2] / 127;
      for (const n of list) {
        const w = walls[n];
        if (Math.abs(nx * w.nx + nz * w.nz) < 0.55 || !on(w, x, y, z)) continue;
        const at = spot.j * w.bins + spot.i, bin = spot.i; (w.samples[at] ??= []).push(spot.d);
        const above = y - survey.ground(x, z);
        if (above > 4.5 && above < 11) {
          const px = Math.min(picture.width - 1, Math.max(0, Math.floor(uv[v * 2] * picture.width))), py = Math.min(picture.height - 1, Math.max(0, Math.floor(uv[v * 2 + 1] * picture.height))), k = (py * picture.width + px) * picture.step;
          const r = linear(picture.data[k]), g = linear(picture.data[k + 1]), bl = linear(picture.data[k + 2]), l = 0.25 * r + 0.6 * g + 0.15 * bl;
          if (l > 0.01) { const m = (0.54 * l ** 0.77) / l; w.color[bin * 4] += r * m; w.color[bin * 4 + 1] += g * m; w.color[bin * 4 + 2] += bl * m; w.color[bin * 4 + 3]++; }
        }
      }
    }
  }
  // The usual distance at each height, taken over 4 m to both sides.
  for (const w of walls) for (let j = 0; j < w.rows; j++) for (let i = 0; i < w.bins; i++) {
    if (w.top[i] === -Infinity) continue;
    const all: number[] = [];
    for (let k = Math.max(0, i - 4); k <= Math.min(w.bins - 1, i + 4); k++) { const s = w.samples[j * w.bins + k]; if (s) for (const v of s) all.push(v); }
    if (all.length < 5) continue;
    all.sort((a, b) => a - b); w.target[j * w.bins + i] = all[all.length >> 1];
  }
  const target = (w: Wall, u: number, h: number) => {
    const a = Math.min(w.bins - 1, Math.max(0, u - 0.5)), b = Math.min(w.rows - 1, Math.max(0, h - 0.5)), i = Math.floor(a), j = Math.floor(b); let sum = 0, all = 0;
    for (let m = 0; m < 2; m++) for (let n = 0; n < 2; n++) {
      const v = w.target[Math.min(w.rows - 1, j + m) * w.bins + Math.min(w.bins - 1, i + n)], f = (m ? b - j : 1 - b + j) * (n ? a - i : 1 - a + i) + 1e-6;
      if (v === v) { sum += v * f; all += f; }
    }
    return all > 1e-5 ? sum / all : NaN;
  };
  if (flatten) for (const { position: p, normal, index, x: cx, y: cy, z: cz, reach } of pieces) {
    if (cx < x0 - reach || cz < z0 - reach || cx > x0 + side + reach || cz > z0 + side + reach) continue;
    const pull = new Float32Array(p.length / 3), face = new Int16Array(p.length / 3).fill(-1); let any = false;
    for (let v = 0; v < pull.length; v++) {
      let x = p[v * 3] + cx, z = p[v * 3 + 2] + cz; const y = p[v * 3 + 1] + cy, list = near(x, z);
      if (!list) continue;
      for (const n of list) {
        const w = walls[n];
        if (!on(w, x, y, z)) continue;
        const goal = target(w, spot.u, spot.h);
        if (goal !== goal) continue;
        const rest = spot.d - goal, far = Math.abs(rest), hold = far < 0.55 ? 1 : far > 0.95 ? 0 : 1 - (far - 0.55) / 0.4;
        // A tenth of the unevenness stays, dead flat plaster looks fake.
        const move = -rest * 0.9 * hold;
        x += w.nx * move; z += w.nz * move; any = true;
        const facing = (normal[v * 4] * w.nx + normal[v * 4 + 2] * w.nz) / 127;
        if (hold > pull[v] && Math.abs(facing) > 0.5) { pull[v] = hold; face[v] = facing > 0 ? n : -2 - n; }
      }
      p[v * 3] = x - cx; p[v * 3 + 2] = z - cz;
    }
    if (any) newNormals(p, normal, index, (v) => { const n = face[v]; if (n === -1 || pull[v] <= 0) return null; const w = walls[n >= 0 ? n : -2 - n], s = n >= 0 ? 1 : -1; return [w.nx * s, w.nz * s, 0.7 * pull[v]]; });
  }

  // A plain ground floor wherever a stall stood in front of the wall and the photo has nothing left behind it.
  const UP = 10, covered = walls.map((w) => new Uint8Array(w.bins * UP)), foot = walls.map((w) => Float32Array.from({ length: w.bins }, (_, i) => { const u = w.from + (i + 0.5) * BIN; return survey.ground(w.nx * w.off - w.nz * u, w.nz * w.off + w.nx * u); }));
  // The simple model does not always wind its walls outwards: the open side is the front.
  const front = walls.map((w) => {
    let vote = 0;
    for (let i = 0; i < w.bins; i++) for (const d of [0.7, 1.3, 2]) for (const s of [1, -1]) { const u = w.from + (i + 0.5) * BIN; if (survey.open(w.nx * (w.off + d * s) - w.nz * u, w.nz * (w.off + d * s) + w.nx * u)) vote += s; }
    return vote < 0 ? -1 : 1;
  });
  const isCut = (x: number, y: number, z: number) => { const c = Math.floor(((x - x0) / side) * CELLS), r = Math.floor(((z - z0) / side) * CELLS), k = (r * CELLS + c) * 4; return c >= 0 && r >= 0 && c < CELLS && r < CELLS && y < survey.cut[k] && y > survey.cut[k + 1]; };
  for (const { position: p, index, x: cx, y: cy, z: cz, reach } of pieces) {
    if (cx < x0 - reach || cz < z0 - reach || cx > x0 + side + reach || cz > z0 + side + reach) continue;
    for (let t = 0; t < index.length; t += 3) {
      const v = [0, 1, 2].map((k) => { const i = index[t + k] * 3; return [p[i] + cx, p[i + 1] + cy, p[i + 2] + cz]; });
      const list = near((v[0][0] + v[1][0] + v[2][0]) / 3, (v[0][2] + v[1][2] + v[2][2]) / 3);
      if (!list) continue;
      // A few points of each triangle are enough: triangles here are about as large as the squares counted.
      for (const [a, b] of [[0.34, 0.33], [0.8, 0.1], [0.1, 0.8], [0.1, 0.1], [0.45, 0.45], [0.45, 0.1], [0.1, 0.45]]) {
        const c = 1 - a - b, x = v[0][0] * a + v[1][0] * b + v[2][0] * c, y = v[0][1] * a + v[1][1] * b + v[2][1] * c, z = v[0][2] * a + v[1][2] * b + v[2][2] * c;
        if (isCut(x, y, z)) continue;
        for (const n of list) {
          const w = walls[n], d = (w.nx * x + w.nz * z - w.off) * front[n], i = Math.floor(-w.nz * x + w.nx * z - w.from);
          if (d < -2.6 || d > 1 || i < 0 || i >= w.bins) continue;
          const j = Math.floor((y - foot[n][i]) / 0.45);
          if (j >= 0 && j < UP) covered[n][j * w.bins + i] = 1;
        }
      }
    }
  }
  const out: Backing = { position: [], normal: [], color: [], run: [] };
  for (const [n, w] of walls.entries()) {
    const needs = new Uint8Array(w.bins);
    const s = front[n], place = (i: number, out: number) => { const u = w.from + i * BIN, d = out * s; return [w.nx * (w.off + d) - w.nz * u, w.nz * (w.off + d) + w.nx * u] as const; };
    for (let i = 0; i < w.bins; i++) {
      if (w.top[i] === -Infinity) continue;
      const g = foot[n][i];
      if (w.bottom[i] > g + 2 || w.top[i] < g + 3) continue;
      if (![0.6, 1.2, 2].some((d) => survey.open(...place(i + 0.5, d))) || nearGate(...place(i + 0.5, 0))) continue;
      let missing = 0;
      for (let j = 1; j < UP - 1; j++) if (!covered[n][j * w.bins + i] && !(i > 0 && covered[n][j * w.bins + i - 1] && i < w.bins - 1 && covered[n][j * w.bins + i + 1])) missing++;
      if (missing > 3) needs[i] = 1;
    }
    const wanted = needs.map((_, i) => (w.top[i] > -Infinity && (needs[i] || needs[i - 1] || needs[i + 1]) ? 1 : 0));
    const mean = [0, 0, 0, 0];
    for (let i = 0; i < w.bins; i++) for (let k = 0; k < 4; k++) mean[k] += w.color[i * 4 + k];
    const paint = (i: number) => {
      const sum = [0, 0, 0, 0];
      for (let k = Math.max(0, i - 3); k <= Math.min(w.bins - 1, i + 3); k++) for (let c = 0; c < 4; c++) sum[c] += w.color[k * 4 + c];
      const from = sum[3] > 6 ? sum : mean[3] > 6 ? mean : [0.3, 0.27, 0.22, 1];
      return [from[0] / from[3], from[1] / from[3], from[2] / from[3]];
    };
    for (let i = 0; i < w.bins; i++) {
      if (!wanted[i]) continue;
      const depth = (m: number) => { const goal = target(w, m, (survey.ground(...place(m, 0.8)) + 4.8 - w.low) / ROW); return (goal === goal ? Math.min(0.4, Math.max(-0.5, goal * s)) : 0) - 0.12; };
      const ends = [i, i + 1].map((m) => { const [x, z] = place(m, depth(m)), g = survey.ground(...place(m, 0.8)); return { x, z, g, top: Math.min(5.3, w.top[i] - g), c: paint(Math.min(w.bins - 1, m)), run: m * BIN + w.from * 0.37 }; });
      for (const [e, up] of (s > 0 ? [[0, 0], [1, 1], [1, 0], [0, 0], [0, 1], [1, 1]] : [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]])) {
        const q = ends[e];
        out.position.push(q.x, q.g + (up ? q.top : -0.3), q.z); out.normal.push(w.nx * s, 0, w.nz * s); out.color.push(...q.c); out.run.push(q.run, up ? q.top : -0.3);
      }
    }
  }
  return out;
}

/** Smooth normals after moving corners. `wall` may pull a normal towards that of its wall. */
function newNormals(p: Float32Array, normal: Int8Array, index: ArrayLike<number>, wall: (v: number) => number[] | null) {
  const count = p.length / 3, same = new Uint32Array(count), seen = new Map<number, number>(), sum = new Float32Array(p.length);
  for (let i = 0; i < count; i++) {
    const k = (Math.round(p[i * 3] * 200) + 2 ** 20) * 2 ** 32 + ((Math.round(p[i * 3 + 1] * 200) & 0xffff) * 65536 + (Math.round(p[i * 3 + 2] * 200) & 0xffff)), first = seen.get(k);
    if (first === undefined) { seen.set(k, i); same[i] = i; } else same[i] = first;
  }
  for (let t = 0; t < index.length; t += 3) {
    const a = same[index[t]] * 3, b = same[index[t + 1]] * 3, c = same[index[t + 2]] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const v of [a, b, c]) { sum[v] += nx; sum[v + 1] += ny; sum[v + 2] += nz; }
  }
  for (let i = 0; i < count; i++) {
    const s = same[i] * 3, l = Math.hypot(sum[s], sum[s + 1], sum[s + 2]) || 1, w = wall(i); let x = sum[s] / l, y = sum[s + 1] / l, z = sum[s + 2] / l;
    if (w) { x += (w[0] - x) * w[2]; y -= y * w[2]; z += (w[1] - z) * w[2]; const m = Math.hypot(x, y, z) || 1; x /= m; y /= m; z /= m; }
    normal[i * 4] = x * 127; normal[i * 4 + 1] = y * 127; normal[i * 4 + 2] = z * 127;
  }
}
