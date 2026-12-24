import * as THREE from 'three';
import { TileLoader } from './loader.ts';
import { TileTree, type MeshSource, type Tile } from './tree.ts';

/** Seen only by the sun: rough shapes that throw shadows even when they are out of view. */
export const SHADOW_LAYER = 1;

const PARALLEL = 24, UPLOAD_BYTES = 2.2e6, SHADOW_REACH = 300, SHADOW_NEAR = 110;
/** Metres after which the haze in world/atmosphere.ts hides everything. */
const HAZE_END = 2950;
/** Levels above this one squeeze whole districts into a few triangles and are never shown. */
const COARSEST = 9;

interface Entry {
  tile: Tile;
  shape: 'none' | 'loading' | 'ready' | 'failed'; photo: 'none' | 'loading' | 'ready' | 'failed';
  geometry: THREE.BufferGeometry | null; texture: THREE.Texture | null; mesh: THREE.Mesh | null; caster: THREE.Mesh | null;
  bytes: number; used: number; retryAt: number; abort: AbortController | null;
}
interface Wish { entry: Entry; photo: boolean; weight: number }

/**
 * The photographed city. Every frame it picks the tiles that look sharp enough from where the camera is, asks for
 * finer ones, and keeps showing the coarser parent until all its visible children are here, so there are no holes.
 */
export class PhotoMesh extends THREE.Object3D {
  // The renderer calls update(camera) by itself on objects that say they are a level-of-detail switch.
  readonly isLOD = true; autoUpdate = true;
  /** Below 1 asks for sharper tiles, above 1 for coarser ones. Rises by itself when the machine cannot keep up. */
  coarseness = 1.5; finest = 1.5; adapt = true; memoryLimit = 600e6;
  readonly stats = { shown: 0, triangles: 0, memory: 0, waiting: 0, loading: 0 };
  readonly tree: TileTree; readonly loader: TileLoader;
  private readonly entries = new Map<number, Entry>();
  private readonly frustum = new THREE.Frustum(); private readonly eye = new THREE.Vector3(); private readonly sphere = new THREE.Sphere();
  private readonly material: (texture: THREE.Texture) => THREE.Material;
  private readonly casterMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  private renderer: THREE.WebGLRenderer | null = null;
  private wishes: Wish[] = []; private frame = 0; private last = 0; private pace = 16; private active = 0; private uploading = 0; private starved = 0; private pixels = 1000;

  constructor(source: MeshSource, material: (texture: THREE.Texture) => THREE.Material) {
    super();
    this.tree = new TileTree(source); this.loader = new TileLoader(source); this.material = material;
    this.matrixAutoUpdate = false;
    // Respect visitors who ask their browser to save data.
    if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) this.coarseness = this.finest = 3;
  }

  update(camera: THREE.PerspectiveCamera) {
    this.keepPace();
    const root = this.tree.start();
    this.frame++; this.uploading = 0; this.starved = 0;
    if (!root) return;
    for (const child of this.children) child.visible = false;
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.pixels = innerHeight * Math.min(devicePixelRatio, 1.5) * camera.projectionMatrix.elements[5];
    this.wishes = []; this.stats.shown = this.stats.triangles = 0;
    this.pick(root);
    this.pickCasters(root);
    this.request();
    this.forget();
  }

  /** Tiles never move; checking hundreds of them every frame would be wasted. */
  updateMatrixWorld() {}

  /** Loads a rough version of the whole town, so the first picture is not empty. Resolves even when some of it fails. */
  async warmUp(reach = 1300, depth = 11) {
    const list: Entry[] = [], visit = (tile: Tile) => {
      if (tile.center.length() - tile.radius > reach) return;
      if (tile.depth === depth) { if (tile.geometry !== null && tile.local) list.push(this.entry(tile)); return; }
      for (const child of this.tree.expand(tile) ?? []) visit(child);
    };
    const root = this.tree.start();
    if (root) visit(root);
    this.wishes = list.map((entry) => ({ entry, photo: true, weight: 1 }));
    this.request();
    while (list.some((e) => e.shape === 'none' || e.shape === 'loading' || e.photo === 'none' || e.photo === 'loading')) await new Promise((r) => setTimeout(r, 30));
  }

  private keepPace() {
    const now = performance.now(), took = now - this.last;
    this.last = now;
    if (!this.adapt || took > 250) return; // a hidden page or a single hiccup says nothing
    this.pace += (took - this.pace) * 0.03;
    if (this.pace > 24) this.coarseness = Math.min(2.4, this.coarseness * 1.004);
    else if (this.pace < 19) this.coarseness = Math.max(this.finest, this.coarseness * 0.998);
  }

  /** Shows a tile or, when they are needed and here, its children. Returns whether the area is covered. */
  private pick(tile: Tile): void {
    if (tile.depth < COARSEST) {
      for (const child of this.tree.expand(tile) ?? []) if (this.visibleTile(child)) this.pick(child);
      return;
    }
    // Haze softens what is far, so fewer pieces do there.
    const far = Math.min(1, Math.max(0, (tile.center.distanceTo(this.eye) - 250) / 900));
    const refine = this.size(tile) > tile.limit * this.coarseness * (1 + 0.35 * far) || tile.geometry === null;
    if (refine && tile.childIndices.length) {
      const children = this.tree.expand(tile);
      if (children) {
        const seen = children.filter((c) => this.visibleTile(c));
        let ready = true;
        for (const child of seen) if (child.geometry !== null && !this.prepare(child, true)) ready = false;
        if (ready || tile.geometry === null || !this.has(tile)) {
          for (const child of seen) this.pick(child);
          this.touch(tile);
          return;
        }
      }
    }
    if (tile.geometry !== null && this.prepare(tile, true)) this.show(tile);
  }

  private pickCasters(tile: Tile): void {
    if (tile.center.distanceTo(this.eye) - tile.radius > SHADOW_REACH) return;
    // Finer shapes near the player, about 50 m wide; rougher ones further off.
    if (tile.radius > (tile.center.distanceTo(this.eye) - tile.radius < SHADOW_NEAR ? 50 : 95) && tile.childIndices.length) {
      const children = this.tree.expand(tile);
      if (children) for (const child of children) this.pickCasters(child);
      return;
    }
    if (tile.geometry === null) return;
    const entry = this.entry(tile);
    entry.used = this.frame;
    if (entry.shape !== 'ready') { if (entry.shape === 'none') this.wishes.push({ entry, photo: false, weight: this.size(tile) * 0.3 }); return; }
    if (!entry.caster) {
      entry.caster = this.place(new THREE.Mesh(entry.geometry!, this.casterMaterial), tile);
      entry.caster.castShadow = true; entry.caster.layers.set(SHADOW_LAYER);
    }
    entry.caster.visible = true;
  }

  private show(tile: Tile) {
    const entry = this.entries.get(tile.index)!;
    entry.mesh!.visible = true;
    this.stats.shown++; this.stats.triangles += (entry.geometry!.index?.count ?? entry.geometry!.attributes.position.count) / 3;
  }

  private place(mesh: THREE.Mesh, tile: Tile) {
    mesh.position.copy(tile.center); mesh.updateMatrix(); mesh.updateMatrixWorld(true); mesh.matrixAutoUpdate = false;
    this.add(mesh);
    return mesh;
  }

  /** True when a tile can be drawn right now; otherwise puts it on the list. */
  private prepare(tile: Tile, photo: boolean): boolean {
    const entry = this.entry(tile);
    entry.used = this.frame;
    if (entry.shape === 'ready' && entry.photo === 'ready') {
      if (entry.mesh) return true;
      // Sending a photo to the graphics card takes time, so a frame takes one or two; more while the first view fills in.
      if (this.uploading >= (this.frame < 240 ? 4 : 1) * UPLOAD_BYTES) { this.starved++; return false; }
      this.renderer?.initTexture(entry.texture!);
      entry.mesh = this.place(new THREE.Mesh(entry.geometry!, this.material(entry.texture!)), tile);
      entry.mesh.receiveShadow = true; entry.mesh.visible = false;
      entry.mesh.onBeforeRender = (renderer) => { this.renderer = renderer; };
      this.uploading += entry.bytes;
      return true;
    }
    if (entry.shape === 'none' || entry.photo === 'none') this.wishes.push({ entry, photo, weight: this.size(tile) / Math.max(tile.limit, 1) + (20 - tile.depth) * 0.5 });
    return false; // also after a failed download: the coarser parent stays until a later try works
  }

  private has(tile: Tile) { const e = this.entries.get(tile.index); return !!e?.mesh; }
  private touch(tile: Tile) { const e = this.entries.get(tile.index); if (e) e.used = this.frame; }
  private visibleTile(tile: Tile) {
    if (tile.center.distanceTo(this.eye) - tile.radius > HAZE_END) return false;
    this.sphere.set(tile.center, tile.radius); return this.frustum.intersectsSphere(this.sphere);
  }
  /** Side in pixels the tile takes on screen. */
  private size(tile: Tile) { return (tile.radius / Math.max(tile.center.distanceTo(this.eye), tile.radius * 0.6)) * this.pixels; }

  private entry(tile: Tile): Entry {
    let entry = this.entries.get(tile.index);
    if (!entry) this.entries.set(tile.index, entry = { tile, shape: 'none', photo: 'none', geometry: null, texture: null, mesh: null, caster: null, bytes: 0, used: this.frame, retryAt: 0, abort: null });
    if (entry.retryAt && performance.now() > entry.retryAt) { entry.retryAt = 0; if (entry.shape === 'failed') entry.shape = 'none'; if (entry.photo === 'failed') entry.photo = 'none'; }
    return entry;
  }

  private request() {
    this.stats.waiting = this.wishes.length + this.starved; this.stats.loading = this.active;
    if (this.active >= PARALLEL) return;
    this.wishes.sort((a, b) => b.weight - a.weight);
    this.wishes = this.wishes.filter(({ entry, photo }) => entry.shape === 'none' || (photo && entry.photo === 'none'));
    for (const { entry, photo } of this.wishes) {
      if (this.active >= PARALLEL) break;
      const signal = (entry.abort ??= new AbortController()).signal;
      if (entry.shape === 'none') { entry.shape = 'loading'; void this.fetch(entry, 'shape', this.loader.geometry(entry.tile, signal).then((g) => { entry.geometry = g; entry.bytes += size(g); return size(g); })); }
      if (photo && entry.photo === 'none') {
        entry.photo = 'loading';
        void this.fetch(entry, 'photo', this.loader.texture(entry.tile, signal).then((t) => { const image = t.image as ImageBitmap; entry.texture = t; entry.bytes += image.width * image.height * 4; return image.width * image.height * 4; }));
      }
    }
  }

  private async fetch(entry: Entry, part: 'shape' | 'photo', work: Promise<number>) {
    this.active++;
    try { const added = await work; this.stats.memory += added; entry[part] = 'ready'; if (this.entries.get(entry.tile.index) !== entry) this.release(entry); }
    catch { entry[part] = 'failed'; entry.retryAt = performance.now() + 4000; }
    finally { this.active--; this.request(); }
  }

  /** Drops the tiles not used for longest once memory is full. */
  private forget() {
    if (this.stats.memory < this.memoryLimit) return;
    const old = [...this.entries.values()].filter((e) => e.used < this.frame - 30 && e.shape !== 'loading' && e.photo !== 'loading').sort((a, b) => a.used - b.used);
    for (const entry of old) {
      if (this.stats.memory < this.memoryLimit * 0.85) break;
      this.entries.delete(entry.tile.index); this.release(entry);
    }
  }

  private release(entry: Entry) {
    for (const mesh of [entry.mesh, entry.caster]) if (mesh) this.remove(mesh);
    if (entry.mesh) (entry.mesh.material as THREE.Material).dispose();
    entry.geometry?.dispose(); entry.texture?.dispose(); (entry.texture?.image as ImageBitmap | undefined)?.close();
    this.stats.memory -= entry.bytes; entry.bytes = 0; entry.geometry = entry.texture = entry.mesh = entry.caster = null;
  }
}

function size(g: THREE.BufferGeometry) {
  let bytes = g.index?.array.byteLength ?? 0;
  for (const a of Object.values(g.attributes)) bytes += a.array.byteLength;
  return bytes;
}
