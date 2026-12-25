import * as THREE from 'three';
import { Cuts } from './cut.ts';
import { CELL, cellName, type NearIndex } from './format.ts';
import type { CellSource } from './loader.ts';
import { Dropped } from './queue.ts';
import { leafShadow, nearMaterial, sharedUniforms, type Shared } from './material.ts';
import type { Level, Prepared } from './prepare.ts';

/** Metres to the camera at which a cell comes, and how much further it has to be to go again. */
const REACH = 220, LINGER = 15;
/** Cells are fetched this much earlier than they are needed, metres. */
const EARLY = 120;
/** Cells of the rest of the near city on their way at once, in quiet moments. What is needed soon is asked for all together, see queue.ts. */
const SPARE = 2, TRIES = 3;
/** Seconds of the cross-fade between photo and clean surfaces, and of one closer than CLOSE metres, where its dots would be seen. */
const FADE = 0.7, QUICK = 0.25, CLOSE = 120;
/** A cell closer than CLOSE that has waited this long, in milliseconds, is prepared the quick way. */
const LATE = 500;
/** Seconds the flight is thought ahead: the faster it is, the further ahead cells are fetched, so that slow machines keep up. */
const AHEAD = [1.5, 3, 5, 8];
/** Cells waited for behind the loading screen, at most. */
const FIRST = 32;
/** A larger step than this in one frame is a jump: the start of a flight or the way back to the ledge. Metres. */
const JUMP = 40;
/** Pictures sent to the graphics card in one frame: in flight, for a second after a jump, and in the frame of the jump, whose picture changes anyway. */
const SEND = { flight: 1, after: 4, jump: 12 };
/** Seconds after the first frame when the opening is over, even if something is still missing. */
const OPENING = 6;

interface Entry {
  column: number; row: number; box: THREE.Box3; at: number;
  state: 'away' | 'loading' | 'here' | 'failed'; tries: number; retryAt: number;
  cell: Prepared | null; meshes: { mesh: THREE.Mesh; plain: THREE.Material; fades: THREE.Material }[]; textures: THREE.Texture[]; pages: THREE.Material[];
  /** Pictures already on the graphics card. */
  sent: number; bytes: number; triangles: number; show: number; wanted: boolean;
  /** Metres to the camera now, and at the closest in the next seconds. */
  away: number; near: number;
  /** Metres to fly until it is close. */
  until: number;
  /** Its shapes are on the graphics card too. */
  drawn: boolean;
  /** Fetched in a quiet moment, not because it is needed. */
  spare: boolean;
  /** Neighbours whose squares this cell's surfaces reach into. Until it is here: all of them. */
  over: (column: number, row: number) => boolean;
}

/**
 * The clean city close to the pigeon. It loads cells around the camera, nearest and ahead first, and fades them in for the photo.
 * Nothing here moves, so matrices are set once.
 */
export class NearCity extends THREE.Group {
  reach = REACH; memoryLimit = 260e6;
  /** Fetch the whole near city in quiet moments, not only what is close. */
  eager = true;
  readonly stats = { cells: 0, triangles: 0, memory: 0, waiting: 0, loading: 0, failed: 0 };
  readonly cuts: Cuts; readonly index: NearIndex;
  private readonly source: CellSource; private readonly folder: string; private readonly shared: Shared;
  private readonly entries = new Map<string, Entry>(); private readonly order: Entry[] = [];
  private readonly blank: { solid: { plain: THREE.Material; fades: THREE.Material }; leaves: { plain: THREE.Material; fades: THREE.Material } };
  private readonly leafShadow: THREE.Material; private readonly primer = new THREE.Group();
  /**
   * Holds the meshes. The renderer calls update(camera) by itself on objects that say they are a level-of-detail switch, before it looks
   * at their children, so cells may come and go then. A group is never asked, its child is.
   */
  private readonly stage = Object.assign(new THREE.Object3D(), { isLOD: true, autoUpdate: true, update: (camera: THREE.PerspectiveCamera) => this.update(camera) });
  private readonly own: Float32Array; private readonly show: Float32Array;
  private readonly eye = new THREE.Vector3(); private readonly ahead = AHEAD.map(() => new THREE.Vector3()); private readonly velocity = new THREE.Vector3(); private readonly look = new THREE.Vector3(0, 0, -1);
  private renderer: THREE.WebGLRenderer | null = null; private last = 0; private active = 0; private frames = 0;
  /** Behind the loading screen nothing has to be spread over frames or faded. */
  private opening = true; private opened = 0; private jumped = -Infinity;

  constructor(index: NearIndex, cuts: Cuts, source: CellSource, folder: string, detail: THREE.Texture) {
    super();
    this.index = index; this.cuts = cuts; this.source = source; this.folder = folder; this.shared = sharedUniforms(detail, cuts.own);
    this.matrixAutoUpdate = false;
    this.userData.near = true; // src/life/skin.ts tells clean surfaces from the hidden photo by this
    for (const { column, row, low, high } of index.cells) {
      const entry: Entry = {
        column, row, box: new THREE.Box3(new THREE.Vector3(column * CELL, low, row * CELL), new THREE.Vector3((column + 1) * CELL, high, (row + 1) * CELL)), at: this.square(column, row),
        state: 'away', tries: 0, retryAt: 0, cell: null, meshes: [], textures: [], pages: [], sent: 0, bytes: 0, triangles: 0, show: 0, wanted: false, away: Infinity, near: Infinity, until: Infinity, drawn: false, spare: false, over: () => true,
      };
      this.entries.set(cellName(column, row), entry); this.order.push(entry);
    }
    this.own = new Float32Array(cuts.showColumns * cuts.showRows); this.show = new Float32Array(this.own.length);
    const white = new THREE.DataTexture(new Uint8Array(4).fill(255), 1, 1); white.needsUpdate = true;
    const pair = (leaves: boolean) => ({ plain: nearMaterial(this.shared, white, leaves, false), fades: nearMaterial(this.shared, white, leaves, true) });
    this.blank = { solid: pair(false), leaves: pair(true) }; this.leafShadow = leafShadow(this.shared);
    this.add(this.stage);
    this.prime();
  }

  /** Invisible triangles without a size: the first frame prepares every shader with them, also those of the shadows. Later it would freeze the flight. */
  private prime() {
    const point = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['tint', 4], ['kind', 4]] as const) point.setAttribute(name, new THREE.BufferAttribute(new Float32Array(size * 3), size));
    point.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0);
    for (const [kind, { plain, fades }] of Object.entries(this.blank)) for (const material of [plain, fades]) {
      const mesh = new THREE.Mesh(point, material);
      mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
      if (kind === 'leaves') mesh.customDepthMaterial = this.leafShadow;
      mesh.onBeforeRender = (renderer) => { this.renderer = renderer; };
      this.primer.add(mesh);
    }
    this.stage.add(this.primer);
  }

  private square(column: number, row: number) { return (row - this.cuts.showRow) * this.cuts.showColumns + column - this.cuts.showColumn; }

  /** Loads what is around the start behind the loading screen. Cells that fail stay photo. */
  async warmUp(start: THREE.Vector3, progress: (share: number) => void = () => {}) {
    this.eye.copy(start); for (const a of this.ahead) a.copy(start); this.measure();
    const first = this.order.filter((e) => e.near < this.reach + EARLY).sort((a, b) => a.near - b.near).slice(0, FIRST);
    let done = 0;
    await Promise.all(first.map(async (e) => { await this.fetch(e); progress(++done / first.length); }));
    progress(1);
    this.change(0, false);
  }

  update(camera: THREE.PerspectiveCamera) {
    const now = performance.now(), took = this.last ? now - this.last : 0, at = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld), moved = at.distanceTo(this.eye);
    this.last = now;
    const jump = moved >= JUMP;
    if (jump) { this.velocity.set(0, 0, 0); this.jumped = now; }
    else if (took > 1 && took < 400) this.velocity.lerp(at.clone().sub(this.eye).multiplyScalar(1000 / took), Math.min(1, took / 300));
    this.velocity.clampLength(0, 45); this.eye.copy(at); this.ahead.forEach((a, i) => a.copy(at).addScaledVector(this.velocity, AHEAD[i]));
    camera.getWorldDirection(this.look);
    this.measure();
    if (this.frames++ === 2) this.stage.remove(this.primer);
    this.send(this.opening ? Infinity : jump ? SEND.jump : now - this.jumped < 1000 ? SEND.after : SEND.flight);
    this.change(Math.min(took, 100) / 1000, jump);
    this.opened ||= now;
    if (this.opening && this.renderer && (!this.stats.waiting || now - this.opened > OPENING * 1000)) this.opening = false;
    this.request();
    this.forget();
  }

  /** Cells never move; walking through them every frame would be wasted. */
  updateMatrixWorld() {}

  /** For whoever reads the photo's triangles: true where the photo is not on screen. */
  hides(x: number, y: number, z: number) { return this.cuts.hides(x, y, z); }

  private measure() {
    const speed = this.velocity.length();
    for (const e of this.order) {
      e.away = e.near = e.until = e.box.distanceToPoint(this.eye);
      this.ahead.forEach((a, i) => { const away = e.box.distanceToPoint(a); e.near = Math.min(e.near, away); e.until = Math.min(e.until, away + speed * AHEAD[i]); });
      e.wanted = e.away < this.reach + (e.show > 0 ? LINGER : 0);
    }
  }

  /** Sends pictures to the graphics card, those of the nearest cell first. */
  private send(most: number) {
    if (!this.renderer) return; // before the first frame everything is sent with it, behind the loading screen
    for (; most > 0; most--) {
      let best: Entry | null = null;
      for (const e of this.order) if (e.state === 'here' && e.sent < e.textures.length && (!best || e.near < best.near)) best = e;
      if (!best) return;
      this.renderer.initTexture(best.textures[best.sent++]);
    }
  }

  /**
   * Moves the cross-fades on. In flight a cell fades in far away. One that is late and close comes quickly and alone, the nearest first.
   * After a jump the whole picture is new, so what is ready is simply there.
   */
  private change(seconds: number, jump: boolean) {
    let begun = false;
    Object.assign(this.stats, { cells: 0, triangles: 0, waiting: 0 });
    this.own.fill(0);
    const byDistance = this.order.filter((e) => e.state === 'here' || e.wanted).sort((a, b) => a.away - b.away);
    let busy = byDistance.some((e) => e.wanted && e.away < CLOSE && e.show > 0 && e.show < 1);
    for (const e of byDistance) {
      const ready = e.state === 'here' && (!this.renderer || e.sent === e.textures.length), before = e.show, close = e.away < CLOSE;
      if (e.wanted && !ready) this.stats.waiting++;
      if (!ready) continue;
      if (!e.wanted) e.show = jump ? 0 : Math.max(0, before - seconds / FADE);
      else if (this.opening || (jump && (close || e.drawn))) e.show = 1;
      else {
        // Shapes are sent when a cell is drawn for the first time, so only one new cell begins per frame.
        const may = before > 0 || ((e.drawn || !begun) && !(close && busy));
        if (may) { e.show = Math.min(1, before + seconds / (close ? QUICK : FADE)); if (!before) { begun ||= !e.drawn; busy ||= close; } }
      }
      if (e.show !== before) for (const { mesh, plain, fades } of e.meshes) { mesh.visible = e.show > 0; mesh.material = e.show < 1 ? fades : plain; mesh.castShadow = mesh.userData.casts && e.show > 0.5; }
      if (e.show > 0) { e.drawn = true; this.own[e.at] = e.show; this.stats.cells++; this.stats.triangles += e.triangles; }
    }
    this.join();
    this.cuts.set(this.own, this.show);
  }

  /** The photo goes only as far as every cell with a surface over this square is there. */
  private join() {
    const { showColumn, showRow, showColumns, showRows } = this.cuts;
    for (let r = 0; r < showRows; r++) for (let c = 0; c < showColumns; c++) {
      const column = showColumn + c, row = showRow + r, home = this.entries.get(cellName(column, row));
      let least = home ? home.show : Infinity, any = Infinity;
      if (least > 0) for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) {
        const e = u || v ? this.entries.get(cellName(column + u, row + v)) : undefined;
        if (!e) continue;
        any = Math.min(any, e.show);
        if (e.show < least && e.over(column, row)) least = e.show;
      }
      // No surface at all here: something was only taken away, so it goes with its neighbours.
      this.show[r * showColumns + c] = least < Infinity ? least : any < Infinity ? any : 0;
    }
  }

  private request() {
    const now = performance.now(), open = this.order.filter((e) => e.state === 'away' || (e.state === 'failed' && e.tries < TRIES && now > e.retryAt)), soon = open.filter((e) => this.needed(e));
    for (const e of soon) void this.fetch(e);
    // With nothing to do, the rest comes too, as long as it fits. Then no flight is too fast for it.
    if (!soon.length && this.active < SPARE && !this.opening && this.eager && this.stats.memory < this.memoryLimit * 0.8) {
      const next = open.reduce<Entry | null>((best, e) => (!best || e.near < best.near ? e : best), null);
      if (next) { next.spare = true; void this.fetch(next); }
    }
    this.stats.loading = this.active;
  }

  private needed(e: Entry) { return e.near < this.reach + EARLY; }
  /** How urgent a cell is now: metres, less for what lies ahead. */
  private rank(e: Entry): number {
    if (!this.needed(e)) return e.spare ? 1e5 + e.near : Infinity;
    const to = e.box.getCenter(new THREE.Vector3()).sub(this.eye);
    return e.until * (1.3 - 0.5 * Math.max(0, to.dot(this.look) / Math.max(1, to.length())));
  }

  private async fetch(e: Entry) {
    e.state = 'loading'; e.tries++; this.active++;
    const asked = performance.now(), hurry = () => !this.opening && e.away < CLOSE && performance.now() - asked > LATE;
    try { this.build(e, await this.source.cell(`${this.folder}${cellName(e.column, e.row)}.near`, this.cuts.showColumn, this.cuts.showRow, () => this.rank(e), hurry)); e.state = 'here'; e.tries = 0; }
    catch (error) {
      if (error instanceof Dropped) { e.state = 'away'; e.tries--; }
      else {
        e.state = 'failed'; e.retryAt = performance.now() + 4000;
        if (e.tries === TRIES) { this.stats.failed++; console.warn(`Near city: cell ${cellName(e.column, e.row)} stays photo.`, error); }
      }
    }
    e.spare = false; this.active--;
  }

  private build(e: Entry, cell: Prepared) {
    const buffer = (array: THREE.TypedArray, size: number, normalized = false) => new THREE.BufferAttribute(array, size, normalized);
    const attributes = { position: buffer(cell.position, 4, true), normal: buffer(cell.normal, 4, true), uv: buffer(cell.uv, 2, true), tint: buffer(cell.tint, 4, true), kind: buffer(cell.kind, 4) };
    e.cell = cell; e.sent = 0; e.show = 0; e.triangles = 0; e.drawn = false;
    e.bytes = Object.values(attributes).reduce((s, a) => s + a.array.byteLength, 0);
    e.textures = cell.pages.map((levels) => { e.bytes += levels.reduce((s, l) => s + l.data.byteLength, 0); return pageTexture(levels, cell.packed); });
    cell.pages = []; // the textures hold them until they are on the graphics card
    const materials = new Map<string, { plain: THREE.Material; fades: THREE.Material }>(), dress = (page: number, leaves: boolean) => {
      if (page < 0) return this.blank[leaves ? 'leaves' : 'solid'];
      const key = `${page} ${leaves}`; let pair = materials.get(key);
      if (!pair) { materials.set(key, pair = { plain: nearMaterial(this.shared, e.textures[page], leaves, false), fades: nearMaterial(this.shared, e.textures[page], leaves, true) }); e.pages.push(pair.plain, pair.fades); }
      return pair;
    };
    const widest = Math.max(...cell.size), low = new THREE.Vector3(...cell.low), size = new THREE.Vector3(...cell.size);
    e.meshes = cell.parts.map((part) => {
      const geometry = new THREE.BufferGeometry(), { plain, fades } = dress(part.page, part.leaves);
      for (const [name, attribute] of Object.entries(attributes)) geometry.setAttribute(name, attribute);
      geometry.setIndex(new THREE.BufferAttribute(part.index, 1));
      // In the units of the mesh. Stains look only at things of more than 3 m, and every part here is city.
      geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(...part.centre).sub(low).divide(size), Math.max(part.radius, 3.1) / widest);
      const mesh = new THREE.Mesh(geometry, fades);
      mesh.position.copy(low); mesh.scale.copy(size); mesh.updateMatrix(); mesh.matrixWorld.copy(mesh.matrix); mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = true; mesh.visible = false; mesh.userData.casts = part.casts;
      mesh.renderOrder = -1; // before the photo, which then costs nothing behind it
      if (part.leaves) mesh.customDepthMaterial = this.leafShadow;
      e.bytes += part.index.byteLength; e.triangles += part.index.length / 3;
      this.stage.add(mesh);
      return { mesh, plain, fades };
    });
    this.stats.memory += e.bytes;
    const [x0, x1, z0, z1] = cell.reach;
    e.over = (column, row) => x1 > column * CELL + 0.05 && x0 < (column + 1) * CELL - 0.05 && z1 > row * CELL + 0.05 && z0 < (row + 1) * CELL - 0.05;
  }

  /** Drops the farthest cells once memory is full, never one that is or soon will be on screen. */
  private forget() {
    if (this.stats.memory < this.memoryLimit) return;
    const far = this.order.filter((e) => e.state === 'here' && e.show === 0 && e.near > this.reach + EARLY + LINGER).sort((a, b) => b.near - a.near);
    for (const e of far) {
      if (this.stats.memory < this.memoryLimit * 0.9) break;
      for (const { mesh } of e.meshes) { this.stage.remove(mesh); mesh.geometry.dispose(); }
      for (const m of e.pages) m.dispose();
      for (const t of e.textures) t.dispose();
      this.stats.memory -= e.bytes;
      Object.assign(e, { state: 'away', cell: null, meshes: [], textures: [], pages: [], sent: 0, bytes: 0, triangles: 0, drawn: false, over: () => true });
    }
  }
}

/** Marked as plain numbers, not sRGB: with plain bytes the browser would convert them on the way to the graphics card and the frame would wait for it. The shader does it instead. */
function pageTexture(levels: Level[], packed: boolean): THREE.Texture {
  const { width, height, data } = levels[0], texture = packed ? new THREE.CompressedTexture(levels, width, height, THREE.RGBA_S3TC_DXT1_Format) : new THREE.DataTexture(data, width, height);
  texture.mipmaps = levels; texture.generateMipmaps = false; texture.minFilter = THREE.LinearMipmapLinearFilter; texture.magFilter = THREE.LinearFilter; texture.anisotropy = 4;
  texture.needsUpdate = true;
  // The graphics card has its own copy.
  texture.onUpdate = () => { texture.mipmaps = []; if (!packed) texture.image = { width, height, data: null }; texture.onUpdate = null; };
  return texture;
}
