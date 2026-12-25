import * as THREE from 'three';
import { seeded } from './random.ts';

/** Two stains for flat ground, then two with runs for walls and steep roofs. */
export const FLAT_STAINS = 2, STAINS = 4;
const SIZE = 256;

/**
 * Paints the stains as a thick, wet liquid: chalky white with an uneven grey-green middle.
 * Colour with opacity, and a normal map so the low sun catches the edge.
 */
export function stainTextures(): { map: THREE.DataTexture; normalMap: THREE.DataTexture } {
  const width = SIZE * STAINS, height = new Float32Array(width * SIZE), core = new Float32Array(width * SIZE);
  for (let s = 0; s < STAINS; s++) paint(s, height, core, width);
  const color = new Uint8Array(width * SIZE * 4), normal = new Uint8Array(width * SIZE * 4);
  const at = (x: number, y: number) => height[Math.min(SIZE - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))];
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, h = height[i], alpha = smooth(0.42, 0.56, h), dark = core[i] * alpha;
    const grain = 0.94 + 0.06 * noise(x * 0.35, y * 0.35), thin = 0.86 + 0.14 * smooth(0.5, 0.95, h);
    // Chalk white over olive and umber, never one flat tone.
    const olive = noise(x * 0.09 + 40, y * 0.09);
    color[i * 4] = 255 * grain * thin * mix(0.93, mix(0.27, 0.42, olive), dark);
    color[i * 4 + 1] = 255 * grain * thin * mix(0.92, mix(0.27, 0.38, olive), dark);
    color[i * 4 + 2] = 255 * grain * thin * mix(0.86, mix(0.17, 0.25, olive), dark);
    color[i * 4 + 3] = 255 * alpha;
    const dome = (v: number) => smooth(0.4, 0.95, v), nx = (dome(at(x - 1, y)) - dome(at(x + 1, y))) * 5, ny = (dome(at(x, y - 1)) - dome(at(x, y + 1))) * 5, l = Math.hypot(nx, ny, 1);
    normal[i * 4] = (nx / l * 0.5 + 0.5) * 255; normal[i * 4 + 1] = (ny / l * 0.5 + 0.5) * 255; normal[i * 4 + 2] = (0.5 / l + 0.5) * 255; normal[i * 4 + 3] = 255;
  }
  const texture = (data: Uint8Array, space: string) => {
    const t = new THREE.DataTexture(data, width, SIZE);
    t.colorSpace = space as THREE.ColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
    return t;
  };
  return { map: texture(color, THREE.SRGBColorSpace), normalMap: texture(normal, THREE.NoColorSpace) };
}

/** Adds up soft blobs; where the sum passes a threshold there is liquid. Row 0 is the bottom. */
function paint(s: number, height: Float32Array, core: Float32Array, width: number) {
  const random = seeded(77 + s * 13), runs = s >= FLAT_STAINS, cx = 0.5, cy = runs ? 0.68 : 0.5;
  const blobs: [x: number, y: number, rx: number, ry: number, power: number][] = [[cx, cy, 0.13, 0.12, 1.5]];
  for (let i = 0; i < 7; i++) { const a = random() * 6.28, r = 0.05 + random() * 0.07; blobs.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0.05 + random() * 0.05, 0.05 + random() * 0.05, 0.9]); }
  // Rays thrown outwards: a thin neck and a bead at its end.
  for (let i = 0, n = 11 + s * 2; i < n; i++) {
    const a = (i / n) * 6.28 + random() * 0.4, far = (0.17 + random() ** 1.6 * 0.24) * (runs ? 0.72 : 1);
    for (let k = 0; k < 5; k++) { const r = 0.1 + ((far - 0.1) * k) / 4, thick = 0.02 * (1 - k * 0.15); blobs.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, thick, thick, 0.75]); }
    const bead = 0.011 + random() * 0.017;
    blobs.push([cx + Math.cos(a) * far, cy + Math.sin(a) * far, bead, bead, 1.1]);
    if (random() < 0.7) { const r = far + 0.03 + random() * 0.05, dot = 0.006 + random() * 0.008; blobs.push([cx + Math.cos(a + 0.05) * r, cy + Math.sin(a + 0.05) * r, dot, dot, 1.2]); }
  }
  if (runs) for (let i = 0; i < 5; i++) {
    const x = cx + (i - 2) * 0.05 + (random() - 0.5) * 0.03, end = 0.07 + random() * 0.35;
    for (let y = cy; y > end; y -= 0.012) blobs.push([x + Math.sin(y * 21 + i) * 0.004, y, 0.013, 0.02, 0.42]);
    blobs.push([x + Math.sin(end * 21 + i) * 0.004, end, 0.017, 0.024, 1.1]);
  }
  for (const [bx, by, rx, ry, power] of blobs) {
    const x0 = Math.max(0, Math.floor((bx - rx * 3) * SIZE)), x1 = Math.min(SIZE - 1, Math.ceil((bx + rx * 3) * SIZE)), y0 = Math.max(0, Math.floor((by - ry * 3) * SIZE)), y1 = Math.min(SIZE - 1, Math.ceil((by + ry * 3) * SIZE));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) height[y * width + s * SIZE + x] += power * Math.exp(-(((x / SIZE - bx) / rx) ** 2 + ((y / SIZE - by) / ry) ** 2));
  }
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const i = y * width + s * SIZE + x, d = Math.hypot(x / SIZE - cx - 0.012, y / SIZE - cy + 0.01), wobble = noise(x * 0.06 + s * 50, y * 0.06);
    height[i] *= 0.88 + 0.24 * noise(x * 0.12 + s * 30, y * 0.12);
    core[i] = smooth(0.105, 0.03, d + (wobble - 0.5) * 0.09) * 0.92;
  }
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (x: number, y: number) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
function noise(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y), u = smooth(0, 1, x - i), v = smooth(0, 1, y - j);
  return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v);
}
