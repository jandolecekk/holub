import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import type { MeshSource, Tile } from './tree.ts';

/** Downloads and unpacks the shape and the photo of single tiles. */
export class TileLoader {
  bytes = 0; requests = 0;
  private readonly draco = new DRACOLoader().setWorkerLimit(4);
  private readonly source: MeshSource;

  constructor(source: MeshSource) { this.source = source; this.draco.preload(); }

  async geometry(tile: Tile, signal: AbortSignal): Promise<THREE.BufferGeometry> {
    const data = await this.get(tile.local ? `${this.source.bundleUrl}/${tile.geometry}.drc` : `${this.source.url}/nodes/${tile.geometry}/geometries/1`, signal);
    const raw = await new Promise<THREE.BufferGeometry>((resolve, reject) => {
      this.draco.parse(data, resolve, reject);
    });
    return orient(raw, this.source.scale);
  }

  async texture(tile: Tile, signal: AbortSignal): Promise<THREE.Texture> {
    const data = await this.get(tile.local ? `${this.source.bundleUrl}/${tile.texture}.jpg` : `${this.source.url}/nodes/${tile.texture}/textures/0`, signal);
    const texture = new THREE.Texture(await createImageBitmap(new Blob([data], { type: 'image/jpeg' })) as never);
    texture.colorSpace = THREE.SRGBColorSpace; texture.flipY = false;
    // The photo is cut into small pieces with black between them; mipmaps would drag that black in.
    texture.generateMipmaps = false; texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
  }

  private async get(url: string, signal: AbortSignal) {
    this.requests++;
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.arrayBuffer();
    this.bytes += data.byteLength;
    return data;
  }
}

/** Map axes (east, north, up) to game axes (east, up, south), in real metres, with smooth normals. */
function orient(raw: THREE.BufferGeometry, scale: number): THREE.BufferGeometry {
  const p = raw.attributes.position.array as Float32Array, out = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 3) { out[i] = p[i] * scale; out[i + 1] = p[i + 2]; out[i + 2] = -p[i + 1] * scale; }
  const same = sharedCorners(out), index = withoutScraps(out, same, raw.index?.array ?? Uint32Array.from({ length: out.length / 3 }, (_, i) => i));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(out, 3));
  geometry.setAttribute('uv', raw.attributes.uv);
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.setAttribute('normal', smoothNormals(out, same, index));
  geometry.computeBoundingSphere();
  return geometry;
}

/** The same corner appears once per piece of photo. Points every copy to the first one. */
function sharedCorners(p: Float32Array): Uint32Array {
  const count = p.length / 3, same = new Uint32Array(count), seen = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    // Half centimetres, packed into one number; tiles are at most a few kilometres wide.
    const key = (Math.round(p[i * 3] * 200) + 2 ** 20) * 2 ** 32 + ((Math.round(p[i * 3 + 1] * 200) & 0xffff) * 65536 + (Math.round(p[i * 3 + 2] * 200) & 0xffff)), first = seen.get(key);
    if (first === undefined) { seen.set(key, i); same[i] = i; } else same[i] = first;
  }
  return same;
}

/** Leaves out loose crumbs: half-captured people, lamps and wires that hang in the air. */
function withoutScraps(p: Float32Array, same: Uint32Array, index: ArrayLike<number>): Uint32Array<ArrayBuffer> {
  const CRUMB = 3.5, EDGE = 0.4, group = Uint32Array.from(same);
  const root = (i: number) => { while (group[i] !== i) i = group[i] = group[group[i]]; return i; };
  for (let t = 0; t < index.length; t += 3) { const a = root(same[index[t]]), b = root(same[index[t + 1]]); group[b] = a; group[root(same[index[t + 2]])] = a; }
  const box = new Map<number, number[]>(), whole = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < same.length; i++) {
    if (same[i] !== i) continue;
    const key = root(i);
    let b = box.get(key);
    if (!b) box.set(key, b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
    for (let k = 0; k < 3; k++) for (const to of [b, whole]) { to[k] = Math.min(to[k], p[i * 3 + k]); to[k + 3] = Math.max(to[k + 3], p[i * 3 + k]); }
  }
  // Whatever touches the edge of the tile may go on in the next one.
  const crumbs = new Set<number>();
  for (const [key, b] of box) if (Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]) < CRUMB && b[0] > whole[0] + EDGE && b[2] > whole[2] + EDGE && b[3] < whole[3] - EDGE && b[5] < whole[5] - EDGE) crumbs.add(key);
  const kept: number[] = [];
  for (let t = 0; t < index.length; t += 3) if (!crumbs.has(root(same[index[t]]))) kept.push(index[t], index[t + 1], index[t + 2]);
  return Uint32Array.from(kept);
}

function smoothNormals(p: Float32Array, same: Uint32Array, index: Uint32Array): THREE.BufferAttribute {
  const count = p.length / 3, sum = new Float32Array(p.length);
  for (let t = 0; t < index.length; t += 3) {
    const a = same[index[t]] * 3, b = same[index[t + 1]] * 3, c = same[index[t + 2]] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const v of [a, b, c]) { sum[v] += nx; sum[v + 1] += ny; sum[v + 2] += nz; }
  }
  const out = new Int8Array(count * 4);
  for (let i = 0; i < count; i++) {
    const s = same[i] * 3, l = Math.hypot(sum[s], sum[s + 1], sum[s + 2]) || 1;
    out[i * 4] = (sum[s] / l) * 127; out[i * 4 + 1] = (sum[s + 1] / l) * 127; out[i * 4 + 2] = (sum[s + 2] / l) * 127;
  }
  return new THREE.BufferAttribute(out, 4, true);
}

