/**
 * Packs a photo into BC1 blocks, 8 times smaller than plain colours. The graphics card reads them as they are.
 * Black means "no photo here" to the shader, so blocks with a gap use the mode of BC1 that keeps one exact black.
 */
export function packBc1(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Uint8Array<ArrayBuffer> {
  const wide = width >> 2, high = height >> 2, out = new Uint16Array(wide * high * 4), r = new Int32Array(16), g = new Int32Array(16), b = new Int32Array(16);
  let to = 0;
  for (let by = 0; by < high; by++) for (let bx = 0; bx < wide; bx++) {
    let r0 = 255, g0 = 255, b0 = 255, r1 = 0, g1 = 0, b1 = 0, black = 0, sr = 0, sg = 0, sb = 0;
    for (let y = 0, k = 0; y < 4; y++) for (let x = 0, at = ((by * 4 + y) * width + bx * 4) * 4; x < 4; x++, k++, at += 4) {
      const cr = (r[k] = rgba[at]), cg = (g[k] = rgba[at + 1]), cb = (b[k] = rgba[at + 2]);
      if (cr + cg + cb < 8) { black |= 1 << k; continue; }
      if (cr < r0) r0 = cr; if (cr > r1) r1 = cr; if (cg < g0) g0 = cg; if (cg > g1) g1 = cg; if (cb < b0) b0 = cb; if (cb > b1) b1 = cb;
      sr += cr; sg += cg; sb += cb;
    }
    if (black === 0xffff) { out[to] = 0; out[to + 1] = 0; out[to + 2] = out[to + 3] = 0xffff; to += 4; continue; }
    // Which diagonal of the colour box the block lies along, green leading.
    const n = 16 - bits(black); let rg = 0, bg = 0;
    sr /= n; sg /= n; sb /= n;
    for (let k = 0; k < 16; k++) if (!((black >> k) & 1)) { rg += (r[k] - sr) * (g[k] - sg); bg += (b[k] - sb) * (g[k] - sg); }
    // Ends a little inside the box: fewer colours at the very ends, smaller error.
    let ar = r1 - ((r1 - r0) >> 4), ag = g1 - ((g1 - g0) >> 4), ab = b1 - ((b1 - b0) >> 4), cr = r0 + ((r1 - r0) >> 4), cg = g0 + ((g1 - g0) >> 4), cb = b0 + ((b1 - b0) >> 4), t;
    if (rg < 0) { t = ar; ar = cr; cr = t; } if (bg < 0) { t = ab; ab = cb; cb = t; }
    let p = (round(ar, 31) << 11) | (round(ag, 63) << 5) | round(ab, 31), q = (round(cr, 31) << 11) | (round(cg, 63) << 5) | round(cb, 31);
    // First end larger: four colours. First end smaller or equal: three colours and black.
    if (black ? p > q : p < q) { t = p; p = q; q = t; }
    const pr = ((p >> 11) * 527 + 23) >> 6, pg = (((p >> 5) & 63) * 259 + 33) >> 6, pb = ((p & 31) * 527 + 23) >> 6, qr = ((q >> 11) * 527 + 23) >> 6, qg = (((q >> 5) & 63) * 259 + 33) >> 6, qb = ((q & 31) * 527 + 23) >> 6;
    const dr = qr - pr, dg = qg - pg, db = qb - pb, length = dr * dr + dg * dg + db * db, steps = black ? 2 : 3, scale = length ? steps / length : 0;
    let low = 0, high16 = 0;
    for (let k = 0; k < 16; k++) {
      let index: number;
      if ((black >> k) & 1) index = 3;
      else {
        const along = Math.min(steps, Math.max(0, Math.round(((r[k] - pr) * dr + (g[k] - pg) * dg + (b[k] - pb) * db) * scale)));
        // Order in the format: first end, second end, then the steps between.
        index = along === 0 ? 0 : along === steps ? 1 : along + 1;
        if (!black && p === q) index = 0;
      }
      if (k < 8) low |= index << (k * 2); else high16 |= index << ((k - 8) * 2);
    }
    out[to] = p; out[to + 1] = q; out[to + 2] = low; out[to + 3] = high16; to += 4;
  }
  return new Uint8Array(out.buffer);
}
const round = (v: number, top: number) => Math.round((v * top) / 255);
const bits = (v: number) => { let n = 0; for (; v; v &= v - 1) n++; return n; };
