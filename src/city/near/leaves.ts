import * as THREE from 'three';

const SIDE = 256;
/** Below this the leaf pattern is a hole. */
export const LEAF_EDGE = 0.4;

/**
 * Four little sprays of leaves in a square, drawn in code. Red: brightness, green: leaf or hole. Smaller sizes keep the same share
 * of leaf, otherwise crowns would go bald in the distance.
 */
export function leafLevels() {
  let state = 5;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647, first = new Float32Array(SIDE * SIDE * 2), half = SIDE / 2;
  for (let k = 0; k < 4; k++) for (let n = 0; n < 60; n++) {
    const turn = random() * Math.PI * 2, away = Math.sqrt(random()) * half * 0.36, x = ((k % 2) + 0.5) * half + Math.cos(turn) * away, y = (Math.floor(k / 2) + 0.5) * half + Math.sin(turn) * away;
    const long = half * (0.075 + random() * 0.055), angle = turn + (random() - 0.5) * 2, cos = Math.cos(angle), sin = Math.sin(angle), light = 0.55 + random() * 0.45;
    for (let j = Math.floor(y - long); j <= y + long; j++) for (let i = Math.floor(x - long); i <= x + long; i++) {
      // Along the leaf from -1 to 1; it is widest a little before the middle and pointed at the end.
      const u = ((i - x) * cos + (j - y) * sin) / long, v = ((j - y) * cos - (i - x) * sin) / long;
      if (Math.abs(u) >= 1) continue;
      const inside = 0.42 * (1 - u * u) * (1 - 0.35 * u) - Math.abs(v);
      if (inside <= 0) continue;
      const at = (j * SIDE + i) * 2, cover = Math.min(1, inside * long);
      if (cover >= first[at + 1] || cover > 0.6) { first[at] = light * (Math.abs(v) < 0.05 ? 0.75 : 1); first[at + 1] = Math.max(cover, first[at + 1]); }
    }
  }
  const share = (a: Float32Array, scale: number) => { let n = 0; for (let i = 1; i < a.length; i += 2) if (a[i] * scale >= LEAF_EDGE) n++; return n / (a.length / 2); }, wanted = share(first, 1);
  const levels: { width: number; height: number; data: Uint8Array<ArrayBuffer> }[] = [];
  for (let side = SIDE, a = first; ; ) {
    let low = 0.5, high = 4;
    for (let i = 0; i < 12; i++) { const middle = (low + high) / 2; if (share(a, middle) < wanted) low = middle; else high = middle; }
    const data = new Uint8Array(side * side * 4).fill(255), scale = side === SIDE ? 1 : high;
    // Holes get the brightness of an average leaf, so edges have no dark rim.
    for (let i = 0; i < side * side; i++) { const cover = a[i * 2 + 1]; data[i * 4] = Math.round((cover > 0 ? Math.min(1, a[i * 2]) : 0.75) * 255); data[i * 4 + 1] = Math.round(Math.min(1, cover * scale) * 255); }
    levels.push({ width: side, height: side, data });
    if (side === 1) break;
    const next = side / 2, b = new Float32Array(next * next * 2);
    for (let y = 0; y < next; y++) for (let x = 0; x < next; x++) {
      let light = 0, cover = 0;
      for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const at = ((y * 2 + j) * side + x * 2 + i) * 2; light += a[at] * a[at + 1]; cover += a[at + 1]; }
      b[(y * next + x) * 2] = cover ? light / cover : 0; b[(y * next + x) * 2 + 1] = cover / 4;
    }
    side = next; a = b;
  }
  return levels;
}

let shared: THREE.DataTexture | undefined;
export function leafTexture(): THREE.DataTexture {
  if (shared) return shared;
  const levels = leafLevels(), texture = new THREE.DataTexture(levels[0].data, SIDE, SIDE);
  texture.mipmaps = levels; texture.minFilter = THREE.LinearMipmapLinearFilter; texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.anisotropy = 4; texture.needsUpdate = true;
  return (shared = texture);
}
