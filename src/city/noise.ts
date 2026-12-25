import * as THREE from 'three';

const SIZE = 256;

/**
 * One repeating texture for all surface detail. RG: slope of a rippled surface, B: soft patches, A: fine grain.
 * Mipmaps flatten it with distance, so nothing shimmers.
 */
function build(): THREE.DataTexture {
  let state = 7;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
  const lattices = Array.from({ length: 7 }, (_, o) => Float32Array.from({ length: 4 ** (o + 2) }, random));
  /** Smooth repeating noise with 4 * 2^octave cells across the texture. */
  const value = (octave: number, x: number, y: number) => {
    const cells = 2 ** (octave + 2), grid = lattices[octave], u = (x / SIZE) * cells, v = (y / SIZE) * cells;
    const i = Math.floor(u), j = Math.floor(v), smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10), a = smooth(u - i), b = smooth(v - j);
    const at = (p: number, q: number) => grid[(q % cells) * cells + (p % cells)];
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
  const sum = (x: number, y: number, from: number, to: number, gain: number) => {
    let total = 0, weight = 0;
    for (let o = from, a = 1; o <= to; o++, a *= gain) { total += value(o, x, y) * a; weight += a; }
    return total / weight;
  };
  const ripple = new Float32Array(SIZE * SIZE), data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) ripple[y * SIZE + x] = sum(x, y, 0, 4, 0.52);
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const at = y * SIZE + x, next = (p: number, q: number) => ripple[((q + SIZE) % SIZE) * SIZE + ((p + SIZE) % SIZE)];
    data[at * 4] = byte(0.5 + (next(x + 1, y) - next(x - 1, y)) * 4);
    data[at * 4 + 1] = byte(0.5 + (next(x, y + 1) - next(x, y - 1)) * 4);
    data[at * 4 + 2] = byte((sum(x, y, 0, 5, 0.6) - 0.5) * 1.8 + 0.5);
    data[at * 4 + 3] = byte(sum(x, y, 4, 6, 0.9));
  }
  const texture = new THREE.DataTexture(data, SIZE, SIZE);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter; texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true; texture.anisotropy = 4; texture.needsUpdate = true;
  return texture;
}

let shared: THREE.DataTexture | undefined;
export const noiseTexture = () => (shared ??= build());
