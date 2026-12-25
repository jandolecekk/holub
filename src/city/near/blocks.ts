import { packBc1 } from '../photo/picture.ts';

/** How much the mean colour of a block counts against its single dots. A wrong mean shows as a coloured patch on dark, even paving. */
const MEAN = 12;
/** Weight of the second end in the four colours of a block, by their number in the format. */
const SHARE = [0, 1, 1 / 3, 2 / 3];
/** Squared tint of a block, in steps of a byte, that nobody sees. */
const FINE = 0.8;
/** Steps of an end point tried to each side. */
const AROUND = 2;

const dots = new Int32Array(48), mean = new Float64Array(3), ends = new Int32Array(6), found = new Int32Array(6), shades = new Float64Array(12);
/** Of the dots given one of the four colours: how many there are, and their red, green and blue added up. */
const counts = new Int32Array(4), sums = new Int32Array(12);
/** What the 5 and 6 bits of an end point mean in bytes. */
const FIVE = Float64Array.from({ length: 32 }, (_, v) => (v * 527 + 23) >> 6), SIX = Float64Array.from({ length: 64 }, (_, v) => (v * 259 + 33) >> 6);

/**
 * BC1 blocks with true colours. End points have only 5 or 6 bits, 8 steps of a byte apart, and rounding them one by one tints dark
 * and even surfaces green or blue. The two colours between the ends fall much finer, so for every block pairs of ends are
 * looked for whose mixtures hit it. Starts from the quick blocks of the photo tiles and keeps them where nothing is better.
 * That takes ten times as long, so `only` says which blocks are worth it: one byte per block, 0 keeps the quick one.
 */
export function packTrue(rgba: Uint8Array, width: number, height: number, only?: Uint8Array): Uint8Array<ArrayBuffer> {
  const across = width >> 2, down = height >> 2, packed = new Uint8Array(across * down * 8), out = new Uint32Array(packed.buffer);
  // Row by row and block by block, because functions called often are the ones the browser speeds up first, see halveRow in prepare.ts.
  for (let r = 0; r < down; r++) {
    packed.set(packBc1(rgba.subarray(r * width * 16, (r + 1) * width * 16), width, 4), r * across * 8);
    for (let c = 0; c < across; c++) if (!only || only[r * across + c]) refine(rgba, (r * width + c) * 16, width * 4, out, (r * across + c) * 2);
  }
  return packed;
}

/** One block: `from` is its first byte in the picture, `line` the bytes of a row, `at` its place in `out`. */
function refine(rgba: Uint8Array, from: number, line: number, out: Uint32Array, at: number) {
  const square = collect(rgba, from, line);
  if (square < 0) return; // has a gap, which needs the exact black
  const p = out[at] & 65535, q = out[at] >>> 16;
  ends[0] = p >> 11; ends[1] = (p >> 5) & 63; ends[2] = p & 31; ends[3] = q >> 11; ends[4] = (q >> 5) & 63; ends[5] = q & 31;
  gather(p === q ? 0 : out[at + 1] | 0); mix(ends);
  // Most of the error is a wrong tint of the whole block. Where the quick block has none, it stays.
  if (tint() < FINE) return;
  let best = judge(square);
  // Two beginnings: a dark and a light tone between the ends, and one even tone.
  for (let start = 0; start < 2; start++) {
    gather(start ? 0xaaaaaaaa | 0 : halves()); fit(); mix(found);
    const bits = assign(), error = judge(square);
    if (error >= best) continue;
    best = error;
    const flip = write(found);
    out[at] = coded; out[at + 1] = flip === 2 ? 0 : flip ? bits ^ 0x55555555 : bits;
    if (tint() < FINE) return;
  }
}

/** Takes the 16 dots of a block into `dots` and `mean`. Returns the sum of all squares, or -1 when one of them is black. */
function collect(rgba: Uint8Array, from: number, line: number): number {
  let r = 0, g = 0, b = 0, square = 0;
  for (let i = 0; i < 16; i++) {
    const at = from + (i >> 2) * line + (i & 3) * 4, red = rgba[at], green = rgba[at + 1], blue = rgba[at + 2];
    if (red + green + blue < 9) return -1;
    dots[i * 3] = red; dots[i * 3 + 1] = green; dots[i * 3 + 2] = blue;
    r += red; g += green; b += blue; square += red * red + green * green + blue * blue;
  }
  mean[0] = r / 16; mean[1] = g / 16; mean[2] = b / 16;
  return square;
}

/** Darker dots than the mean get the colour next to the first end, lighter ones that next to the second. */
function halves(): number {
  const light = mean[0] + 2 * mean[1] + mean[2]; let bits = 0;
  for (let i = 45; i >= 0; i -= 3) bits = (bits << 2) | (dots[i] + 2 * dots[i + 1] + dots[i + 2] > light ? 3 : 2);
  return bits;
}

/** Written out: `fill` costs more than it does on lists this short. */
function clear() { counts[0] = counts[1] = counts[2] = counts[3] = 0; for (let k = 0; k < 12; k++) sums[k] = 0; }
function gather(bits: number) {
  clear();
  for (let i = 0; i < 16; i++) { const n = (bits >>> (i * 2)) & 3; counts[n]++; sums[n * 3] += dots[i * 3]; sums[n * 3 + 1] += dots[i * 3 + 1]; sums[n * 3 + 2] += dots[i * 3 + 2]; }
}

/** Best end points for the gathered dots, channel by channel, into `found`. */
function fit() {
  let aa = 0, ab = 0, bb = 0, a1 = 0, b1 = 0;
  for (let n = 0; n < 4; n++) { const w = SHARE[n], v = 1 - w, c = counts[n]; aa += c * v * v; ab += c * v * w; bb += c * w * w; a1 += (c * v) / 16; b1 += (c * w) / 16; }
  const extra = MEAN * 16; aa += extra * a1 * a1; ab += extra * a1 * b1; bb += extra * b1 * b1;
  const whole = aa * bb - ab * ab;
  for (let k = 0; k < 3; k++) {
    const bytes = k === 1 ? SIX : FIVE, most = bytes.length - 1;
    const ax = sums[k] + sums[6 + k] * (2 / 3) + sums[9 + k] / 3 + extra * a1 * mean[k], bx = sums[3 + k] + sums[6 + k] / 3 + sums[9 + k] * (2 / 3) + extra * b1 * mean[k];
    const middle = Math.round(((whole > 1e-6 ? (ax * bb - bx * ab) / whole : mean[k]) * most) / 255);
    let least = Infinity;
    for (let a = Math.max(0, Math.min(most, middle - AROUND)), last = Math.min(most, Math.max(0, middle + AROUND)); a <= last; a++) {
      const A = bytes[a], ideal = bb > 1e-6 ? (((bx - ab * A) / bb) * most) / 255 : a, low = Math.floor(ideal);
      for (let b = low; b <= low + 1; b++) {
        const to = b < 0 ? 0 : b > most ? most : b, B = bytes[to], error = aa * A * A + 2 * ab * A * B + bb * B * B - 2 * ax * A - 2 * bx * B;
        if (error < least) { least = error; found[k] = a; found[k + 3] = to; }
      }
    }
  }
}

function mix(e: Int32Array) {
  for (let k = 0; k < 3; k++) { const bytes = k === 1 ? SIX : FIVE, a = bytes[e[k]], b = bytes[e[k + 3]]; shades[k] = a; shades[3 + k] = b; shades[6 + k] = (2 * a + b) / 3; shades[9 + k] = (a + 2 * b) / 3; }
}

/** The nearest of the four mixed colours for every dot, gathered on the way. They lie on a line, so the place along it decides. */
function assign(): number {
  const r = shades[0], g = shades[1], b = shades[2], dr = shades[3] - r, dg = shades[4] - g, db = shades[5] - b, length = dr * dr + dg * dg + db * db;
  let bits = 0;
  clear();
  const scale = length ? 3 / length : 0;
  for (let i = 45; i >= 0; i -= 3) {
    const along = ((dots[i] - r) * dr + (dots[i + 1] - g) * dg + (dots[i + 2] - b) * db) * scale, n = along < 0.5 ? 0 : along < 1.5 ? 2 : along < 2.5 ? 3 : 1;
    bits = (bits << 2) | n; counts[n]++;
    sums[n * 3] += dots[i]; sums[n * 3 + 1] += dots[i + 1]; sums[n * 3 + 2] += dots[i + 2];
  }
  return bits;
}

/** How far the mean of the mixed colours is off in red and blue against green, squared. */
function tint(): number {
  let r = -mean[0], g = -mean[1], b = -mean[2];
  for (let n = 0; n < 4; n++) { const c = counts[n] / 16; r += c * shades[n * 3]; g += c * shades[n * 3 + 1]; b += c * shades[n * 3 + 2]; }
  return (r - g) * (r - g) + (b - g) * (b - g);
}

/** Error of the mixed colours for the gathered dots; `square` is the sum of all squares in the block. */
function judge(square: number): number {
  let sum = square;
  for (let k = 0; k < 3; k++) {
    let off = -16 * mean[k];
    for (let n = 0; n < 4; n++) { const s = shades[n * 3 + k]; sum += s * (counts[n] * s - 2 * sums[n * 3 + k]); off += counts[n] * s; }
    sum += (MEAN / 16) * off * off;
  }
  return sum;
}

let coded = 0;
/** Both ends as one number, into `coded`. The first has to be the larger one, or the format means three colours and black: 1 says they were swapped, 2 that they are the same. */
function write(e: Int32Array): number {
  const p = (e[0] << 11) | (e[1] << 5) | e[2], q = (e[3] << 11) | (e[4] << 5) | e[5];
  coded = (p > q ? p | (q << 16) : q | (p << 16)) >>> 0;
  return p === q ? 2 : p > q ? 0 : 1;
}
