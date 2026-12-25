/**
 * Fills unknown cells of a picture from the known ones around: averages into ever smaller pictures, then reads the
 * finest average that exists. Works in place, on bytes or floats, with `channels` numbers per cell of which three are used.
 */
export function fillGaps(data: Float32Array | Uint8Array, channels: number, cols: number, rows: number, known: Uint8Array, levels = 12) {
  let open = 0;
  for (let i = 0; i < known.length; i++) if (!known[i]) open++;
  if (!open) return;
  interface Level { cols: number; rows: number; sum: Float32Array; weight: Float32Array }
  const list: Level[] = [];
  let c = cols, r = rows;
  for (let n = 0; n < levels && (c > 1 || r > 1); n++) {
    const w = Math.ceil(c / 2), h = Math.ceil(r / 2), sum = new Float32Array(w * h * 3), weight = new Float32Array(w * h), before = list[n - 1];
    for (let y = 0; y < r; y++) for (let x = 0; x < c; x++) {
      const from = y * c + x, to = (y >> 1) * w + (x >> 1);
      if (before) { const a = Math.min(1, before.weight[from]); if (!a) continue; const k = a / before.weight[from]; weight[to] += a; for (let q = 0; q < 3; q++) sum[to * 3 + q] += before.sum[from * 3 + q] * k; }
      else if (known[from]) { weight[to]++; for (let q = 0; q < 3; q++) sum[to * 3 + q] += data[from * channels + q]; }
    }
    list.push({ cols: w, rows: h, sum, weight }); c = w; r = h;
  }
  // From coarse to fine, so holes in a level already hold a smooth value.
  for (let n = list.length - 1; n >= 0; n--) {
    const { cols: w, rows: h, sum, weight } = list[n], up = list[n + 1];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const at = y * w + x;
      if (weight[at]) { for (let q = 0; q < 3; q++) sum[at * 3 + q] /= weight[at]; weight[at] = 1; } else if (up) { read(up, x, y, sum, at * 3); weight[at] = up.weight[(y >> 1) * up.cols + (x >> 1)]; }
    }
  }
  const color = new Float32Array(3);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const at = y * cols + x;
    if (known[at]) continue;
    read(list[0], x, y, color, 0);
    for (let q = 0; q < 3; q++) data[at * channels + q] = color[q];
  }
}

/** Smooth value of a level at a cell of the next finer one. */
function read(from: { cols: number; rows: number; sum: Float32Array; weight: Float32Array }, x: number, y: number, to: Float32Array, at: number) {
  const px = (x - 0.5) / 2, py = (y - 0.5) / 2, i = Math.floor(px), j = Math.floor(py), u = px - i, v = py - j;
  let a = 0, b = 0, c = 0, all = 0;
  for (let k = 0; k < 4; k++) {
    const q = i + (k & 1), s = j + (k >> 1);
    if (q < 0 || s < 0 || q >= from.cols || s >= from.rows) continue;
    const cell = s * from.cols + q, w = (k & 1 ? u : 1 - u) * (k >> 1 ? v : 1 - v) * (from.weight[cell] ? 1 : 0);
    a += from.sum[cell * 3] * w; b += from.sum[cell * 3 + 1] * w; c += from.sum[cell * 3 + 2] * w; all += w;
  }
  if (all > 0) { to[at] = a / all; to[at + 1] = b / all; to[at + 2] = c / all; }
}
