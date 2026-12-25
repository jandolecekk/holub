/** Makes a photo ready for the graphics card. Pure number work: it runs in a worker, so flying stays smooth. */
export interface Level { data: Uint8Array<ArrayBuffer>; width: number; height: number }

/** Below this sum of red, green and blue there is no photo, only the black between its pieces. */
const GAP = 9;
/** Colours spread this many halvings into the gaps, 16 dots. Larger black areas are real holes and stay black. */
const SPREAD = 4;

/** The photo and its smaller copies. Without them the distance shimmers, and with black mixed in it would get dark seams. */
export function makeLevels(rgba: Uint8ClampedArray, width: number, height: number, packed: boolean): Level[] {
  const levels = [{ data: new Uint8Array(rgba.buffer as ArrayBuffer, rgba.byteOffset, rgba.length), width, height }], first = levels[0].data;
  // The fourth byte notes whether there is a photo.
  for (let i = 0; i < first.length; i += 4) first[i + 3] = first[i] + first[i + 1] + first[i + 2] < GAP ? 0 : 255;
  for (let up = levels[0]; up.width > 4 && up.height > 4; levels.push(up)) up = halve(up);
  for (let i = Math.min(SPREAD, levels.length - 1) - 1; i >= 0; i--) fill(levels[i], levels[i + 1]);
  // Plain colours take 8 times the room, and the cards that need them are those of phones: there half the size has to do.
  if (!packed) return levels.length > 1 ? levels.slice(1) : levels;
  return levels.map((l) => ({ ...l, data: packBc1(l.data, l.width, l.height) }));
}

function halve({ data, width, height }: Level): Level {
  const w = width >> 1, h = height >> 1, out = new Uint8Array(w * h * 4);
  for (let y = 0, to = 0; y < h; y++) for (let x = 0; x < w; x++, to += 4) {
    const a = (y * 2 * width + x * 2) * 4;
    let r = 0, g = 0, b = 0, n = 0;
    for (let k = 0; k < 4; k++) {
      const at = a + (k & 1) * 4 + (k >> 1) * width * 4;
      // Squares, because light adds up and the bytes are about its root.
      if (data[at + 3]) { r += data[at] * data[at]; g += data[at + 1] * data[at + 1]; b += data[at + 2] * data[at + 2]; n++; }
    }
    if (n) { out[to] = Math.sqrt(r / n) + 0.5; out[to + 1] = Math.sqrt(g / n) + 0.5; out[to + 2] = Math.sqrt(b / n) + 0.5; out[to + 3] = 255; }
  }
  return { data: out, width: w, height: h };
}

function fill({ data, width, height }: Level, { data: from }: Level) {
  const half = width >> 1;
  for (let y = 0, at = 0; y < height; y++) for (let x = 0; x < width; x++, at += 4) if (!data[at + 3]) {
    const k = ((y >> 1) * half + (x >> 1)) * 4;
    if (from[k + 3]) { data[at] = from[k]; data[at + 1] = from[k + 1]; data[at + 2] = from[k + 2]; data[at + 3] = 255; }
  }
}

/**
 * Packs colours into BC1 blocks, 8 times smaller. The graphics card reads them as they are.
 * Black means "no photo here" to the shader, so blocks with a gap use the mode of BC1 that keeps one exact black.
 */
export function packBc1(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): Uint8Array<ArrayBuffer> {
  const from = new Uint32Array(rgba.buffer, rgba.byteOffset, width * height), out = new Uint32Array((width >> 2) * (height >> 2) * 2), dots = new Int32Array(16);
  let to = 0;
  for (let y = 0; y + 3 < height; y += 4) for (let x = 0; x + 3 < width; x += 4, to += 2) {
    let r0 = 255, g0 = 255, b0 = 255, r1 = 0, g1 = 0, b1 = 0, black = 0;
    for (let k = 0; k < 16; k++) {
      const v = from[(y + (k >> 2)) * width + x + (k & 3)] | 0, r = v & 255, g = (v >> 8) & 255, b = (v >> 16) & 255;
      dots[k] = v;
      if (r + g + b < GAP) { black |= 1 << k; continue; }
      if (r < r0) r0 = r; if (r > r1) r1 = r; if (g < g0) g0 = g; if (g > g1) g1 = g; if (b < b0) b0 = b; if (b > b1) b1 = b;
    }
    if (black === 0xffff) { out[to] = 0; out[to + 1] = 0xffffffff; continue; }
    // Which diagonal of the colour box the block lies along, green leading.
    const mr = (r0 + r1) >> 1, mg = (g0 + g1) >> 1, mb = (b0 + b1) >> 1;
    let rg = 0, bg = 0;
    for (let k = 0; k < 16; k++) if (!((black >> k) & 1)) { const v = dots[k], g = ((v >> 8) & 255) - mg; rg += ((v & 255) - mr) * g; bg += (((v >> 16) & 255) - mb) * g; }
    // Ends a little inside the box: few dots have the very end colours, so the rest fits better.
    const ir = (r1 - r0) >> 4, ig = (g1 - g0) >> 4, ib = (b1 - b0) >> 4;
    r0 += ir; r1 -= ir; g0 += ig; g1 -= ig; b0 += ib; b1 -= ib;
    if (rg < 0) { const t = r0; r0 = r1; r1 = t; }
    if (bg < 0) { const t = b0; b0 = b1; b1 = t; }
    let p = (((r1 * 31 + 127) / 255) << 11) | (((g1 * 63 + 127) / 255) << 5) | ((b1 * 31 + 127) / 255), q = (((r0 * 31 + 127) / 255) << 11) | (((g0 * 63 + 127) / 255) << 5) | ((b0 * 31 + 127) / 255);
    // First end larger: four colours. First end smaller or equal: three colours and black.
    if (black ? p > q : p < q) { const t = p; p = q; q = t; }
    const pr = ((p >> 11) * 527 + 23) >> 6, pg = (((p >> 5) & 63) * 259 + 33) >> 6, pb = ((p & 31) * 527 + 23) >> 6;
    const dr = (((q >> 11) * 527 + 23) >> 6) - pr, dg = ((((q >> 5) & 63) * 259 + 33) >> 6) - pg, db = (((q & 31) * 527 + 23) >> 6) - pb;
    const length = dr * dr + dg * dg + db * db, steps = black ? 2 : 3, scale = length ? steps / length : 0, base = 0.5 - (pr * dr + pg * dg + pb * db) * scale;
    let bits = 0;
    if (black || length) for (let k = 15; k >= 0; k--) {
      let index = 3;
      if (!((black >> k) & 1)) {
        const v = dots[k], along = (((v & 255) * dr + ((v >> 8) & 255) * dg + ((v >> 16) & 255) * db) * scale + base) | 0;
        // Order in the format: first end, second end, then the steps between.
        index = along <= 0 ? 0 : along >= steps ? 1 : along + 1;
      }
      bits = (bits << 2) | index;
    }
    out[to] = p | (q << 16); out[to + 1] = bits;
  }
  return new Uint8Array(out.buffer);
}
