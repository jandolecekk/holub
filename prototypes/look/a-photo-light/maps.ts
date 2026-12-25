import * as THREE from 'three';
import type { City } from '../../../src/city/load.ts';

/** A square of ground: x and z of its middle, side in metres. */
export type Area = { x: number; z: number; size: number };

function finish<T extends THREE.DataTexture>(texture: T, filter: THREE.MagnificationTextureFilter = THREE.LinearFilter): T {
  texture.minFilter = filter; texture.magFilter = filter; texture.unpackAlignment = 1; texture.needsUpdate = true;
  return texture;
}

/** Height of the pavement without what stands on it, one value per metre: the ground, or the roadway of a bridge. */
export function floorMap({ heights }: City, area: Area): THREE.DataTexture {
  const n = area.size, out = new Uint16Array(n * n), near: number[] = [];
  const roadway = (heights as unknown as { under: Float32Array }).under, cols = Math.ceil(heights.width);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const x = area.x - n / 2 + c + 0.5, z = area.z - n / 2 + r + 0.5, ground = heights.ground(x, z);
    const i = Math.floor(x + heights.width / 2), j = Math.floor(z + heights.depth / 2);
    const road = i >= 0 && j >= 0 && i < cols && j < Math.ceil(heights.depth) ? roadway[j * cols + i] : -Infinity, bridge = road > ground + 1.5, base = bridge ? road : ground;
    near.length = 0;
    // Measured heights around that could be pavement; a low one of them, because people and stalls only add height.
    // The modelled roadway lies up to 2 m too high (it has the parapet in it), so on bridges only the measured one counts.
    for (let v = -3; v <= 3; v++) for (let u = -3; u <= 3; u++) { const h = bridge ? heights.deck(x + u, z + v) : heights.surface(x + u, z + v, -Infinity); if (bridge ? h > ground + 1.5 && h < base + 0.5 : Math.abs(h - base) < 1.2) near.push(h); }
    near.sort((a, b) => a - b);
    out[r * n + c] = THREE.DataUtils.toHalfFloat(near.length > 5 ? near[near.length >> 2] : base);
  }
  return finish(new THREE.DataTexture(out, n, n, THREE.RedFormat, THREE.HalfFloatType));
}

/** How much of the sky is seen from 1.5 m, 8 m and 20 m above the ground (red, green, blue). Makes narrow streets darker than squares. */
export const OPEN_LEVELS = [1.5, 8, 20];
export function openMap({ heights }: City, area: Area, step = 2): THREE.DataTexture {
  const n = area.size / step, tops = new Float32Array(n * n), data = new Uint8Array(n * n * 4).fill(255), AROUND = 12;
  const reach = [3, 5, 8, 12, 18, 27, 40, 62, 95];
  const rays = Array.from({ length: AROUND }, (_, a) => reach.map((d) => { const w = ((a + 0.5) / AROUND) * 2 * Math.PI; return [Math.round((Math.cos(w) * d) / step), Math.round((Math.sin(w) * d) / step), d]; }));
  const at = (k: number) => area.x - area.size / 2 + (k + 0.5) * step, below = (k: number) => area.z - area.size / 2 + (k + 0.5) * step;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) tops[r * n + c] = heights.surface(at(c), below(r));
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const top = tops[r * n + c], ground = heights.ground(at(c), below(r));
    for (let l = 0; l < 3; l++) {
      const eye = Math.max(ground + OPEN_LEVELS[l], top - ground > 3 ? top + 0.5 : -Infinity);
      let seen = 0;
      for (const ray of rays) {
        let steep = 0;
        for (const [u, v, d] of ray) { const i = c + u, j = r + v; if (i < 0 || j < 0 || i >= n || j >= n) break; steep = Math.max(steep, (tops[j * n + i] - eye) / d); }
        seen += 1 / (1 + steep * steep); // cosine weighted: 1 - sin^2 of the roof line
      }
      data[(r * n + c) * 4 + l] = Math.round((seen / AROUND) * 255);
    }
  }
  return finish(new THREE.DataTexture(data, n, n, THREE.RGBAFormat));
}

/**
 * Directions of the clean building walls nearby, two per square metre (corners). The photographed walls are wavy;
 * lit with these they look flat. Only directions are taken, the shape stays as it is.
 */
export function wallMap(city: City, area: Area) {
  const n = area.size, data = new Uint8Array(n * n * 4).fill(128), distance = new Float32Array(n * n * 2).fill(9), dir = new Float32Array(n * n * 4), REACH = 3;
  const ox = area.x - n / 2, oz = area.z - n / 2;
  for (const source of [city.buildings, city.bridges]) {
    const p = source.attributes.position.array;
    for (let t = 0; t < p.length; t += 9) {
      const x0 = Math.min(p[t], p[t + 3], p[t + 6]) - ox, z0 = Math.min(p[t + 2], p[t + 5], p[t + 8]) - oz, x1 = Math.max(p[t], p[t + 3], p[t + 6]) - ox, z1 = Math.max(p[t + 2], p[t + 5], p[t + 8]) - oz;
      if (x1 < 0 || z1 < 0 || x0 > n || z0 > n) continue;
      const ux = p[t + 3] - p[t], uy = p[t + 4] - p[t + 1], uz = p[t + 5] - p[t + 2], vx = p[t + 6] - p[t], vy = p[t + 7] - p[t + 1], vz = p[t + 8] - p[t + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, flat = Math.hypot(nx, nz), area2 = Math.hypot(flat, ny);
      const tall = Math.max(p[t + 1], p[t + 4], p[t + 7]) - Math.min(p[t + 1], p[t + 4], p[t + 7]);
      if (area2 < 0.4 || flat < area2 * 0.98 || tall < 3) continue; // slivers, roofs, dormers and chimneys
      const wx = nx / flat, wz = nz / flat, tx = -wz, tz = wx;
      // Seen from above a wall is a line: walk along it.
      let from = Infinity, to = -Infinity;
      for (let k = 0; k < 9; k += 3) { const s = (p[t + k] - p[t]) * tx + (p[t + k + 2] - p[t + 2]) * tz; from = Math.min(from, s); to = Math.max(to, s); }
      if (to - from < 2) continue;
      for (let s = from; s <= to + 0.7; s += 0.7) {
        const at = Math.min(s, to), x = p[t] + tx * at - ox, z = p[t + 2] + tz * at - oz, c0 = Math.floor(x), r0 = Math.floor(z);
        for (let r = Math.max(0, r0 - REACH); r <= Math.min(n - 1, r0 + REACH); r++) for (let c = Math.max(0, c0 - REACH); c <= Math.min(n - 1, c0 + REACH); c++) {
          const d = Math.hypot(c + 0.5 - x, r + 0.5 - z), i = r * n + c, a = i * 2, b = i * 4;
          if (d > REACH) continue;
          const same = Math.abs(dir[b] * wx + dir[b + 1] * wz) > 0.8;
          if (d < distance[a]) {
            if (!same) { distance[a + 1] = distance[a]; dir[b + 2] = dir[b]; dir[b + 3] = dir[b + 1]; }
            distance[a] = d; dir[b] = wx; dir[b + 1] = wz;
          } else if (!same && d < distance[a + 1]) { distance[a + 1] = d; dir[b + 2] = wx; dir[b + 3] = wz; }
        }
      }
    }
  }
  for (let i = 0; i < dir.length; i++) data[i] = Math.round((dir[i] * 0.5 + 0.5) * 254);
  const texture = finish(new THREE.DataTexture(data, n, n, THREE.RGBAFormat), THREE.NearestFilter);
  /** 1 at a wall, falling to 0 a few metres away. Goes into the alpha of the sky map, where it is read smoothly: no hard edges. */
  const addTrust = (map: THREE.DataTexture) => {
    const to = map.image.data as Uint8Array, m = map.image.width, step = n / m, trust = (c: number, r: number) => (c < 0 || r < 0 || c >= n || r >= n ? 0 : Math.max(0, Math.min(1, 1.7 - distance[(r * n + c) * 2] / 1.6)));
    for (let r = 0; r < m; r++) for (let c = 0; c < m; c++) {
      let sum = 0;
      for (let v = 0; v < 4; v++) for (let u = 0; u < 4; u++) sum += trust(c * step + u - 1, r * step + v - 1);
      to[(r * m + c) * 4 + 3] = Math.round((sum / 16) * 255);
    }
    map.needsUpdate = true;
  };
  return { texture, addTrust };
}
