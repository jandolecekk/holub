import * as THREE from 'three';

/** Where the photographed mesh comes from and how its map coordinates become game metres. */
export interface MeshSource {
  url: string;
  /** Coarse levels that come with the game: they show first, and stay if the service cannot be reached. */
  bundle: Bundle; bundleUrl: string;
  center: { x: number; y: number }; scale: number; datum: number;
}

/** Written by scripts/build-photo.mjs. Nodes: centre, half size, threshold, shape, photo, children. */
export interface Bundle { perPage: number; bundled: number[]; nodes: Record<string, [Vec, Vec, number, number | null, number | null, number[]]> }
type Vec = [number, number, number];

/** One piece of the photographed city at one level of detail. */
export interface Tile {
  index: number;
  center: THREE.Vector3; radius: number;
  /** Side in pixels above which the finer children should be used. */
  limit: number;
  geometry: number | null; texture: number | null;
  childIndices: number[];
  children: Tile[] | null;
  parent: Tile | null;
  depth: number;
  /** Comes with the game. */
  local: boolean;
}

interface RawNode {
  index: number; children?: number[]; lodThreshold?: number;
  obb: { center: [number, number, number]; halfSize: [number, number, number] };
  mesh?: { geometry: { resource: number }; material?: { resource?: number } };
}

/** The tree of tiles, read page by page as it is needed. */
export class TileTree {
  root: Tile | null = null;
  private readonly source: MeshSource; private readonly local: Set<number>;
  private readonly pages = new Map<number, RawNode[] | 'loading'>();
  private retryAt = 0;
  requests = 0; pending = 0;

  constructor(source: MeshSource) {
    this.source = source; this.local = new Set(source.bundle.bundled);
  }

  /** The root, once its page is here. */
  start(): Tile | null { return (this.root ??= this.tile(0, null)); }

  /** The children of a tile, or null while the page describing them is still on its way. */
  expand(tile: Tile): Tile[] | null {
    if (tile.children) return tile.children;
    const list: Tile[] = [];
    let complete = true;
    for (const index of tile.childIndices) { const child = this.tile(index, tile); if (child) list.push(child); else complete = false; }
    return complete ? (tile.children = list) : null;
  }

  private tile(index: number, parent: Tile | null): Tile | null {
    const n = this.node(index);
    if (!n) return null;
    const { center: c, scale, datum } = this.source, [x, y, z] = n.obb.center, [a, b, h] = n.obb.halfSize;
    return {
      index, parent, depth: parent ? parent.depth + 1 : 0, children: null, childIndices: n.children ?? [],
      center: new THREE.Vector3((x - c.x) * scale, z - datum, (c.y - y) * scale), radius: Math.hypot(a * scale, b * scale, h),
      limit: Math.sqrt((n.lodThreshold ?? 0) / (Math.PI / 4)),
      local: this.local.has(index), geometry: n.mesh?.geometry.resource ?? null, texture: n.mesh?.material?.resource ?? null,
    };
  }

  private node(index: number): RawNode | null {
    const { nodes, perPage } = this.source.bundle, known = nodes[index];
    if (known) {
      const [center, halfSize, lodThreshold, geometry, texture, children] = known;
      return { index, children, lodThreshold, obb: { center, halfSize }, mesh: geometry === null ? undefined : { geometry: { resource: geometry }, material: { resource: texture ?? undefined } } };
    }
    const number = Math.floor(index / perPage), page = this.pages.get(number);
    if (page === undefined) this.load(number);
    return Array.isArray(page) ? page[index % perPage] : null;
  }

  private load(number: number) {
    if (performance.now() < this.retryAt) return;
    this.pages.set(number, 'loading'); this.requests++; this.pending++;
    fetch(`${this.source.url}/nodepages/${number}`)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((page: { nodes: RawNode[] }) => { this.pages.set(number, page.nodes); })
      .catch(() => { this.pages.delete(number); this.retryAt = performance.now() + 3000; })
      .finally(() => { this.pending--; });
  }
}
