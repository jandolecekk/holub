import type { HeightField } from './height-field.ts';
import type { Water } from './load.ts';

/** Metres per cell of the flow grid. */
const CELL = 10;

/** Edges of all rings, sorted into bands of BAND metres from north to south, so a point is only held against its own band. */
interface Banks { first: number; bands: { ring: number; edges: number[] }[][]; outer: number }
const BAND = 8, known = new WeakMap<Water, Banks>();

function banksOf(water: Water): Banks {
  const rings = [...water.outer, ...water.inner]; let min = Infinity, max = -Infinity;
  for (const ring of rings) for (const [, z] of ring) { min = Math.min(min, z); max = Math.max(max, z); }
  const first = Math.floor(min / BAND), bands: Banks['bands'] = Array.from({ length: rings.length ? Math.floor(max / BAND) - first + 1 : 0 }, () => []);
  rings.forEach((points, ring) => {
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [ax, az] = points[i], [bx, bz] = points[j];
      if (az === bz) continue; // runs west to east: no point lies beside it
      for (let b = Math.floor(Math.min(az, bz) / BAND) - first, last = Math.floor(Math.max(az, bz) / BAND) - first; b <= last; b++) {
        const band = bands[b];
        if (band.at(-1)?.ring !== ring) band.push({ ring, edges: [] });
        band.at(-1)!.edges.push(ax, az, bx, bz);
      }
    }
  });
  return { first, bands, outer: water.outer.length };
}

/** Whether a point lies in water: inside an outer ring and on no island. Exact. The rings must not change afterwards. */
export function isWater(water: Water, x: number, z: number): boolean {
  let banks = known.get(water);
  if (!banks) known.set(water, (banks = banksOf(water)));
  let wet = false;
  for (const { ring, edges } of banks.bands[Math.floor(z / BAND) - banks.first] ?? []) {
    const island = ring >= banks.outer;
    if (island && !wet) return false; // outer rings come first
    if (!island && wet) continue;
    let inside = false;
    for (let i = 0; i < edges.length; i += 4) {
      const ax = edges[i], az = edges[i + 1], bx = edges[i + 2], bz = edges[i + 3];
      if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
    }
    if (inside) { if (island) return false; wet = true; }
  }
  return wet;
}

export interface Current {
  cols: number; rows: number;
  /** Direction and strength per cell, x and z, about 1 in the open river. */
  flow: Float32Array;
  /** Height of the water surface per cell. The bare terrain slopes up to the banks; water does not. */
  level: Float32Array;
  at(x: number, z: number): [number, number];
  levelAt(x: number, z: number): number;
}

/**
 * Which way the river runs, worked out from its banks alone: pressure falls from where the river enters the map to where
 * it leaves, and the water follows it around islands and bends. Upstream is where the river lies higher.
 */
export function findCurrent(water: Water, heights: HeightField): Current {
  const { width, depth } = heights, cols = Math.ceil(width / CELL), rows = Math.ceil(depth / CELL), wet = new Uint8Array(cols * rows);
  const x = (c: number) => (c + 0.5) * CELL - width / 2, z = (r: number) => (r + 0.5) * CELL - depth / 2;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (isWater(water, x(c), z(r))) wet[r * cols + c] = 1;

  // Only the largest body is a river; ponds and fountains stand still.
  const body = new Int32Array(cols * rows).fill(-1); let best = -1, most = 0;
  for (let i = 0, id = 0; i < wet.length; i++) {
    if (!wet[i] || body[i] >= 0) continue;
    const queue = [i]; body[i] = id; let size = 0;
    for (let k = queue.pop(); k !== undefined; k = queue.pop()) { size++; for (const n of around(k, cols, rows)) if (wet[n] && body[n] < 0) { body[n] = id; queue.push(n); } }
    if (size > most) { most = size; best = id; }
    id++;
  }
  // Its cells at the edge of the map, one group per place where the river crosses it.
  const ends: { cells: number[]; height: number }[] = [], seen = new Set<number>();
  const edge = (i: number) => { const c = i % cols, r = (i - c) / cols; return c === 0 || r === 0 || c === cols - 1 || r === rows - 1; };
  for (let i = 0; i < wet.length; i++) {
    if (body[i] !== best || !edge(i) || seen.has(i)) continue;
    const cells: number[] = [], queue = [i]; seen.add(i);
    for (let k = queue.pop(); k !== undefined; k = queue.pop()) { cells.push(k); for (const n of around(k, cols, rows)) if (body[n] === best && edge(n) && !seen.has(n)) { seen.add(n); queue.push(n); } }
    ends.push({ cells, height: low(cells.map((k) => heights.ground(x(k % cols), z(Math.floor(k / cols)))), 0.3) });
  }
  const flow = new Float32Array(cols * rows * 2), pressure = new Float32Array(cols * rows).fill(0.5), fixed = new Uint8Array(cols * rows);
  if (ends.length > 1) {
    const heightsOfEnds = ends.map((e) => e.height), middle = (Math.max(...heightsOfEnds) + Math.min(...heightsOfEnds)) / 2;
    for (const { cells, height } of ends) for (const k of cells) { fixed[k] = 1; pressure[k] = height > middle ? 1 : 0; }
    // The free cells and their neighbours as flat lists: the 900 rounds run behind the loading screen.
    const free: number[] = [], from: number[] = [0], beside: number[] = [];
    for (let i = 0; i < wet.length; i++) {
      if (body[i] !== best || fixed[i]) continue;
      for (const k of around(i, cols, rows)) if (body[k] === best) beside.push(k);
      if (beside.length > from[free.length]) { free.push(i); from.push(beside.length); }
    }
    const cells = Int32Array.from(free), start = Int32Array.from(from), next = Int32Array.from(beside);
    for (let step = 0; step < 900; step++) for (let c = 0; c < cells.length; c++) {
      let sum = 0; const i = cells[c], end = start[c + 1];
      for (let k = start[c]; k < end; k++) sum += pressure[next[k]];
      pressure[i] += (sum / (end - start[c]) - pressure[i]) * 1.85;
    }
    const speeds: number[] = [];
    for (let i = 0; i < wet.length; i++) {
      if (body[i] !== best) continue;
      const side = (k: number, inMap: boolean) => (inMap && body[k] === best ? pressure[k] : pressure[i]), c = i % cols, r = (i - c) / cols;
      flow[i * 2] = side(i - 1, c > 0) - side(i + 1, c < cols - 1); flow[i * 2 + 1] = side(i - cols, r > 0) - side(i + cols, r < rows - 1);
      speeds.push(Math.hypot(flow[i * 2], flow[i * 2 + 1]));
    }
    const usual = speeds.sort((a, b) => a - b)[speeds.length >> 1] || 1;
    for (let i = 0; i < flow.length; i += 2) { const v = Math.hypot(flow[i], flow[i + 1]) / usual, k = v > 1.6 ? 1.6 / v / usual : 1 / usual; flow[i] *= k; flow[i + 1] *= k; }
  }

  // Water level: a low value of the terrain in the water around. Spread a few cells onto land, so the edge never dips.
  const level = new Float32Array(cols * rows).fill(NaN);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (!wet[r * cols + c]) continue;
    const near: number[] = [];
    for (let v = -3; v <= 3; v++) for (let u = -3; u <= 3; u++) { const a = c + u, b = r + v; if (a >= 0 && b >= 0 && a < cols && b < rows && wet[b * cols + a] && body[b * cols + a] === body[r * cols + c]) near.push(heights.ground(x(a), z(b))); }
    level[r * cols + c] = low(near, 0.3);
  }
  for (let n = 0; n < 4; n++) {
    const from = level.slice();
    for (let i = 0; i < level.length; i++) if (Number.isNaN(from[i])) { let sum = 0, k = 0; for (const j of around(i, cols, rows)) if (!Number.isNaN(from[j])) { sum += from[j]; k++; } if (k) level[i] = sum / k; }
  }
  const cell = (px: number, pz: number) => Math.min(rows - 1, Math.max(0, Math.floor((pz + depth / 2) / CELL))) * cols + Math.min(cols - 1, Math.max(0, Math.floor((px + width / 2) / CELL)));
  return {
    cols, rows, flow, level,
    at: (px, pz) => { const i = cell(px, pz) * 2; return [flow[i], flow[i + 1]]; },
    levelAt: (px, pz) => level[cell(px, pz)],
  };
}

function around(i: number, cols: number, rows: number): number[] {
  const c = i % cols, r = (i - c) / cols, out: number[] = [];
  if (c > 0) out.push(i - 1); if (c < cols - 1) out.push(i + 1); if (r > 0) out.push(i - cols); if (r < rows - 1) out.push(i + cols);
  return out;
}
const low = (values: number[], share: number) => (values.length ? values.sort((a, b) => a - b)[Math.floor((values.length - 1) * share)] : 0);
