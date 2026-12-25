import * as THREE from 'three';
import { TileLoader } from './loader.ts';
import { streaming } from './options.ts';
import { TileTree, type MeshSource, type Tile } from './tree.ts';

/** Seen only by the sun: rough shapes that throw shadows even when they are out of view. */
export const SHADOW_LAYER = 1;

const PARALLEL = 64, SHADOW_REACH = 300, SHADOW_NEAR = 110;
/** Bytes sent to the graphics card per second, and at most in one frame. */
const UPLOAD_RATE = 230e6, UPLOAD_MOST = 6e6;
/** Metres after which the haze in world/atmosphere.ts hides everything. */
const HAZE_END = 2950;
/** Levels above this one squeeze whole districts into a few triangles and are never shown. */
const COARSEST = 10;
/** A coarse tile can stand in for pieces this many levels finer: its ground is masked in 16 x 16 squares. */
const DEEPEST_GAP = 4, CELLS = 2 ** DEEPEST_GAP;
/** Levels of the rough town that is always in memory, inside the playable area and around it. */
const BASE = { inside: 12, around: 10 };

type Part = 'none' | 'loading' | 'ready' | 'failed';
interface Entry {
  tile: Tile; shape: Part; photo: Part;
  geometry: THREE.BufferGeometry | null; texture: THREE.Texture | null; mesh: THREE.Mesh | null; caster: THREE.Mesh | null;
  bytes: number; used: number; wished: number; retryAt: number; abort: AbortController | null; base: boolean;
  /** Sent, but not shown before the next frame. */
  fresh: THREE.Mesh | null; expanded: number;
}
interface Wish { entry: Entry; photo: boolean; weight: number }
/** What a photo material offers to its tile: which of the 16 x 16 squares of ground to draw. */
export interface TileMaterial { material: THREE.Material; mask: Uint32Array; /** The same squares while tiles fade, one byte each: 0 hidden, 255 shown, between on the way. */ cells: Uint32Array }
/** One spot changing hands. */
interface Fade { spot: Tile; from: Entry | null; to: Entry | null; since: number }

/**
 * The photographed city. For every spot it finds the piece that would look sharp from here and asks for exactly that one.
 * Until it comes, the finest piece already here stands in for that spot only, so each spot sharpens on its own.
 */
export class PhotoMesh extends THREE.Object3D {
  // The renderer calls update(camera) by itself on objects that say they are a level-of-detail switch.
  readonly isLOD = true; autoUpdate = true;
  /** Below 1 asks for sharper tiles, above 1 for coarser ones. Rises far away when the machine cannot keep up. */
  coarseness = 1.4; finest = 1.4; adapt = true; memoryLimit = streaming.memory * 1e6;
  readonly stats = { shown: 0, triangles: 0, memory: 0, waiting: 0, loading: 0, missing: 0, blur: 0, nearBlur: 0 };
  readonly tree: TileTree; readonly loader: TileLoader;
  private readonly entries = new Map<number, Entry>();
  private readonly frustum = new THREE.Frustum(); private readonly sphere = new THREE.Sphere();
  private readonly eye = new THREE.Vector3(); private readonly next = new THREE.Vector3(); private readonly velocity = new THREE.Vector3(); private readonly look = new THREE.Vector3();
  private readonly createMaterial: (tile: Tile, texture: THREE.Texture) => TileMaterial;
  private readonly masks = new Map<Entry, Uint32Array>();
  private readonly casterMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  private renderer: THREE.WebGLRenderer | null = null;
  private wishes = new Map<Entry, Wish>(); private queue: Entry[] = []; private frame = 0; private active = 0; private pixels = 1000;
  private opening = false; private fresh: Entry[] = []; private casters = 0;
  /** Who drew each spot last, for finding swaps. */
  private owners = new Map<Tile, Entry>(); private before = new Map<Tile, Entry>(); private fades: Fade[] = [];
  /** Tiles taking part in a fade that began in this frame or is still going. */
  readonly fading = new Set<number>();
  private last = 0; private pace = 16; private allowance = 0;

  constructor(source: MeshSource, material: (tile: Tile, texture: THREE.Texture) => TileMaterial) {
    super();
    this.tree = new TileTree(source); this.loader = new TileLoader(source); this.createMaterial = material;
    this.matrixAutoUpdate = false;
    // Respect visitors who ask their browser to save data.
    if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) this.coarseness = this.finest = 3;
  }

  update(camera: THREE.PerspectiveCamera) {
    this.keepTime(camera);
    this.frame++;
    this.frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.pixels = innerHeight * Math.min(devicePixelRatio, 1.5) * camera.projectionMatrix.elements[5];
    for (const child of this.children) child.visible = false;
    this.wishes.clear(); this.masks.clear();
    Object.assign(this.stats, { shown: 0, triangles: 0, missing: 0, blur: 0, nearBlur: 0 });
    const root = this.tree.start();
    if (!root) return;
    for (const entry of this.fresh.splice(0)) if (entry.fresh) { entry.mesh = entry.fresh; entry.mesh.frustumCulled = true; entry.fresh = null; }
    this.casters = 0;
    this.finish();
    [this.before, this.owners] = [this.owners, this.before]; this.owners.clear();
    this.pick(root, null);
    if (streaming.fade > 0) this.fade();
    for (const [entry, mask] of this.masks) this.show(entry, mask);
    this.pickCasters(root);
    if (streaming.around > 0) this.loadAround(root);
    this.request();
    this.forget();
  }

  /** Follows the camera's speed, the frame rate and how much may be sent to the graphics card now. */
  private keepTime(camera: THREE.PerspectiveCamera) {
    const now = performance.now(), took = now - this.last, at = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    this.last = now;
    if (took > 1 && took < 400 && at.distanceTo(this.eye) < 40) this.velocity.lerp(at.clone().sub(this.eye).multiplyScalar(1000 / took), Math.min(1, took / 300));
    else if (at.distanceTo(this.eye) >= 40) this.velocity.set(0, 0, 0); // a jump, not a flight
    this.eye.copy(at); this.next.copy(at).addScaledVector(this.velocity.clampLength(0, 45), streaming.ahead);
    camera.getWorldDirection(this.look);
    // Hurry only while something is blurred; otherwise smooth frames matter more.
    const haste = this.stats.blur > 0 ? 1 : 0.4;
    this.allowance = Math.min(UPLOAD_MOST * haste, this.allowance + (UPLOAD_RATE * haste * Math.min(took, 200)) / 1000);
    if (!this.adapt || took > 250) return; // a hidden page or a single hiccup says nothing
    this.pace += (took - this.pace) * 0.02;
    if (this.pace > 30) this.coarseness = Math.min(2.4, this.coarseness * 1.003);
    else if (this.pace < 22) this.coarseness = Math.max(this.finest, this.coarseness * 0.997);
  }

  /** Walks down to the piece that is sharp enough. `stand` is the finest piece on the way that can already be drawn. */
  private pick(tile: Tile, stand: Entry | null): void {
    const entry = tile.depth >= COARSEST && tile.geometry !== null ? this.entries.get(tile.index) ?? null : null;
    if (entry) { entry.used = this.frame; if (entry.mesh) stand = entry; }
    if (tile.childIndices.length && (tile.depth < COARSEST || tile.geometry === null || this.tooCoarse(tile))) {
      const children = this.tree.expand(tile);
      if (children) {
        for (const child of children) if (this.inSight(child)) this.pick(child, stand);
        return;
      }
    }
    if (tile.geometry === null) return;
    if (stand && stand.tile === tile) { this.cover(stand, tile); return; }
    const weight = this.weight(tile);
    this.wish(tile, true, weight);
    this.stats.missing++;
    const gap = stand ? tile.depth - stand.tile.depth : 9;
    if (gap >= 2) { this.stats.blur++; if (tile.center.distanceTo(this.eye) - tile.radius < 120) this.stats.nearBlur++; }
    // A big step: fetch something in between first. It covers more ground and often comes with the game.
    if (gap >= 3) { let step = tile; while (step.parent && tile.depth - step.depth < 2) step = step.parent; if (step.geometry !== null && step.depth > (stand?.tile.depth ?? 0)) this.wish(step, true, weight * 1.6); }
    // Flying away from something: its finer pieces may still be here.
    if (tile.children?.length && tile.children.every((c) => this.entries.get(c.index)?.mesh || c.geometry === null)) { for (const child of tile.children) { const e = this.entries.get(child.index); if (e?.mesh) { e.used = this.frame; this.cover(e, child); } } return; }
    if (stand) this.cover(stand, tile);
  }

  private away(to: THREE.Vector3) {
    if (!streaming.steady) return Math.min(to.distanceTo(this.eye), to.distanceTo(this.next));
    const way = this.way.copy(this.next).sub(this.eye), length = way.lengthSq(), t = length ? Math.min(1, Math.max(0, this.spot.copy(to).sub(this.eye).dot(way) / length)) : 0;
    return this.spot.copy(this.eye).addScaledVector(way, t).distanceTo(to);
  }
  private readonly way = new THREE.Vector3(); private readonly spot = new THREE.Vector3();

  /** Asks for what will be needed when the pigeon turns. Comes after everything in view. */
  private loadAround(tile: Tile): void {
    if (this.away(tile.center) - tile.radius > streaming.around) return;
    if (tile.childIndices.length && (tile.depth < COARSEST || tile.geometry === null || this.tooCoarse(tile))) { for (const child of this.tree.expand(tile) ?? []) this.loadAround(child); return; }
    if (tile.geometry === null) return;
    const entry = this.entries.get(tile.index);
    if (entry?.mesh || entry?.fresh) entry.used = entry.wished = this.frame; else this.wish(tile, true, 0.05 / (1 + this.away(tile.center) / 60));
  }

  /** Finds the spots that changed hands since the last frame and fills in how far each of their squares has got. */
  private fade() {
    const now = performance.now(), start = (spot: Tile, from: Entry, to: Entry) => {
      if (from === to || !from.mesh || !to.mesh || this.fades.length > 160) return;
      const back = this.fades.find((f) => f.spot === spot && f.from === to && f.to === from);
      if (back) { [back.from, back.to] = [from, to]; back.since = now - Math.max(0, streaming.fade * 1000 - (now - back.since)); } else this.fades.push({ spot, from, to, since: now });
    };
    for (const [spot, to] of this.owners) {
      let old = this.before.get(spot);
      for (let up = spot.parent, n = 0; !old && up && n < 5; up = up.parent, n++) old = this.before.get(up);
      if (old) { start(spot, old, to); continue; }
      const below = (tile: Tile, n: number) => { for (const c of tile.children ?? []) { const was = this.before.get(c); if (was) start(c, was, to); else if (n < 3) below(c, n + 1); } };
      below(spot, 0);
    }
    this.fades = this.fades.filter((f) => now - f.since < streaming.fade * 1000 && f.from?.mesh && f.to?.mesh);
    this.fading.clear();
    for (const [entry, mask] of this.masks) { const cells = entry.mesh!.userData.cells as Uint32Array; for (let i = 0; i < 64; i++) { const four = (mask[i >> 3] >>> ((i & 7) * 4)) & 15; cells[i] = ((four & 1) * 255) | (((four >> 1) & 1) * 0xff00) | (((four >> 2) & 1) * 0xff0000) | (((four >> 3) & 1) * 0xff000000); } }
    for (const f of this.fades) {
      const part = Math.min(100, Math.max(1, Math.round(((now - f.since) / (streaming.fade * 1000)) * 100)));
      f.from!.used = this.frame; this.fading.add(f.from!.tile.index).add(f.to!.tile.index);
      if (!this.masks.has(f.from!)) { this.masks.set(f.from!, new Uint32Array(8)); (f.from!.mesh!.userData.cells as Uint32Array).fill(0); }
      this.each(f.to!, f.spot, (at) => { const bytes = this.bytes(f.to!); if (bytes[at] === 255) bytes[at] = part; });
      this.each(f.from!, f.spot, (at) => { const bytes = this.bytes(f.from!); if (bytes[at] === 0) bytes[at] = Math.min(200, 100 + part); });
    }
  }
  private bytes(entry: Entry) { const cells = entry.mesh!.userData.cells as Uint32Array; return new Uint8Array(cells.buffer, cells.byteOffset, 256); }
  /** The squares of a tile that lie on a spot, which may be finer or coarser than the tile. */
  private each(entry: Entry, spot: Tile, visit: (at: number) => void) {
    const steps = Math.min(DEEPEST_GAP, Math.max(0, spot.depth - entry.tile.depth)), side = CELLS >> steps;
    let at = spot;
    while (at.depth > entry.tile.depth + steps) at = at.parent!;
    const c = steps ? (at.column - entry.tile.column * 2 ** steps) * side : 0, r = steps ? (at.row - entry.tile.row * 2 ** steps) * side : 0;
    for (let y = r; y < r + side; y++) for (let x = c; x < c + side; x++) if (x >= 0 && y >= 0 && x < CELLS && y < CELLS) visit(y * CELLS + x);
  }

  private tooCoarse(tile: Tile) {
    const away = this.away(tile.center), near = Math.max(0, away - tile.radius);
    // Close to the pigeon always sharp; further off haze softens the picture and slow machines may save.
    const far = Math.min(1, Math.max(0, (away - 250) / 900)), sharp = Math.min(this.coarseness, 1.25);
    const save = streaming.steady ? sharp + (this.coarseness - sharp) * Math.min(1, Math.max(0, (near - 150) / 150)) : near < 90 ? sharp : this.coarseness;
    const entry = streaming.steady ? this.entries.get(tile.index) : undefined, late = entry && entry.expanded >= this.frame - 1 ? 0.85 : 1;
    const yes = this.size(tile, away) > tile.limit * save * (1 + 0.35 * far) * late;
    if (yes && entry) entry.expanded = this.frame;
    return yes;
  }

  /** Marks the ground of `spot` to be drawn from a tile that is here. */
  private cover(entry: Entry, spot: Tile) {
    if (streaming.fade > 0) this.owners.set(spot, entry);
    let mask = this.masks.get(entry);
    if (!mask) this.masks.set(entry, mask = new Uint32Array(8));
    const steps = Math.min(DEEPEST_GAP, spot.depth - entry.tile.depth), side = CELLS >> steps;
    if (steps === 0) { mask.fill(0xffffffff); return; }
    let at = spot;
    while (at.depth > entry.tile.depth + steps) at = at.parent!;
    const c = (at.column - entry.tile.column * 2 ** steps) * side, r = (at.row - entry.tile.row * 2 ** steps) * side;
    for (let y = r; y < r + side; y++) for (let x = c; x < c + side; x++) if (x >= 0 && y >= 0 && x < CELLS && y < CELLS) { const bit = y * CELLS + x; mask[bit >> 5] |= 1 << (bit & 31); }
  }

  private show(entry: Entry, mask: Uint32Array) {
    const mesh = entry.mesh!;
    (mesh.userData.mask as Uint32Array).set(mask);
    mesh.visible = true;
    this.stats.shown++; this.stats.triangles += entry.geometry!.index!.count / 3;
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
    if (entry.shape !== 'ready') { this.wish(tile, false, 0.4); return; }
    if (!entry.caster) {
      if (streaming.perFrame && !entry.base && this.casters++ >= streaming.perFrame) return;
      entry.caster = this.place(new THREE.Mesh(entry.geometry!, this.casterMaterial), tile);
      entry.caster.castShadow = true; entry.caster.layers.set(SHADOW_LAYER);
    }
    entry.caster.visible = true;
  }

  /** What fills the view close by and ahead of the flight comes first. */
  private weight(tile: Tile) {
    const to = tile.center.clone().sub(this.eye), away = Math.max(1, to.length()), centred = Math.max(0, to.dot(this.look) / away);
    const soon = Math.min(away, tile.center.distanceTo(this.next));
    return (0.35 + 0.65 * centred ** 3) * (this.size(tile, soon) / Math.max(1, tile.limit)) * (60 / (60 + Math.max(0, soon - tile.radius)) + 0.15);
  }

  private wish(tile: Tile, photo: boolean, weight: number) {
    const entry = this.entry(tile), before = this.wishes.get(entry);
    entry.used = entry.wished = this.frame;
    if (before) { before.photo ||= photo; before.weight = Math.max(before.weight, weight); } else this.wishes.set(entry, { entry, photo, weight });
  }

  private place(mesh: THREE.Mesh, tile: Tile) {
    mesh.position.copy(tile.center); mesh.updateMatrix(); mesh.updateMatrixWorld(true); mesh.matrixAutoUpdate = false;
    this.add(mesh);
    return mesh;
  }

  /** Turns downloaded tiles into meshes, the most wanted first, within what the graphics card can swallow. */
  private finish() {
    if (!this.queue.length) return;
    this.queue = this.queue.filter((e) => e.photo === 'ready' && e.shape === 'ready' && !e.mesh && !e.fresh);
    const near = (e: Entry) => (e.base ? 100 : 0) + this.weight(e.tile) + (e.wished >= this.frame - 2 ? 10 : 0);
    const order = this.queue.map((entry) => ({ entry, weight: near(entry) })).sort((a, b) => b.weight - a.weight);
    let sent = 0;
    this.renderer ??= streaming.renderer;
    for (const { entry } of order) {
      if (this.allowance <= 0) break;
      if (streaming.perFrame && !this.opening && sent++ >= streaming.perFrame) break;
      this.allowance -= entry.bytes;
      this.renderer?.initTexture(entry.texture!);
      const { material, mask, cells } = this.createMaterial(entry.tile, entry.texture!), mesh = this.place(new THREE.Mesh(entry.geometry!, material), entry.tile);
      mesh.userData.mask = mask; mesh.userData.cells = cells; mesh.receiveShadow = true; mesh.visible = false;
      mesh.onBeforeRender = (renderer) => { this.renderer = renderer; };
      if (!streaming.perFrame) { entry.mesh = mesh; continue; }
      // Drawn once with no squares: shape, material and photo are all on the card before anybody sees them.
      mask.fill(0); cells.fill(0); mesh.visible = true; mesh.frustumCulled = false; entry.fresh = mesh; this.fresh.push(entry);
    }
  }

  private inSight(tile: Tile) {
    if (tile.center.distanceTo(this.eye) - tile.radius > HAZE_END) return false;
    this.sphere.set(tile.center, tile.radius);
    return this.frustum.intersectsSphere(this.sphere);
  }
  /** Side in pixels the tile takes on screen from a distance. */
  private size(tile: Tile, away: number) { return (tile.radius / Math.max(away, tile.radius * 0.6)) * this.pixels; }

  private entry(tile: Tile): Entry {
    let entry = this.entries.get(tile.index);
    if (!entry) this.entries.set(tile.index, entry = { tile, shape: 'none', photo: 'none', geometry: null, texture: null, mesh: null, caster: null, bytes: 0, used: this.frame, wished: this.frame, retryAt: 0, abort: null, base: false, fresh: null, expanded: 0 });
    if (entry.retryAt && performance.now() > entry.retryAt) { entry.retryAt = 0; if (entry.shape === 'failed') entry.shape = 'none'; if (entry.photo === 'failed') entry.photo = 'none'; }
    return entry;
  }

  private request() {
    // Give up on what the pigeon has flown past, so it does not block what is ahead.
    for (const entry of this.entries.values()) if (entry.abort && !entry.base && entry.wished < this.frame - 40) entry.abort.abort();
    this.launch();
    this.stats.waiting = this.wishes.size; this.stats.loading = this.active;
  }

  private launch() {
    if (this.active >= PARALLEL) return;
    const open = [...this.wishes.values()].filter(({ entry, photo }) => entry.shape === 'none' || (photo && entry.photo === 'none')).sort((a, b) => b.weight - a.weight);
    for (const { entry, photo } of open) {
      if (this.active >= PARALLEL) break;
      const signal = (entry.abort ??= new AbortController()).signal, parts: ('shape' | 'photo')[] = [];
      if (entry.shape === 'none') { entry.shape = 'loading'; parts.push('shape'); }
      if (photo && entry.photo === 'none') { entry.photo = 'loading'; parts.push('photo'); }
      void this.fetch(entry, parts, signal);
    }
  }

  private async fetch(entry: Entry, parts: ('shape' | 'photo')[], signal: AbortSignal) {
    this.active++;
    await Promise.all(parts.map(async (part) => {
      try {
        if (part === 'shape') { const g = await this.loader.geometry(entry.tile, signal); entry.geometry = g; this.charge(entry, size(g)); }
        else { const t = await this.loader.texture(entry.tile, signal), image = t.image as ImageBitmap; entry.texture = t; this.charge(entry, image.width * image.height * (streaming.photos === 'bc1' ? 0.5 : 4)); }
        entry[part] = 'ready';
      } catch {
        if (signal.aborted) entry[part] = 'none';
        else { entry[part] = 'failed'; entry.retryAt = performance.now() + 4000; }
      }
    }));
    entry.abort = null; this.active--;
    if (this.entries.get(entry.tile.index) !== entry) this.release(entry);
    else if (entry.shape === 'ready' && entry.photo === 'ready' && !entry.mesh && !entry.fresh) this.queue.push(entry);
    this.launch();
  }

  private charge(entry: Entry, bytes: number) { entry.bytes += bytes; this.stats.memory += bytes; }

  /** Loads the rough town that always stays, so nothing is ever empty. Resolves even when some of it fails. */
  async warmUp(width: number, depth: number, start: THREE.Vector3, progress: (share: number) => void) {
    const list: { entry: Entry; away: number }[] = [], visit = (tile: Tile) => {
      const outside = Math.max(Math.abs(tile.center.x) - width / 2, Math.abs(tile.center.z) - depth / 2) - tile.radius * 0.7;
      if (outside > 1800) return;
      if (tile.depth === (outside > 0 ? BASE.around : BASE.inside) || !tile.childIndices.length) {
        if (tile.geometry !== null && tile.local) { const entry = this.entry(tile); entry.base = true; list.push({ entry, away: tile.center.distanceTo(start) }); }
        return;
      }
      for (const child of this.tree.expand(tile) ?? []) visit(child);
    };
    const root = this.tree.start();
    if (root) visit(root);
    // Then the sharper pieces around the starting point.
    const detail = (tile: Tile) => {
      const near = tile.center.distanceTo(start) - tile.radius;
      if (near > 220) return;
      if (tile.depth === (near < 70 ? 16 : near < 130 ? 15 : 14) || (tile.depth >= 14 && !tile.children?.some((c) => c.local) && !this.tree.expand(tile)?.some((c) => c.local))) { if (tile.geometry !== null && tile.local) list.push({ entry: this.entry(tile), away: 5000 + tile.center.distanceTo(start) }); return; }
      for (const child of this.tree.expand(tile) ?? []) detail(child);
    };
    if (root) detail(root);
    for (const { entry, away } of list) this.wishes.set(entry, { entry, photo: true, weight: 1e6 - away });
    this.launch();
    const waiting = () => list.filter(({ entry: e }) => e.shape === 'none' || e.shape === 'loading' || e.photo === 'none' || e.photo === 'loading').length;
    for (let left = waiting(); left; left = waiting()) { progress(1 - left / list.length); await new Promise((r) => setTimeout(r, 30)); }
    progress(1);
    this.wishes.clear();
    this.allowance = 400e6; // behind the loading screen a long first frame does not hurt
    this.eye.copy(start);
    this.opening = true; this.finish(); this.opening = false;
  }

  /** Tiles never move; checking hundreds of them every frame would be wasted. */
  updateMatrixWorld() {}

  /** Drops the tiles not used for longest once memory is full. */
  private forget() {
    if (this.stats.memory < this.memoryLimit) return;
    const old = [...this.entries.values()].filter((e) => !e.base && e.used < this.frame - 30 && !e.abort).sort((a, b) => a.used - b.used);
    let gone = 0;
    for (const entry of old) {
      if (streaming.perFrame && gone++ >= 4) break;
      if (this.stats.memory < this.memoryLimit * 0.9) break;
      this.entries.delete(entry.tile.index); this.release(entry);
    }
  }

  private release(entry: Entry) {
    for (const mesh of [entry.mesh, entry.fresh, entry.caster]) if (mesh) this.remove(mesh);
    for (const mesh of [entry.mesh, entry.fresh]) if (mesh) (mesh.material as THREE.Material).dispose();
    entry.geometry?.dispose(); entry.texture?.dispose(); (entry.texture?.image as ImageBitmap | undefined)?.close?.();
    this.stats.memory -= entry.bytes; entry.bytes = 0; entry.geometry = entry.texture = entry.mesh = entry.fresh = entry.caster = null;
    entry.shape = entry.photo = 'none'; // it may still wait in the queue
  }
}

function size(g: THREE.BufferGeometry) {
  let bytes = g.index?.array.byteLength ?? 0;
  for (const a of Object.values(g.attributes)) bytes += a.array.byteLength;
  return bytes;
}
