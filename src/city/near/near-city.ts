import * as THREE from 'three';
import { Cuts } from './cut.ts';
import { CELL, cellName, type NearIndex } from './format.ts';
import type { CellSource } from './loader.ts';
import { leafShadow, nearMaterial, sharedUniforms, type Shared } from './material.ts';
import type { Level, Prepared } from './prepare.ts';

/** Metres to the camera at which a cell comes, and how much further it has to be to go again. */
const REACH = 220, LINGER = 15;
/** Cells are fetched this much earlier than they are needed, metres. */
const EARLY = 90;
const PARALLEL = 4, TRIES = 3;
/** Seconds of the cross-fade between photo and clean surfaces. */
const FADE = 0.7;
/** Seconds the view is planned ahead of the flight, as in photo-mesh.ts. */
const AHEAD = 1.6;
/** Cells waited for behind the loading screen, at most. */
const FIRST = 24;

interface Entry {
  column: number; row: number; box: THREE.Box3; at: number;
  state: 'away' | 'loading' | 'here' | 'failed'; tries: number; retryAt: number;
  cell: Prepared | null; meshes: { mesh: THREE.Mesh; plain: THREE.Material; fades: THREE.Material }[]; textures: THREE.DataTexture[]; pages: THREE.Material[];
  /** Pictures already on the graphics card. */
  sent: number; bytes: number; triangles: number; show: number; wanted: boolean; away: number; near: number;
  /** Neighbours whose squares this cell's surfaces reach into. Until it is here: all of them. */
  over: (column: number, row: number) => boolean;
}

/**
 * The clean city close to the pigeon. It loads cells around the camera, nearest and ahead first, and fades them in for the photo.
 * Nothing here moves, so matrices are set once.
 */
export class NearCity extends THREE.Group {
  reach = REACH; memoryLimit = 260e6;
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
  private readonly eye = new THREE.Vector3(); private readonly next = new THREE.Vector3(); private readonly velocity = new THREE.Vector3(); private readonly look = new THREE.Vector3(0, 0, -1);
  private renderer: THREE.WebGLRenderer | null = null; private last = 0; private active = 0; private frames = 0;

  constructor(index: NearIndex, cuts: Cuts, source: CellSource, folder: string, detail: THREE.Texture) {
    super();
    this.index = index; this.cuts = cuts; this.source = source; this.folder = folder; this.shared = sharedUniforms(detail, cuts.own);
    this.matrixAutoUpdate = false;
    this.userData.near = true; // src/life/skin.ts tells clean surfaces from the hidden photo by this
    for (const { column, row, low, high } of index.cells) {
      const entry: Entry = {
        column, row, box: new THREE.Box3(new THREE.Vector3(column * CELL, low, row * CELL), new THREE.Vector3((column + 1) * CELL, high, (row + 1) * CELL)), at: this.square(column, row),
        state: 'away', tries: 0, retryAt: 0, cell: null, meshes: [], textures: [], pages: [], sent: 0, bytes: 0, triangles: 0, show: 0, wanted: false, away: Infinity, near: Infinity, over: () => true,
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
    this.eye.copy(start); this.next.copy(start); this.measure();
    const first = this.order.filter((e) => e.near < this.reach + EARLY).sort((a, b) => a.near - b.near).slice(0, FIRST);
    let done = 0;
    const line = [...first], work = async () => { for (let e = line.shift(); e; e = line.shift()) { await this.fetch(e); progress(++done / first.length); } };
    await Promise.all(Array.from({ length: PARALLEL }, work));
    progress(1);
    this.change(Infinity);
  }

  update(camera: THREE.PerspectiveCamera) {
    const now = performance.now(), took = this.last ? now - this.last : 0, at = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld), moved = at.distanceTo(this.eye);
    this.last = now;
    if (moved >= 40) this.velocity.set(0, 0, 0); // a jump, not a flight
    else if (took > 1 && took < 400) this.velocity.lerp(at.clone().sub(this.eye).multiplyScalar(1000 / took), Math.min(1, took / 300));
    this.eye.copy(at); this.next.copy(at).addScaledVector(this.velocity.clampLength(0, 45), AHEAD);
    camera.getWorldDirection(this.look);
    this.measure();
    if (this.frames++ === 2) this.stage.remove(this.primer);
    this.send();
    this.change(Math.min(took, 100) / 1000 / FADE);
    this.request();
    this.forget();
  }

  /** Cells never move; walking through them every frame would be wasted. */
  updateMatrixWorld() {}

  /** For whoever reads the photo's triangles: true where the photo is not on screen. */
  hides(x: number, y: number, z: number) { return this.cuts.hides(x, y, z); }

  private measure() {
    for (const e of this.order) { e.away = e.box.distanceToPoint(this.eye); e.near = Math.min(e.away, e.box.distanceToPoint(this.next)); e.wanted = e.away < this.reach + (e.show > 0 ? LINGER : 0); }
  }

  /** One picture per frame goes to the graphics card, that of the nearest cell first. */
  private send() {
    if (!this.renderer) return; // before the first frame everything is sent with it, behind the loading screen
    let best: Entry | null = null;
    for (const e of this.order) if (e.state === 'here' && e.sent < e.textures.length && (!best || e.near < best.near)) best = e;
    if (best) this.renderer.initTexture(best.textures[best.sent++]);
  }

  /** Moves the cross-fades on. One new cell begins per frame, because its shapes are sent when it is drawn for the first time. */
  private change(step: number) {
    let begun = false;
    Object.assign(this.stats, { cells: 0, triangles: 0, waiting: 0 });
    this.own.fill(0);
    const byDistance = this.order.filter((e) => e.state === 'here' || e.wanted).sort((a, b) => a.away - b.away);
    for (const e of byDistance) {
      const ready = e.state === 'here' && (!this.renderer || e.sent === e.textures.length);
      if (e.wanted && !ready) this.stats.waiting++;
      const before = e.show;
      if (!ready) continue;
      if (e.wanted && (before > 0 || !begun || !this.renderer)) { if (!before) begun = true; e.show = Math.min(1, before + step); } else if (!e.wanted) e.show = Math.max(0, before - step);
      if (e.show !== before) for (const { mesh, plain, fades } of e.meshes) { mesh.visible = e.show > 0; mesh.material = e.show < 1 ? fades : plain; mesh.castShadow = mesh.userData.casts && e.show > 0.5; }
      if (e.show > 0) { this.own[e.at] = e.show; this.stats.cells++; this.stats.triangles += e.triangles; }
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
    const now = performance.now();
    this.stats.loading = this.active;
    if (this.active >= PARALLEL) return;
    const to = new THREE.Vector3(), weight = (e: Entry) => { e.box.getCenter(to).sub(this.eye); return e.near * (1.3 - 0.5 * Math.max(0, to.dot(this.look) / Math.max(1, to.length()))); };
    const open = this.order.filter((e) => (e.state === 'away' || (e.state === 'failed' && e.tries < TRIES && now > e.retryAt)) && e.near < this.reach + EARLY).map((e) => ({ e, w: weight(e) })).sort((a, b) => a.w - b.w);
    for (const { e } of open.slice(0, PARALLEL - this.active)) void this.fetch(e);
  }

  private async fetch(e: Entry) {
    e.state = 'loading'; e.tries++; this.active++;
    try { this.build(e, await this.source.cell(`${this.folder}${cellName(e.column, e.row)}.near`, this.cuts.showColumn, this.cuts.showRow)); e.state = 'here'; e.tries = 0; }
    catch (error) {
      e.state = 'failed'; e.retryAt = performance.now() + 4000;
      if (e.tries === TRIES) { this.stats.failed++; console.warn(`Near city: cell ${cellName(e.column, e.row)} stays photo.`, error); }
    }
    this.active--;
  }

  private build(e: Entry, cell: Prepared) {
    const buffer = (array: THREE.TypedArray, size: number, normalized = false) => new THREE.BufferAttribute(array, size, normalized);
    const attributes = { position: buffer(cell.position, 4, true), normal: buffer(cell.normal, 4, true), uv: buffer(cell.uv, 2, true), tint: buffer(cell.tint, 4, true), kind: buffer(cell.kind, 4) };
    e.cell = cell; e.sent = 0; e.show = 0; e.triangles = 0;
    e.bytes = Object.values(attributes).reduce((s, a) => s + a.array.byteLength, 0);
    e.textures = cell.pages.map((levels) => { e.bytes += levels.reduce((s, l) => s + l.data.byteLength, 0); return pageTexture(levels); });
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
    const x0 = cell.low[0], x1 = x0 + cell.size[0], z0 = cell.low[2], z1 = z0 + cell.size[2];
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
      Object.assign(e, { state: 'away', cell: null, meshes: [], textures: [], pages: [], sent: 0, bytes: 0, triangles: 0, over: () => true });
    }
  }
}

/** Plain bytes, not sRGB: the browser converts those on the way to the graphics card and the frame waits for it. The shader does it instead. */
function pageTexture(levels: Level[]): THREE.DataTexture {
  const { width, height, data } = levels[0], texture = new THREE.DataTexture(data, width, height);
  texture.mipmaps = levels; texture.minFilter = THREE.LinearMipmapLinearFilter; texture.magFilter = THREE.LinearFilter; texture.anisotropy = 4;
  texture.needsUpdate = true;
  // The graphics card has its own copy.
  texture.onUpdate = () => { texture.mipmaps = []; texture.image = { width, height, data: null } as never; texture.onUpdate = null; };
  return texture;
}
