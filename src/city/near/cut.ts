import * as THREE from 'three';
import { CELL, type NearIndex } from './format.ts';

/** Where the photographed mesh gives way to the near city. Made for `PhotoMesh.cut(map)`; the photo and the near city read the same numbers. */
export interface CutMap {
  /** Corner, square size in metres and number of squares of `range`. */
  x: number; z: number; step: number; columns: number; rows: number;
  /** Two floats, nearest: between which heights in world metres the photo is hidden. low >= high hides nothing. */
  range: THREE.DataTexture;
  /** One byte per cell of 48 m, nearest: how much of the near city is on screen there, 0 to 1. Changes in flight. */
  show: THREE.DataTexture; showColumn: number; showRow: number;
  /** Whether anything is ever hidden in this box. */
  touches(low: THREE.Vector3, high: THREE.Vector3): boolean;
}

/** A fixed pattern on the screen. Near surfaces are drawn where it is below `show`, the photo where it is not, so no dot stays empty. */
export const ditherGlsl = 'float nearDither() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); }';

/** Squares of `range` joined to one for a quick look at whole tiles. */
const BLOCK = 16;

export class Cuts implements CutMap {
  readonly x: number; readonly z: number; readonly step: number; readonly columns: number; readonly rows: number;
  readonly range: THREE.DataTexture; readonly show: THREE.DataTexture; readonly showColumn: number; readonly showRow: number;
  readonly showColumns: number; readonly showRows: number;
  /** What each cell itself has on screen. `show` can be lower, where a neighbour is missing whose surfaces reach over. */
  readonly own: THREE.DataTexture;
  private readonly ranges: Float32Array<ArrayBuffer>; private readonly blocks: Float32Array; private readonly across: number; private readonly down: number;

  constructor(index: NearIndex, codes: Uint16Array) {
    const { x, z, step, columns, rows } = index.cut;
    if (codes.length !== columns * rows * 2) throw new Error(`Near city: the cut has ${codes.length} numbers, expected ${columns * rows * 2}`);
    this.x = x; this.z = z; this.step = step; this.columns = columns; this.rows = rows;
    this.ranges = Float32Array.from(codes, (v) => v / 100 - 50);
    this.range = plain(new THREE.DataTexture(this.ranges, columns, rows, THREE.RGFormat, THREE.FloatType));
    this.across = Math.ceil(columns / BLOCK); this.down = Math.ceil(rows / BLOCK);
    this.blocks = new Float32Array(this.across * this.down * 2);
    for (let i = 0; i < this.blocks.length; i += 2) { this.blocks[i] = Infinity; this.blocks[i + 1] = -Infinity; }
    for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
      const from = (r * columns + c) * 2, to = (Math.floor(r / BLOCK) * this.across + Math.floor(c / BLOCK)) * 2;
      if (codes[from] >= codes[from + 1]) continue;
      this.blocks[to] = Math.min(this.blocks[to], this.ranges[from]); this.blocks[to + 1] = Math.max(this.blocks[to + 1], this.ranges[from + 1]);
    }
    // The map of cells covers all files and the whole cut.
    const c = index.cells.map((o) => o.column), r = index.cells.map((o) => o.row);
    this.showColumn = Math.min(Math.floor(x / CELL), ...c); this.showRow = Math.min(Math.floor(z / CELL), ...r);
    this.showColumns = Math.max(Math.floor((x + columns * step) / CELL), ...c) - this.showColumn + 1;
    this.showRows = Math.max(Math.floor((z + rows * step) / CELL), ...r) - this.showRow + 1;
    if (this.showColumns > 255 || this.showRows > 255) throw new Error('Near city: the area is too large for one map of cells');
    const bytes = () => { const t = plain(new THREE.DataTexture(new Uint8Array(this.showColumns * this.showRows), this.showColumns, this.showRows, THREE.RedFormat)); t.unpackAlignment = 1; return t; };
    this.show = bytes(); this.own = bytes();
  }

  /** Sets both maps, 0 to 1 per cell. The graphics card gets them only when something changed. */
  set(own: Float32Array, show: Float32Array) {
    for (const [texture, from] of [[this.own, own], [this.show, show]] as const) {
      const data = texture.image.data as Uint8Array; let changed = false;
      for (let i = 0; i < data.length; i++) { const v = Math.round(from[i] * 255); if (data[i] !== v) { data[i] = v; changed = true; } }
      if (changed) texture.needsUpdate = true;
    }
  }

  touches(low: THREE.Vector3, high: THREE.Vector3): boolean {
    const size = this.step * BLOCK, c0 = Math.max(0, Math.floor((low.x - this.x) / size)), c1 = Math.min(this.across - 1, Math.floor((high.x - this.x) / size)), r0 = Math.max(0, Math.floor((low.z - this.z) / size)), r1 = Math.min(this.down - 1, Math.floor((high.z - this.z) / size));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) { const i = (r * this.across + c) * 2; if (this.blocks[i] < high.y && this.blocks[i + 1] > low.y) return true; }
    return false;
  }

  /** Whether the photo is hidden at a point right now. For whoever reads the triangles of the photo, such as stains. */
  hides(x: number, y: number, z: number): boolean {
    const c = Math.floor((x - this.x) / this.step), r = Math.floor((z - this.z) / this.step);
    if (c < 0 || r < 0 || c >= this.columns || r >= this.rows) return false;
    const i = (r * this.columns + c) * 2;
    if (!(y > this.ranges[i] && y < this.ranges[i + 1])) return false;
    return (this.show.image.data as Uint8Array)[(Math.floor(z / CELL) - this.showRow) * this.showColumns + Math.floor(x / CELL) - this.showColumn] > 127;
  }
}

/** For shaders of others that have to give way too: uniforms for `cutGlsl`. */
export const cutUniforms = (map: CutMap) => ({
  uCutRange: { value: map.range }, uCutShow: { value: map.show },
  uCutAt: { value: new THREE.Vector3(map.x, map.z, 1 / map.step) }, uCutCell: { value: new THREE.Vector3(map.showColumn, map.showRow, 1 / CELL) },
});
/** `cutAt` returns low and high of the hidden range and how much of the near city is there; low > high where nothing is hidden. */
export const cutGlsl = `
  uniform highp sampler2D uCutRange; uniform sampler2D uCutShow; uniform vec3 uCutAt, uCutCell;
  vec3 cutAt(vec3 at) {
    ivec2 square = ivec2(floor((at.xz - uCutAt.xy) * uCutAt.z));
    if (any(lessThan(square, ivec2(0))) || any(greaterThanEqual(square, textureSize(uCutRange, 0)))) return vec3(1.0, 0.0, 0.0);
    return vec3(texelFetch(uCutRange, square, 0).rg, texelFetch(uCutShow, ivec2(floor(at.xz * uCutCell.z) - uCutCell.xy), 0).r);
  }`;

function plain(texture: THREE.DataTexture) { texture.minFilter = texture.magFilter = THREE.NearestFilter; texture.generateMipmaps = false; texture.needsUpdate = true; return texture; }
