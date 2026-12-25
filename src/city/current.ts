import type { HeightField } from './height-field.ts';
import type { Water } from './load.ts';

/** Metres per cell of the flow grid. */
const CELL = 10;

/** Even-odd test against all rings at once: water minus islands. */
export function isWater({ outer, inner }: Water, x: number, z: number): boolean {
  const inside = (ring: [number, number][]) => {
    let result = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [ax, az] = ring[i], [bx, bz] = ring[j]; if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) result = !result; }
    return result;
  };
  return outer.some(inside) && !inner.some(inside);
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
    for (let step = 0; step < 900; step++) for (let i = 0; i < wet.length; i++) {
      if (body[i] !== best || fixed[i]) continue;
      let sum = 0, n = 0;
      for (const k of around(i, cols, rows)) if (body[k] === best) { sum += pressure[k]; n++; }
      if (n) pressure[i] += (sum / n - pressure[i]) * 1.85;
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
