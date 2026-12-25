import * as THREE from 'three';
import type { TileLoader } from './loader.ts';
import { shadowMaterial, type CutMap, type Kind, type TileLook, type TilePaint } from './photo-material.ts';
import { TileTree, type MeshSource, type Tile } from './tree.ts';

/** Seen only by the sun: rough shapes that throw shadows even when they are out of view. */
export const SHADOW_LAYER = 1;

/** Tiles on their way at once: from the city's service, and from our own address, which the near city needs as well. */
const PARALLEL = 64, OWN = { loading: 48, flying: 12 }, SHADOW_REACH = 300, SHADOW_NEAR = 110;
/** New tiles and new shadow shapes sent to the graphics card in one frame, and the milliseconds after which the next one waits. */
const PER_FRAME = 3, SEND_TIME = 2.5;
/** Tiles dropped in one frame once memory is full. */
const DROP = 4;
/** Milliseconds without any answer after which everything on its way is asked for again. A slow line still answers now and then. */
const SILENCE = 12000;
/** Metres after which the haze in world/atmosphere.ts hides everything. */
const HAZE_END = 2950;
/** Levels above this one squeeze whole districts into a few triangles and are never shown. */
const COARSEST = 10;
/** A coarse tile can stand in for pieces this many levels finer: its ground is masked in 16 x 16 squares. */
const DEEPEST_GAP = 4, CELLS = 2 ** DEEPEST_GAP;
/** Levels of the rough town that is always in memory, inside the playable area and around it. */
const BASE = { inside: 12, around: 10 };
/** Coarser tiles than the rough town has lost towers and spires, so inside this many metres they are never shown. */
const KEEP_SHAPE = 2200;
/** Milliseconds a finer or coarser tile takes to replace another, dot by dot, and how many may do so at once. */
const FADE = 250, MOST_FADES = 160;

/** `coarseness`: above 1 asks for coarser tiles. `near`: the same close to the pigeon. `ahead`: seconds the view is planned ahead. */
export interface Detail { coarseness: number; near: number; ahead: number; around: number; memory: number }
/** How much of the city to download. `around`: metres that are loaded in every direction, so turning shows nothing blurred. */
export const DOWNLOAD: Record<'saver' | 'normal' | 'full', Detail> = {
  saver: { coarseness: 2.6, near: 1.9, ahead: 2.5, around: 0, memory: 300e6 },
  normal: { coarseness: 1.4, near: 1.25, ahead: 3.5, around: 140, memory: 450e6 },
  full: { coarseness: 1.1, near: 1, ahead: 4, around: 220, memory: 700e6 },
};
const QUALITY = { high: 1, medium: 1.35, low: 1.8 };

const ORDER: Record<Kind, number> = { whole: -3, cut: -2, carved: -1 };

type Part = 'none' | 'loading' | 'ready' | 'failed';
interface Entry {
  tile: Tile; shape: Part; photo: Part;
  geometry: THREE.BufferGeometry | null; texture: THREE.Texture | null; mesh: THREE.Mesh | null; caster: THREE.Mesh | null; look: TileLook | null; kind: Kind;
  /** Sent to the graphics card in this frame, to be shown from the next one on. */
  fresh: THREE.Mesh | null; sent: boolean;
  bytes: number; used: number; wished: number; retryAt: number; base: boolean;
  /** Stops what is on its way, and how many parts that is. */
  abort: AbortController | null; jobs: number;
  /** Last frame in which finer tiles were used instead. */
  opened: number;
  /** Squares of ground this tile draws, valid when `masked` is the current frame. */
  mask: Uint32Array; masked: number;
  /** What is wanted of it and how much, valid when `wished` is the current frame. */
  wantsPhoto: boolean; weight: number;
}
/** One spot changing hands. */
interface Fade { spot: Tile; from: Entry; to: Entry; since: number }
/** What is remembered for each camera; the close-up in the corner is a second one. */
interface View {
  eye: THREE.Vector3; next: THREE.Vector3; velocity: THREE.Vector3; look: THREE.Vector3; last: number;
  /** Who draws each spot, now and in the frame before. */
  owners: Map<Tile, Entry>; before: Map<Tile, Entry>; fades: Fade[];
}

/**
 * The photographed city. For every spot it finds the piece that would look sharp from here and asks for exactly that one.
 * Until it comes, the finest piece already here stands in for that spot only, so each spot sharpens on its own.
 */
export class PhotoMesh extends THREE.Object3D {
  // The renderer calls update(camera) by itself on objects that say they are a level-of-detail switch.
  readonly isLOD = true; autoUpdate = true;
  readonly stats = { shown: 0, triangles: 0, memory: 0, waiting: 0, loading: 0, missing: 0, blur: 0, nearBlur: 0, /** Spots with nothing to show at all. */ bare: 0 };
  readonly tree: TileTree; readonly loader: Pick<TileLoader, 'geometry' | 'texture' | 'bytes' | 'requests' | 'heard' | 'calm' | 'packed'>;
  /** Tiles that change places in this frame. */
  readonly fading = new Set<number>();
  private readonly entries = new Map<number, Entry>(); private readonly masks = new Map<Entry, Uint32Array>();
  private readonly frustum = new THREE.Frustum(); private readonly sphere = new THREE.Sphere(); private readonly lens = new THREE.Matrix4(); private readonly spot = new THREE.Vector3(); private readonly way = new THREE.Vector3();
  private readonly paint: TilePaint;
  private readonly casterMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  private readonly views = new WeakMap<THREE.Camera, View>(); private view: View = newView();
  private wishes: Entry[] = []; private queue: Entry[] = []; private fresh: Entry[] = []; private cuts: CutMap | null = null; private rough: Entry[] = []; private quietSince = 0; private pump: ReturnType<typeof setInterval> | undefined;
  private frame = 0; private active = 0; private ownActive = 0; private pixels = 1000; private casters = 0; private opening = true;
  private area = { width: 0, depth: 0 }; private detail: Detail = { ...DOWNLOAD.normal }; private wanted: Detail = DOWNLOAD.normal;

  constructor(source: MeshSource, paint: TilePaint, loader: PhotoMesh['loader']) {
    super();
    this.tree = new TileTree(source); this.loader = loader; this.paint = paint;
    this.matrixAutoUpdate = false;
  }

  /** Follows the settings. Detail changes slowly in flight, so no wave of new tiles runs over the city. */
  tune(download: keyof typeof DOWNLOAD, quality: keyof typeof QUALITY) {
    const detail = DOWNLOAD[download], small = ((globalThis.navigator as { deviceMemory?: number } | undefined)?.deviceMemory ?? 8) <= 4 || !this.loader.packed; // iPhones do not say how much they have
    this.wanted = { ...detail, coarseness: detail.coarseness * QUALITY[quality], memory: small ? Math.min(detail.memory, 250e6) : detail.memory };
    const { coarseness, near } = this.detail;
    this.detail = this.opening ? { ...this.wanted } : { ...this.wanted, coarseness, near };
  }

  /** Makes room for what is built anew. The map stays the same object; its `show` may change in flight. */
  cut(map: CutMap | null) {
    this.cuts = map; this.paint.carve(map);
    for (const entry of this.entries.values()) this.carve(entry);
  }

  update(camera: THREE.PerspectiveCamera) {
    this.frame++;
    this.paint.begin();
    this.follow(camera);
    this.frustum.setFromProjectionMatrix(this.lens.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.pixels = innerHeight * Math.min(devicePixelRatio, 1.5) * camera.projectionMatrix.elements[5];
    for (const child of this.children) child.visible = false;
    this.wishes.length = 0; this.masks.clear(); this.casters = 0;
    Object.assign(this.stats, { shown: 0, triangles: 0, missing: 0, blur: 0, nearBlur: 0, bare: 0 });
    const root = this.tree.start(), view = this.view;
    if (!root) return;
    this.fresh = this.fresh.filter((entry) => {
      if (!entry.fresh) return false;
      // Someone may have asked for an update without drawing.
      if (!entry.sent) return entry.fresh.visible = true;
      entry.mesh = entry.fresh; entry.mesh.frustumCulled = true; entry.fresh = null;
      return false;
    });
    this.finish();
    [view.before, view.owners] = [view.owners, view.before]; view.owners.clear();
    this.pick(root, null);
    this.fade();
    for (const [entry, mask] of this.masks) this.show(entry, mask);
    this.pickCasters(root);
    // Behind the loading screen everything goes into the first view.
    if (this.detail.around > 0 && (!this.opening || !this.stats.missing)) this.loadAround(root);
    if (this.rough.length) this.rough = this.rough.filter((e) => { if (e.mesh || e.fresh) return false; this.wish(e.tile, true, this.inSight(e.tile) ? 8 : 0.03); return true; });
    this.request();
    this.forget();
  }

  /** Follows the speed of the camera and moves the level of detail towards what the settings ask for. */
  private follow(camera: THREE.PerspectiveCamera) {
    let view = this.views.get(camera);
    if (!view) { this.views.set(camera, view = newView()); view.eye.setFromMatrixPosition(camera.matrixWorld); }
    this.view = view;
    const now = performance.now(), took = now - view.last, at = this.spot.setFromMatrixPosition(camera.matrixWorld), jump = at.distanceTo(view.eye) >= 40;
    if (jump) { view.velocity.set(0, 0, 0); view.owners.clear(); view.fades.length = 0; } // not a flight
    else if (took > 1 && took < 400) view.velocity.lerp(this.way.copy(at).sub(view.eye).multiplyScalar(1000 / took), Math.min(1, took / 300));
    view.last = now; view.eye.copy(at); view.velocity.clampLength(0, 45);
    view.next.copy(at).addScaledVector(view.velocity, this.detail.ahead);
    camera.getWorldDirection(view.look);
    const step = Math.min(1, took / 4000);
    this.detail.coarseness += (this.wanted.coarseness - this.detail.coarseness) * step; this.detail.near += (this.wanted.near - this.detail.near) * step;
  }

  /** Walks down to the piece that is sharp enough. `stand` is the finest piece on the way that can already be drawn. */
  private pick(tile: Tile, stand: Entry | null): void {
    const entry = tile.depth >= COARSEST && tile.geometry !== null ? this.entries.get(tile.index) ?? null : null;
    if (entry) { entry.used = this.frame; if (entry.mesh) stand = entry; }
    if (tile.childIndices.length && (tile.depth < COARSEST || tile.geometry === null || tile.depth < this.least(tile) || this.tooCoarse(tile, entry))) {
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
    if (gap >= 2) { this.stats.blur++; if (tile.center.distanceTo(this.view.eye) - tile.radius < 120) this.stats.nearBlur++; }
    // A big step: fetch something in between first. It covers more ground and often comes with the game.
    if (gap >= 3) { let step = tile; while (step.parent && tile.depth - step.depth < 2) step = step.parent; if (step.geometry !== null && step.depth > (stand?.tile.depth ?? 0)) this.wish(step, true, weight * 1.6); }
    // Flying away from something: its finer pieces may still be here.
    if (tile.children?.length && tile.children.every((c) => this.entries.get(c.index)?.mesh || c.geometry === null)) { for (const child of tile.children) { const e = this.entries.get(child.index); if (e?.mesh) { e.used = this.frame; this.cover(e, child); } } return; }
    if (stand) this.cover(stand, tile); else this.stats.bare++;
  }

  /** The coarsest level that still has the shape of what stands here. */
  private least(tile: Tile) {
    const { width, depth } = this.area, { x, z } = tile.center;
    return tile.landmark || (Math.abs(x) < width / 2 && Math.abs(z) < depth / 2) ? (tile.center.distanceTo(this.view.eye) < KEEP_SHAPE ? BASE.inside : 0) : 0;
  }

  private tooCoarse(tile: Tile, entry: Entry | null) {
    const away = this.away(tile.center), near = Math.max(0, away - tile.radius), { coarseness, near: close } = this.detail;
    // Close to the pigeon always sharp; further off haze softens the picture and slow machines may save.
    const save = close + (coarseness - close) * Math.min(1, Math.max(0, (near - 150) / 150)), far = Math.min(1, Math.max(0, (away - 250) / 900));
    // Going back to the coarser tile takes a clear reason, so nothing flickers between two.
    const yes = this.size(tile, away) > tile.limit * save * (1 + 0.35 * far) * (entry && entry.opened >= this.frame - 3 ? 0.85 : 1);
    if (yes && entry) entry.opened = this.frame;
    return yes;
  }

  /** Metres from a point to the nearest place on the way ahead. */
  private away(to: THREE.Vector3) {
    const { eye, next } = this.view, way = this.way.copy(next).sub(eye), length = way.lengthSq(), t = length ? Math.min(1, Math.max(0, this.spot.copy(to).sub(eye).dot(way) / length)) : 0;
    return this.spot.copy(eye).addScaledVector(way, t).distanceTo(to);
  }

  /** Marks the ground of `spot` to be drawn from a tile that is here. */
  private cover(entry: Entry, spot: Tile) {
    this.view.owners.set(spot, entry);
    const { mask } = entry;
    if (entry.masked !== this.frame) { entry.masked = this.frame; mask.fill(0); this.masks.set(entry, mask); }
    if (spot.depth === entry.tile.depth) mask.fill(0xffffffff); else eachSquare(entry.tile, spot, (at) => { mask[at >> 5] |= 1 << (at & 31); });
  }

  /** Finds the spots that changed hands since the last frame and fills in how far each square has got. */
  private fade() {
    const { view } = this, now = performance.now();
    const start = (spot: Tile, from: Entry, to: Entry) => {
      if (from === to || !from.mesh || view.fades.length >= MOST_FADES) return;
      const back = view.fades.find((f) => f.spot === spot && f.from === to && f.to === from);
      if (back) { back.from = from; back.to = to; back.since = now - Math.max(0, FADE - (now - back.since)); } else view.fades.push({ spot, from, to, since: now });
    };
    const below = (tile: Tile, to: Entry, deep: number) => { for (const c of tile.children ?? []) { const old = view.before.get(c); if (old) start(c, old, to); else if (deep < 3) below(c, to, deep + 1); } };
    if (view.before.size) for (const [spot, to] of view.owners) {
      let old = view.before.get(spot);
      if (old === to) continue;
      for (let up = spot.parent, n = 0; !old && up && n < 5; up = up.parent, n++) old = view.before.get(up);
      if (old) start(spot, old, to); else below(spot, to, 0);
    }
    this.fading.clear();
    if (view.fades.length) view.fades = view.fades.filter((f) => now - f.since < FADE && f.from.mesh && f.to.mesh);
    for (const [entry, mask] of this.masks) {
      const cells = entry.look!.cells;
      for (let i = 0; i < 64; i++) { const four = (mask[i >> 3] >>> ((i & 7) * 4)) & 15; cells[i] = (four & 1 ? 0xff : 0) | (four & 2 ? 0xff00 : 0) | (four & 4 ? 0xff0000 : 0) | (four & 8 ? 0xff000000 : 0); }
    }
    for (const { spot, from, to, since } of view.fades) {
      const part = Math.min(100, Math.max(1, Math.round(((now - since) / FADE) * 100)));
      from.used = this.frame; this.fading.add(from.tile.index).add(to.tile.index);
      if (from.masked !== this.frame) { from.masked = this.frame; from.mask.fill(0); this.masks.set(from, from.mask); from.look!.cells.fill(0); }
      const goes = new Uint8Array(from.look!.cells.buffer), comes = new Uint8Array(to.look!.cells.buffer);
      eachSquare(to.tile, spot, (at) => { if (comes[at] === 255) comes[at] = part; });
      eachSquare(from.tile, spot, (at) => { if (goes[at] === 0) goes[at] = 100 + part; });
    }
  }

  private show(entry: Entry, mask: Uint32Array) {
    const mesh = entry.mesh!, look = entry.look!;
    const open = look.open();
    let whole = !look.wet && !open && !this.fading.has(entry.tile.index);
    for (let i = 0; whole && i < 8; i++) whole = mask[i] === 0xffffffff;
    entry.kind = whole ? 'whole' : open ? 'carved' : 'cut';
    mesh.material = this.paint.materials[entry.kind];
    // Before everything else (0 and up), one shader after the other as dress() relies on, near ones first.
    mesh.renderOrder = ORDER[entry.kind] + Math.min(0.99, entry.tile.center.distanceTo(this.view.eye) / 5000);
    mesh.visible = true;
    this.stats.shown++; this.stats.triangles += entry.geometry!.index!.count / 3;
  }

  private pickCasters(tile: Tile): void {
    const near = tile.center.distanceTo(this.view.eye) - tile.radius;
    if (near > SHADOW_REACH) return;
    // Finer shapes near the player, about 50 m wide; rougher ones further off.
    if (tile.radius > (near < SHADOW_NEAR ? 50 : 95) && tile.childIndices.length) {
      const children = this.tree.expand(tile);
      if (children) for (const child of children) this.pickCasters(child);
      return;
    }
    if (tile.geometry === null) return;
    const entry = this.entry(tile);
    entry.used = this.frame;
    if (entry.shape !== 'ready') { this.wish(tile, false, 0.4); return; }
    if (!entry.caster) {
      if (!this.opening && this.casters++ >= PER_FRAME) return;
      entry.caster = this.place(new THREE.Mesh(entry.geometry!, this.casterMaterial), tile);
      entry.caster.castShadow = true; entry.caster.layers.set(SHADOW_LAYER);
      if (this.cuts) this.carve(entry);
    }
    entry.caster.visible = true;
  }

  /** What fills the view close by and ahead of the flight comes first. */
  private weight(tile: Tile) {
    const { eye, next, look } = this.view, x = tile.center.x - eye.x, y = tile.center.y - eye.y, z = tile.center.z - eye.z, away = Math.max(1, Math.hypot(x, y, z)), centred = Math.max(0, (x * look.x + y * look.y + z * look.z) / away);
    const soon = Math.min(away, tile.center.distanceTo(next));
    return (0.35 + 0.65 * centred ** 3) * (this.size(tile, soon) / Math.max(1, tile.limit)) * (60 / (60 + Math.max(0, soon - tile.radius)) + 0.15);
  }

  /** Asks for what will be needed when the pigeon turns. Comes after everything in view. */
  private loadAround(tile: Tile): void {
    const away = this.away(tile.center);
    if (away - tile.radius > this.detail.around) return;
    const entry = this.entries.get(tile.index);
    if (tile.childIndices.length && (tile.depth < COARSEST || tile.geometry === null || this.tooCoarse(tile, entry ?? null))) { for (const child of this.tree.expand(tile) ?? []) this.loadAround(child); return; }
    if (tile.geometry === null) return;
    if (entry?.mesh || entry?.fresh) entry.used = this.frame; else this.wish(tile, true, 0.05 / (1 + away / 60));
  }

  private wish(tile: Tile, photo: boolean, weight: number) {
    const entry = this.entry(tile);
    entry.used = this.frame;
    if (entry.wished === this.frame) { entry.wantsPhoto ||= photo; entry.weight = Math.max(entry.weight, weight); return; }
    entry.wished = this.frame; entry.wantsPhoto = photo; entry.weight = weight; this.wishes.push(entry);
  }

  private place(mesh: THREE.Mesh, tile: Tile) {
    mesh.position.copy(tile.center); mesh.updateMatrix(); mesh.updateMatrixWorld(true); mesh.matrixAutoUpdate = false;
    this.add(mesh);
    return mesh;
  }

  /**
   * Turns downloaded tiles into meshes, the most wanted first. Each is drawn once with nothing of it visible, so shape,
   * photo and material are all on the graphics card before anybody sees them.
   */
  private finish() {
    if (!this.queue.length) return;
    const from = performance.now();
    this.queue = this.queue.filter((e) => e.photo === 'ready' && e.shape === 'ready' && !e.mesh && !e.fresh);
    for (const e of this.queue) e.weight = (e.base ? 100 : 0) + this.weight(e.tile) + (e.wished >= this.frame - 2 ? 10 : 0);
    this.queue.sort((a, b) => b.weight - a.weight);
    let sent = 0;
    for (const entry of this.queue) {
      if (!this.opening && (sent >= PER_FRAME || performance.now() - from > SEND_TIME)) break;
      sent++;
      const look = entry.look = this.paint.look(entry.tile, entry.texture!); entry.kind = 'cut';
      const mesh = entry.fresh = this.place(new THREE.Mesh(entry.geometry!, this.paint.materials.cut), entry.tile);
      mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.renderOrder = ORDER.cut;
      mesh.onBeforeRender = () => { entry.sent = true; look.dress(entry.kind); };
      entry.sent = false;
      if (this.cuts) this.carve(entry); this.fresh.push(entry);
    }
    this.queue.splice(0, sent);
  }

  private carve({ tile: { center, radius }, look, caster }: Entry) {
    look?.carve();
    if (!caster) return;
    caster.customDepthMaterial?.dispose();
    const low = this.spot.copy(center).subScalar(radius), high = this.way.copy(center).addScalar(radius);
    caster.customDepthMaterial = this.cuts?.touches(low, high) ? shadowMaterial(this.cuts) : undefined;
  }

  private inSight(tile: Tile) {
    if (tile.center.distanceTo(this.view.eye) - tile.radius > HAZE_END) return false;
    this.sphere.set(tile.center, tile.radius);
    return this.frustum.intersectsSphere(this.sphere);
  }
  /** Side in pixels the tile takes on screen from a distance. */
  private size(tile: Tile, away: number) { return (tile.radius / Math.max(away, tile.radius * 0.6)) * this.pixels; }

  private entry(tile: Tile): Entry {
    let entry = this.entries.get(tile.index);
    if (!entry) this.entries.set(tile.index, entry = { tile, shape: 'none', photo: 'none', geometry: null, texture: null, mesh: null, caster: null, look: null, kind: 'cut', fresh: null, sent: false, bytes: 0, used: this.frame, wished: -1, retryAt: 0, abort: null, jobs: 0, base: false, opened: -9, mask: new Uint32Array(8), masked: -1, wantsPhoto: false, weight: 0 });
    if (entry.retryAt && performance.now() > entry.retryAt) { entry.retryAt = 0; if (entry.shape === 'failed') entry.shape = 'none'; if (entry.photo === 'failed') entry.photo = 'none'; }
    return entry;
  }

  private request() {
    // One stuck connection or worker must not block the city for good.
    const now = performance.now();
    if (!this.active) this.quietSince = now;
    if (now - Math.max(this.quietSince, this.loader.heard) > SILENCE) { this.quietSince = now; for (const entry of this.entries.values()) entry.abort?.abort(); }
    // Give up on what the pigeon has flown past, so it does not block what is ahead.
    for (const entry of this.entries.values()) if (entry.abort && !entry.base && entry.wished < this.frame - 40) entry.abort.abort();
    this.launch();
    this.stats.waiting = this.wishes.length; this.stats.loading = this.active;
  }

  private launch() {
    if (this.active >= PARALLEL || !this.wishes.length) return;
    const open = this.wishes.filter((e) => e.shape === 'none' || (e.wantsPhoto && e.photo === 'none')).sort((a, b) => b.weight - a.weight);
    const own = this.opening ? OWN.loading : OWN.flying;
    for (const entry of open) {
      if (this.active >= PARALLEL) break;
      if (entry.tile.local && this.ownActive >= own) continue;
      // A stopped one is never used again: whoever starts with it would wait for ever.
      if (!entry.abort || entry.abort.signal.aborted) entry.abort = new AbortController();
      const { signal } = entry.abort, parts: ('shape' | 'photo')[] = [];
      if (entry.shape === 'none') { entry.shape = 'loading'; parts.push('shape'); }
      if (entry.wantsPhoto && entry.photo === 'none') { entry.photo = 'loading'; parts.push('photo'); }
      void this.fetch(entry, parts, signal);
    }
  }

  private async fetch(entry: Entry, parts: ('shape' | 'photo')[], signal: AbortSignal) {
    this.active++; entry.jobs++; if (entry.tile.local) this.ownActive++;
    // Workers cannot be interrupted, so whoever waits for one stops waiting instead.
    const stopped = new Promise<never>((_, reject) => { signal.addEventListener('abort', () => reject(new Error('Not needed any more')), { once: true }); });
    stopped.catch(() => {});
    await Promise.all(parts.map(async (part) => {
      try {
        if (part === 'shape') { entry.geometry = await Promise.race([this.loader.geometry(entry.tile, signal), stopped]); this.charge(entry, size(entry.geometry)); }
        else { const { texture, bytes } = await Promise.race([this.loader.texture(entry.tile, signal), stopped]); entry.texture = texture; this.charge(entry, bytes); }
        entry[part] = 'ready';
      } catch {
        if (signal.aborted) entry[part] = 'none';
        else { entry[part] = 'failed'; entry.retryAt = performance.now() + 4000; }
      }
    }));
    this.active--; entry.jobs--; if (entry.tile.local) this.ownActive--;
    if (!entry.jobs) entry.abort = null;
    if (this.entries.get(entry.tile.index) !== entry) this.release(entry);
    else if (entry.shape === 'ready' && entry.photo === 'ready' && !entry.mesh && !entry.fresh) this.queue.push(entry);
    this.launch();
  }

  private charge(entry: Entry, bytes: number) { entry.bytes += bytes; this.stats.memory += bytes; }

  /**
   * Starts loading and returns at once: first what the camera will see, then the rough town that always stays, so
   * nothing is ever empty. Goes on by itself beside the rest of the loading, until settle() takes over.
   */
  begin(width: number, depth: number, camera: THREE.PerspectiveCamera) {
    this.area = { width, depth };
    this.rough = roughTown(this.tree, width, depth).map((tile) => { const entry = this.entry(tile); entry.base = true; return entry; });
    this.update(camera);
    this.pump = setInterval(() => this.update(camera), 30);
  }

  /**
   * Behind the loading screen: waits until everything in view is as sharp as it will be and on the graphics card.
   * After `seconds` a slow connection may start with less, but not with holes, unless hardly anything comes at all.
   */
  async settle(camera: THREE.PerspectiveCamera, draw: () => void, seconds: number, progress: (share: number) => void) {
    clearInterval(this.pump); camera.updateMatrixWorld();
    const from = performance.now(), { stats } = this;
    let most = 1, drawn = from;
    for (;;) {
      this.update(camera);
      most = Math.max(most, stats.missing);
      const all = stats.missing <= this.fresh.length, over = (performance.now() - from) / 1000 / seconds;
      progress(1 - stats.missing / most);
      // Drawing is what gets new tiles onto the graphics card, but every picture also takes time from unpacking the next ones.
      if (this.fresh.length && (all || performance.now() - drawn > 250)) { draw(); drawn = performance.now(); this.update(camera); }
      if (!stats.missing || (over >= 1 && !stats.bare) || over >= 8) break;
      await new Promise((r) => setTimeout(r, 15));
    }
    draw();
    progress(1);
    this.opening = false; this.loader.calm();
  }

  /** Tiles never move; checking hundreds of them every frame would be wasted. */
  updateMatrixWorld() {}

  /** Drops the tiles not used for longest once memory is full, a few in each frame. */
  private forget() {
    if (this.stats.memory < this.detail.memory) return;
    const old: Entry[] = [];
    for (const e of this.entries.values()) {
      if (e.base || e.abort || !e.bytes || e.used >= this.frame - 30) continue;
      if (old.length < DROP) old.push(e);
      else { let last = 0; for (let i = 1; i < DROP; i++) if (old[i].used > old[last].used) last = i; if (e.used < old[last].used) old[last] = e; }
    }
    for (const entry of old) { this.entries.delete(entry.tile.index); this.release(entry); }
  }

  private release(entry: Entry) {
    for (const mesh of [entry.mesh, entry.fresh, entry.caster]) if (mesh) this.remove(mesh);
    entry.caster?.customDepthMaterial?.dispose();
    entry.geometry?.dispose(); entry.texture?.dispose();
    this.stats.memory -= entry.bytes; entry.bytes = 0; entry.geometry = entry.texture = entry.mesh = entry.fresh = entry.caster = entry.look = null;
    entry.shape = entry.photo = 'none'; // it may still wait in the queue
  }
}

/** Tiles that come with the game and always stay in memory. Together they leave no spot without one. */
export function roughTown(tree: TileTree, width: number, depth: number): Tile[] {
  const list: Tile[] = [], visit = (tile: Tile) => {
    const outside = Math.max(Math.abs(tile.center.x) - width / 2, Math.abs(tile.center.z) - depth / 2);
    if (outside - tile.radius * 0.7 > 1800) return;
    const beyond = outside + tile.radius > 0, within = outside - tile.radius * 0.7 <= 0, last = tile.depth >= BASE.inside || !tile.childIndices.length;
    // A tile across the edge is needed itself, because the finer ones on its outer part do not come with the game.
    if (tile.local && tile.geometry !== null && (last || (tile.depth >= BASE.around && beyond))) list.push(tile);
    if (last || (tile.depth >= BASE.around && !within && !tile.landmark)) return;
    for (const child of tree.expand(tile) ?? []) visit(child);
  };
  const root = tree.start();
  if (root) visit(root);
  return list;
}

const newView = (): View => ({ eye: new THREE.Vector3(), next: new THREE.Vector3(), velocity: new THREE.Vector3(), look: new THREE.Vector3(), last: 0, owners: new Map(), before: new Map(), fades: [] });

/** The squares of a tile, out of 16 x 16, that lie on a spot. The spot may be the tile itself, a finer one on it, or a coarser one around it. */
export function eachSquare(tile: Tile, spot: Tile, visit: (at: number) => void) {
  const steps = Math.min(DEEPEST_GAP, Math.max(0, spot.depth - tile.depth)), side = CELLS >> steps;
  let at = spot;
  while (at.depth > tile.depth + steps) at = at.parent!;
  const c = steps ? (at.column - tile.column * 2 ** steps) * side : 0, r = steps ? (at.row - tile.row * 2 ** steps) * side : 0;
  for (let y = Math.max(0, r); y < Math.min(CELLS, r + side); y++) for (let x = Math.max(0, c); x < Math.min(CELLS, c + side); x++) visit(y * CELLS + x);
}

function size(g: THREE.BufferGeometry) {
  let bytes = g.index?.array.byteLength ?? 0;
  for (const a of Object.values(g.attributes)) bytes += a.array.byteLength;
  return bytes;
}
