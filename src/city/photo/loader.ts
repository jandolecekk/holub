import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { streaming } from './options.ts';
import type { Shape } from './shape.ts';
import type { MeshSource, Tile } from './tree.ts';

interface Packed { id: number; width: number; height: number; blocks: Uint8Array<ArrayBuffer>; error?: string }

/** Downloads and unpacks the shape and the photo of single tiles. */
export class TileLoader {
  bytes = 0; requests = 0;
  private readonly draco = new DRACOLoader().setWorkerLimit(4);
  private readonly source: MeshSource;
  private readonly files = new Map<number, Promise<{ shape: ArrayBuffer; photo: ArrayBuffer }>>();
  private readonly waiting = new Map<number, (shape: Shape) => void>(); private nextId = 0;
  private readonly workers = [0, 1].map(() => {
    const worker = new Worker(new URL('./shape-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<{ id: number; shape: Shape }>) => { this.waiting.get(data.id)?.(data.shape); this.waiting.delete(data.id); };
    return worker;
  });

  private readonly pictures = new Map<number, (answer: Packed) => void>();
  private readonly packers = streaming.photos !== 'bc1' ? [] : [0, 1, 2].map(() => {
    const worker = new Worker(new URL('./picture-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<Packed>) => { this.pictures.get(data.id)?.(data); this.pictures.delete(data.id); };
    return worker;
  });

  constructor(source: MeshSource) { this.source = source; this.draco.preload(); }

  async geometry(tile: Tile, signal: AbortSignal): Promise<THREE.BufferGeometry> {
    const data = tile.local ? (await this.bundled(tile, signal)).shape : await this.get(`${this.source.url}/nodes/${tile.geometry}/geometries/1`, signal);
    const raw = await new Promise<THREE.BufferGeometry>((resolve, reject) => {
      this.draco.parse(data, resolve, reject);
    });
    const shape = await this.prepare(raw), geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(shape.position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(shape.normal, 4, true));
    geometry.setAttribute('uv', raw.attributes.uv);
    geometry.setIndex(new THREE.BufferAttribute(shape.index, 1));
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), tile.radius * 1.05);
    return geometry;
  }

  async texture(tile: Tile, signal: AbortSignal): Promise<THREE.Texture> {
    const data = tile.local ? (await this.bundled(tile, signal)).photo : await this.get(`${this.source.url}/nodes/${tile.texture}/textures/0`, signal);
    if (streaming.photos === 'bc1') return this.packed(data);
    const texture = new THREE.Texture(await createImageBitmap(new Blob([data], { type: 'image/jpeg' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }) as never);
    texture.colorSpace = streaming.photos === 'linear' ? THREE.NoColorSpace : THREE.SRGBColorSpace; texture.flipY = false;
    // The photo is cut into small pieces with black between them; mipmaps would drag that black in.
    texture.generateMipmaps = false; texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
  }

  private async packed(jpeg: ArrayBuffer) {
    const id = this.nextId++, { width, height, blocks, error } = await new Promise<Packed>((resolve) => { this.pictures.set(id, resolve); this.packers[id % this.packers.length].postMessage({ id, jpeg }, [jpeg]); });
    if (error) throw new Error(error);
    const texture = new THREE.CompressedTexture([{ data: blocks, width, height }], width, height, THREE.RGBA_S3TC_DXT1_Format);
    texture.colorSpace = THREE.SRGBColorSpace; texture.generateMipmaps = false; texture.minFilter = texture.magFilter = THREE.LinearFilter; texture.needsUpdate = true;
    // Once the card has the blocks, the copy here is only a burden.
    texture.onUpdate = () => { texture.mipmaps = []; };
    return texture;
  }

  /** Bundled tiles keep shape and photo in one file: length of the shape, shape, photo. */
  private bundled(tile: Tile, signal: AbortSignal): Promise<{ shape: ArrayBuffer; photo: ArrayBuffer }> {
    let file = this.files.get(tile.index);
    if (!file) {
      file = this.get(`${this.source.bundleUrl}/${tile.index}.tile`, signal).then((data) => {
        const length = new DataView(data).getUint32(0, true);
        return { shape: data.slice(4, 4 + length), photo: data.slice(4 + length) };
      });
      this.files.set(tile.index, file);
      // Shape and photo are asked for together; afterwards the file is not needed.
      const drop = () => { setTimeout(() => this.files.delete(tile.index), 50); };
      file.then(drop, () => this.files.delete(tile.index));
    }
    return file;
  }

  private prepare(raw: THREE.BufferGeometry): Promise<Shape> {
    const id = this.nextId++, position = raw.attributes.position.array as Float32Array<ArrayBuffer>, index = (raw.index?.array ?? null) as Uint32Array<ArrayBuffer> | null;
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.workers[id % this.workers.length].postMessage({ id, position, index, scale: this.source.scale }, index ? [position.buffer, index.buffer] : [position.buffer]);
    });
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
