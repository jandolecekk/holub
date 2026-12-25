import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import type { PictureAnswer, PictureJob } from './picture-worker.ts';
import type { Shape } from './shape.ts';
import type { MeshSource, Tile } from './tree.ts';

/** Sends jobs to a few workers in turn and gives each answer to whoever asked. */
class Crew<Job extends { id: number }, Answer extends { id: number }> {
  private readonly waiting = new Map<number, { worker: number; resolve: (answer: Answer) => void; reject: (reason: Error) => void }>(); private next = 0;
  private readonly workers: Worker[] = [];

  constructor(count: number, make: () => Worker) {
    const hire = (at: number, tries: number) => {
      const worker = this.workers[at] = make();
      worker.onmessage = ({ data }: MessageEvent<Answer>) => { this.waiting.get(data.id)?.resolve(data); this.waiting.delete(data.id); };
      // It did not start or fell over: its jobs are given back, and another one takes its place.
      worker.onerror = () => {
        for (const [id, job] of this.waiting) if (job.worker === at) { this.waiting.delete(id); job.reject(new Error('A worker stopped')); }
        worker.terminate();
        if (tries) hire(at, tries - 1);
      };
    };
    for (let i = 0; i < count; i++) hire(i, 3);
  }

  /** How many of them get work. */
  busy = Infinity;

  ask(job: Omit<Job, 'id'>, give: Transferable[]): Promise<Answer> {
    const id = this.next++, worker = id % Math.min(this.busy, this.workers.length);
    return new Promise((resolve, reject) => { this.waiting.set(id, { worker, resolve, reject }); this.workers[worker].postMessage({ id, ...job }, give); });
  }
}
type ShapeJob = { id: number; position: Float32Array; index: Uint32Array | null; scale: number };

/** Processors for photos, the slow part of getting a tile ready. The near city and the game itself need some too. */
const PACKERS = Math.min(6, Math.max(2, (globalThis.navigator?.hardwareConcurrency ?? 4) - 3)), IN_FLIGHT = 4;

/** Downloads and unpacks the shape and the photo of single tiles. */
export class TileLoader {
  bytes = 0; requests = 0;
  /** When anything last arrived, from the network or from a worker. Silence means something is stuck. */
  heard = 0;
  private readonly draco = new DRACOLoader().setWorkerLimit(4);
  private readonly source: MeshSource; private readonly packed: boolean;
  private readonly files = new Map<number, Promise<{ shape: ArrayBuffer; photo: ArrayBuffer }>>();
  private readonly shapes = new Crew<ShapeJob, { id: number; shape: Shape }>(2, () => new Worker(new URL('./shape-worker.ts', import.meta.url), { type: 'module' }));
  private readonly pictures = new Crew<PictureJob, PictureAnswer>(PACKERS, () => new Worker(new URL('./picture-worker.ts', import.meta.url), { type: 'module' }));

  /** `packed`: the graphics card reads BC1 blocks, as on desktops. Otherwise photos go up as plain colours. */
  constructor(source: MeshSource, packed: boolean) { this.source = source; this.packed = packed; this.draco.preload(); }

  /** The loading screen is gone: from now on other things need processors as well. */
  calm() { this.pictures.busy = IN_FLIGHT; }

  async geometry(tile: Tile, signal: AbortSignal): Promise<THREE.BufferGeometry> {
    const data = tile.local ? (await this.bundled(tile, signal)).shape : await this.get(`${this.source.url}/nodes/${tile.geometry}/geometries/1`, signal);
    const raw = await new Promise<THREE.BufferGeometry>((resolve, reject) => { this.draco.parse(data, resolve, reject); });
    this.heard = performance.now();
    const position = raw.attributes.position.array as Float32Array<ArrayBuffer>, index = (raw.index?.array ?? null) as Uint32Array<ArrayBuffer> | null;
    const { shape } = await this.shapes.ask({ position, index, scale: this.source.scale }, index ? [position.buffer, index.buffer] : [position.buffer]), geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(shape.position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(shape.normal, 4, true));
    geometry.setAttribute('uv', raw.attributes.uv);
    geometry.setIndex(new THREE.BufferAttribute(shape.index, 1));
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), tile.radius * 1.05);
    return geometry;
  }

  /** The photo and its smaller copies, and the bytes they take on the graphics card. */
  async texture(tile: Tile, signal: AbortSignal): Promise<{ texture: THREE.Texture; bytes: number }> {
    const jpeg = tile.local ? (await this.bundled(tile, signal)).photo : await this.get(`${this.source.url}/nodes/${tile.texture}/textures/0`, signal);
    const { levels, error } = await this.pictures.ask({ jpeg, packed: this.packed }, [jpeg]);
    this.heard = performance.now();
    if (error) throw new Error(error);
    const { width, height, data } = levels[0], bytes = levels.reduce((sum, l) => sum + l.data.byteLength, 0);
    const texture = this.packed ? new THREE.CompressedTexture(levels, width, height, THREE.RGBA_S3TC_DXT1_Format) : new THREE.DataTexture(data, width, height);
    if (!this.packed) texture.mipmaps = levels;
    // Plain colours must not be marked sRGB: Chrome on a Mac takes 6 ms instead of half a one to send such a photo.
    // The shader of the tiles decodes them instead, see photo-material.ts.
    texture.colorSpace = this.packed ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.generateMipmaps = false; texture.minFilter = THREE.LinearMipmapLinearFilter; texture.magFilter = THREE.LinearFilter; texture.anisotropy = 4;
    // Once the graphics card has them, the copies here are only a burden.
    texture.onUpdate = () => { texture.mipmaps = []; if (!this.packed) texture.image = { width, height, data: null }; };
    texture.needsUpdate = true;
    return { texture, bytes };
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

  private async get(url: string, signal: AbortSignal) {
    this.requests++;
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.arrayBuffer();
    this.bytes += data.byteLength; this.heard = performance.now();
    return data;
  }
}
