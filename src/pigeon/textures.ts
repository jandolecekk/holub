import * as THREE from 'three';

/** Colour detail and relief, all drawn in code. What each channel of `map` holds is said where it is made. */
export interface FeatherTextures { map: THREE.Texture; normalMap: THREE.Texture }

/** Repeatable noise, so every visit gets the same bird. */
const TABLE = new Float32Array(65536);
for (let i = 0, s = 20261; i < TABLE.length; i++) TABLE[i] = (s = (s * 16807) % 2147483647) / 2147483647;
/** A random number for whole x and y; a table, as millions are needed at start. */
const hash = (x: number, y: number) => TABLE[((x & 255) << 8) | (y & 255)];
/** Smooth noise, 0 to 1. */
export function noise(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return (hash(i, j) * (1 - a) + hash(i + 1, j) * a) * (1 - b) + (hash(i, j + 1) * (1 - a) + hash(i + 1, j + 1) * a) * b;
}
const smooth = (v: number, from: number, to: number) => { const t = Math.min(1, Math.max(0, (v - from) / (to - from))); return t * t * (3 - 2 * t); };

/** Width of a vane along its length, 0 to 1. */
export const vaneWidth = (t: number) => (0.42 + 0.58 * Math.min(1, t / 0.3) ** 0.7) * Math.sqrt(Math.max(0, 1 - Math.max(0, (t - 0.74) / 0.26) ** 2.2));

/**
 * One feather: shaft, slanted barbs that hook together, and the odd split where they came apart.
 * Red and alpha: grey and outline of a stiff flight feather. Green and blue: the same for a downy covert. Shadows use alpha.
 */
export function vaneTextures(): FeatherTextures {
  const w = 128, h = 512, height = new Float32Array(w * h), stiff = new Float32Array(w * h), downy = new Float32Array(w * h), melt = new Float32Array(w * h), alpha = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const t = y / (h - 1), edge = vaneWidth(t), tip = smooth(1 - t, 0, 0.17);
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w * 2 - 1, across = Math.abs(u), side = u < 0 ? 0 : 1, at = y * w + x;
      // Barbs leave the shaft forwards, so a line of equal `barb` slopes towards the tip.
      const barb = t * 7 - across * 0.75 + (noise(across * 5 + side * 9, t * 9) - 0.5) * 0.12;
      const fine = Math.sin(barb * 110), clump = noise(barb * 26 + side * 40, across * 1.6);
      const split = smooth(noise(barb * 5.5 + side * 70, 3.1), 0.83, 0.9) * smooth(across, 0.45, 1);
      const shaft = 0.05 * (1 - t * 0.7), ridge = smooth(shaft - across, -0.018, 0.018), fray = noise(barb * 60, side * 5);
      alpha[at] = smooth(edge * (1 - 0.055 * fray) - split * 0.09 - across, -0.018, 0.018);
      // Thin at the rim, so a covert dissolves into the one below. Half way through it is as wide as the shadow outline is, less a little.
      melt[at] = smooth(edge * (1 - 0.14 * fray) - across, 0, 0.42) * tip;
      height[at] = ridge * 0.8 + (1 - ridge) * (fine * 0.09 + clump * 0.55 - across * across * 0.7 - split * 0.7);
      stiff[at] = (0.86 + clump * 0.16 + fine * 0.025 - split * 0.18) * (1 - ridge * 0.34);
      downy[at] = 0.91 + clump * 0.08 + fine * 0.012 - ridge * 0.025;
    }
  }
  return { map: picture(w, h, stiff, downy, melt, alpha, false), normalMap: relief(w, h, height, 1.5, false) };
}

/** Feathers across and down in one repeat of the body texture. */
export const TILE = 12;

/**
 * The soft contour feathers of the body, overlapping like roof tiles. Repeats without a seam.
 * Red: grey. Green: a random number per feather. Blue: 1 in the middle of a feather, 0 at its rim.
 */
export function coatTextures(): FeatherTextures {
  const size = 480, height = new Float32Array(size * size), grey = new Float32Array(size * size), lot = new Float32Array(size * size), middle = new Float32Array(size * size), cell = size / TILE;
  const wrap = (v: number) => ((v % TILE) + TILE) % TILE;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const px = x / cell, py = y / cell, at = y * size + x;
    let top = -Infinity, a = 0, b = 0, v = 1, across = 0, reach = 1, barb = 0;
    // Later rows (further forward) lie on top; v grows towards the tail.
    for (let r = Math.floor(py) + 1; r >= Math.floor(py) - 3; r--) {
      const shift = (((r % 2) + 2) % 2) * 0.5;
      for (let c = Math.floor(px - shift) - 1; c <= Math.floor(px - shift) + 2; c++) {
        const row = wrap(r), column = wrap(c), j1 = hash(row, column) - 0.5, j2 = hash(column + 17, row + 5) - 0.5;
        const dx = px - (c + shift + j1 * 0.35), dy = py - (r + j2 * 0.4), along = dy / 2.1, rank = -(r + j2 * 0.4) * 10 + j1;
        if (along < 0 || along > 1 || rank < top) continue;
        const u = (dx - dy * (hash(row + 31, column + 3) - 0.5) * 0.3) / 0.78, out = Math.abs(u), wide = vaneWidth(along) * 0.98;
        if (out > wide) continue;
        // Downy edges: the outline frays into single barbs.
        const strand = along * 5 - out * 0.9;
        if (out > wide * (1 - hash(Math.floor(strand * 26) + (u < 0 ? 50 : 0), row * 13 + column) * 0.16)) continue;
        top = rank; a = row; b = column; v = along; across = out; reach = wide; barb = strand;
      }
    }
    const strand = noise(barb * 24 + b * 7, across * 2 + a), border = smooth(across / reach, 0.6, 1), end = smooth(v, 0.7, 1);
    height[at] = 0.3 * (1 - v) - across * across * 0.15 + strand * 0.2 - end * 0.22 - border * 0.1;
    grey[at] = 0.9 + strand * 0.09 + (hash(b + 17, a + 5) - 0.5) * 0.06 - border * 0.04 + end * 0.03;
    lot[at] = hash(b + 61, a + 90); middle[at] = (1 - border) * (1 - end);
  }
  return { map: picture(size, size, grey, lot, middle, null, true), normalMap: relief(size, size, height, 1.5, true) };
}

/** Iris with fine spokes, dark rim and a round black pupil in the middle of the texture. */
export function eyeTexture(iris: number): THREE.Texture {
  const tint = new THREE.Color(iris).convertLinearToSRGB(), [red, green, blue] = [tint.r * 255, tint.g * 255, tint.b * 255];
  const size = 128, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!, image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (x + 0.5) / size * 2 - 1, dy = (y + 0.5) / size * 2 - 1, r = Math.hypot(dx, dy), spokes = noise(Math.atan2(dy, dx) * 14 + 60, r * 3);
    const pupil = smooth(r, 0.47, 0.52), rim = 1 - smooth(r, 0.8, 0.97) * 0.85, inner = 1 - smooth(r, 0.5, 0.68), glow = (0.72 + spokes * 0.5) * rim * pupil;
    image.data.set([(red + inner * 36) * glow + 4, (green + inner * 78) * glow + 4, (blue + inner * 26) * glow + 5, 255], (y * size + x) * 4);
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
  return texture;
}

function finish(w: number, h: number, data: Uint8Array<ArrayBuffer>, repeat: boolean): THREE.Texture {
  const texture = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = true; texture.minFilter = THREE.LinearMipmapLinearFilter; texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 8; texture.needsUpdate = true;
  return texture;
}

function picture(w: number, h: number, red: Float32Array, green: Float32Array, blue: Float32Array, alpha: Float32Array | null, repeat: boolean) {
  const data = new Uint8Array(w * h * 4), byte = (v: number) => Math.min(255, Math.max(0, v * 255));
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = byte(red[i]); data[i * 4 + 1] = byte(green[i]); data[i * 4 + 2] = byte(blue[i]); data[i * 4 + 3] = alpha ? byte(alpha[i]) : 255;
  }
  return finish(w, h, data, repeat);
}

function relief(w: number, h: number, height: Float32Array, strength: number, repeat: boolean) {
  const data = new Uint8Array(w * h * 4);
  const read = (x: number, y: number) => repeat ? height[((y + h) % h) * w + ((x + w) % w)] : height[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const nx = (read(x - 1, y) - read(x + 1, y)) * strength, ny = (read(x, y - 1) - read(x, y + 1)) * strength, length = Math.hypot(nx, ny, 1);
    const at = (y * w + x) * 4;
    data[at] = (nx / length * 0.5 + 0.5) * 255; data[at + 1] = (ny / length * 0.5 + 0.5) * 255; data[at + 2] = (0.5 / length + 0.5) * 255; data[at + 3] = 255;
  }
  return finish(w, h, data, repeat);
}
