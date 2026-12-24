import * as THREE from 'three';
import type { aerialReader } from './aerial.ts';
import type { HeightField } from './height-field.ts';
import type { Point, Water } from './load.ts';

/** What a wall record describes. Must match the numbers in facade-material.ts. */
const HOUSE = 0, TOWER = 1, CHURCH = 2, PLAIN = 3;
/** What stands in one cell of a wall. 0 is bare wall. */
const WINDOW = 1, SHOP = 2, DOOR = 3;

const TEXELS = 1024;

export interface Facades {
  geometry: THREE.BufferGeometry;
  /** Parts of the geometry that lie close together, so the hidden ones can be skipped. */
  chunks: { start: number; count: number; bounds: THREE.Sphere }[];
  /** Three texels per wall, read by the shader. */
  walls: THREE.DataTexture;
  /** One byte per window position of every wall. */
  cells: THREE.DataTexture;
}

interface Wall { triangles: number[]; ax: number; az: number; u0: number; u1: number; y0: number; y1: number; area: number }

const hash = (n: number) => { const s = Math.sin(n * 127.1 + 3.7) * 43758.5453; return s - Math.floor(s); };

/**
 * Works out for every wall where its windows go. Doing it here, once, means a window is only
 * placed where it fits whole: not across a corner, a gable edge or the ground.
 */
export function layOutFacades(p: Float32Array, info: Float32Array, indices: Uint32Array, heights: HeightField, churches: Point[][], air: ReturnType<typeof aerialReader> | null): Facades {
  const total = indices.length / 3, normals = new Float32Array(total * 3), areas = new Float32Array(total);
  for (let t = 0; t < total; t++) {
    const a = indices[t * 3] * 3, b = indices[t * 3 + 1] * 3, c = indices[t * 3 + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
    normals.set([nx / l, ny / l, nz / l], t * 3); areas[t] = l / 2;
  }

  // Triangles of one building follow each other and share a seed.
  const features: { from: number; to: number; x: number; z: number; chunk: number }[] = [];
  for (let t = 0; t < total;) {
    const seed = info[indices[t * 3] * 2 + 1], from = t;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (; t < total && info[indices[t * 3] * 2 + 1] === seed; t++) for (let k = 0; k < 3; k++) {
      const v = indices[t * 3 + k] * 3;
      x0 = Math.min(x0, p[v]); x1 = Math.max(x1, p[v]); z0 = Math.min(z0, p[v + 2]); z1 = Math.max(z1, p[v + 2]);
    }
    const x = (x0 + x1) / 2, z = (z0 + z1) / 2;
    features.push({ from, to: t, x, z, chunk: Math.floor((z + heights.depth / 2) / 200) * 100 + Math.floor((x + heights.width / 2) / 200) });
  }
  features.sort((a, b) => a.chunk - b.chunk);

  const position = new Float32Array(total * 9), normal = new Int8Array(total * 12), facade = new Float32Array(total * 9);
  const records: number[] = [], cells: number[] = [], chunks: Facades['chunks'] = [];
  const wallOf = new Int32Array(total);
  let out = 0;

  for (const f of features) {
    const first = indices[f.from * 3], base = info[first * 2], seed = info[first * 2 + 1], ox = p[first * 3], oz = p[first * 3 + 2];
    const church = churches.some((ring) => inside(ring, f.x, f.z));
    const walls = !air ? [] : findWalls(p, indices, normals, areas, f.from, f.to);
    let spire = 0, weight = 1e-6;
    const roof = [0, 0, 0];
    for (let t = f.from; t < f.to; t++) {
      const ny = Math.abs(normals[t * 3 + 1]);
      if (ny > 0.05 && ny < 0.35) spire += areas[t];
      if (!air || ny < 0.35) continue;
      const corner = (axis: number) => (p[indices[t * 3] * 3 + axis] + p[indices[t * 3 + 1] * 3 + axis] + p[indices[t * 3 + 2] * 3 + axis]) / 3;
      const color = air(corner(0), corner(2));
      if (!color) continue;
      // Bright spots count more: dark ones are mostly shadows of chimneys and neighbours.
      const w = areas[t] * (color[0] + color[1] + color[2]);
      weight += w; color.forEach((v, i) => { roof[i] += w * (v / 255) ** 2.2; });
    }
    const [red, green, blue] = roof.map((v) => v / weight), tiled = THREE.MathUtils.smoothstep(red / (blue + 0.015), 1.3, 1.55);

    // The first record covers roofs, scraps of wall and everything else without windows.
    // It carries the average colour of the roof and whether that is tiles or metal.
    const plain = records.length / 12;
    records.push(0, 0, 0, PLAIN, red, green, blue, tiled, 1, 0, seed, heights.ground(f.x, f.z) - base);
    wallOf.fill(plain, f.from, f.to);
    // Floors follow the height of the eaves most walls share, so the top row of windows fits and floors meet at corners.
    const eaves = new Map<number, number>();
    for (const w of walls) if (w.y1 - w.y0 > 4 && w.area > 0.85 * (w.u1 - w.u0) * (w.y1 - w.y0)) { const y = Math.round((w.y1 - base) * 2) / 2; eaves.set(y, (eaves.get(y) ?? 0) + w.area); }
    const eave = [...eaves].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
    for (const wall of walls) {
      for (const t of wall.triangles) wallOf[t] = records.length / 12;
      addWall(wall, church, spire > 12);
    }

    let chunk = chunks.at(-1);
    if (!chunk || (chunk as { id?: number }).id !== f.chunk) chunks.push(chunk = Object.assign({ start: out * 3, count: 0, bounds: new THREE.Sphere() }, { id: f.chunk }));
    for (let t = f.from; t < f.to; t++, out++) {
      const nx = normals[t * 3], ny = normals[t * 3 + 1], nz = normals[t * 3 + 2], id = wallOf[t], wall = id > plain ? walls[id - plain - 1] : null;
      // Round the direction so neighbouring triangles agree on where a row of tiles starts.
      const angle = (Math.round((Math.atan2(nx, -nz) * 180) / Math.PI) * Math.PI) / 180;
      const ax = wall ? wall.ax : Math.cos(angle), az = wall ? wall.az : Math.sin(angle), slope = Math.sqrt(Math.max(0, 1 - ny * ny));
      for (let k = 0; k < 3; k++) {
        const from = indices[t * 3 + k] * 3, to = out * 3 + k, x = p[from], y = p[from + 1], z = p[from + 2];
        position[to * 3] = x; position[to * 3 + 1] = y; position[to * 3 + 2] = z;
        normal[to * 4] = nx * 127; normal[to * 4 + 1] = ny * 127; normal[to * 4 + 2] = nz * 127;
        const flat = slope < 0.15;
        facade[to * 3] = wall ? x * ax + z * az - wall.u0 : flat ? x - ox : (x - ox) * ax + (z - oz) * az;
        facade[to * 3 + 1] = wall ? y - base : flat ? z - oz : (y - base) / Math.max(slope, 0.15);
        facade[to * 3 + 2] = id;
      }
    }
    chunk.count = out * 3 - chunk.start;

    function addWall(wall: Wall, church: boolean, spire: boolean) {
      const width = wall.u1 - wall.u0, top = wall.y1 - base, bottom = wall.y0 - base, tall = wall.y1 - wall.y0;
      const r1 = hash(seed * 311), r2 = hash(seed * 733), r3 = hash(seed * 157), shops = hash(seed * 971) < 0.42;
      let ground = 4 + r3 * 0.9, floor = 3.3 + r2 * 0.8;
      if (eave > 5.5) {
        const storeys = Math.max(1, Math.round((eave - 4.4 - r3 * 0.9) / (3.3 + r2 * 0.8)));
        floor = Math.min(4.6, Math.max(3.1, (eave - 0.5) / (storeys + 1.2))); ground = eave - 0.5 - storeys * floor;
      }
      const kind = spire && top > 24 && width < 12 ? TOWER : church ? CHURCH : HOUSE;
      let step = 2.35 + r1 * 1.1, cols = Math.floor((width - 0.7) / step);
      let half = 0.65, sill = 0.7, head = 2.95;
      if (kind === HOUSE) { if (!cols && width > 1.8) cols = 1; }
      else if (kind === TOWER) { ground = Math.max(1, top - 9); floor = 8; cols = width > 3.4 ? 1 : 0; half = 0.85; sill = 1.4; head = 6.4; }
      else { step = 4.6 + r1; ground = Math.max(1.5, bottom + 1); floor = Math.min(12, Math.max(5, (top - ground) * 0.75)); cols = tall > 5 ? Math.floor((width - 1) / step) || (width > 3.2 ? 1 : 0) : 0; half = 0.95; sill = 1; head = floor - 1; }
      if (wall.area < 6) cols = 0;
      const rows = cols ? Math.min(60, Math.max(1, 1 + Math.floor((top - ground - 0.2) / floor))) : 0;
      const margin = 0.35, stepX = cols ? (width - margin * 2) / cols : 1;
      const px = p[indices[wall.triangles[0] * 3] * 3], pz = p[indices[wall.triangles[0] * 3] * 3 + 2], along = px * wall.ax + pz * wall.az;
      const groundAt = (u: number) => { const d = u + wall.u0 - along; return heights.ground(px + wall.ax * d, pz + wall.az * d) - base; };
      const start = cells.length;
      for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
        const u = margin + (col + 0.5) * stepX, at = row ? ground + (row - 1) * floor : 0, terrain = groundAt(u);
        let cell = 0;
        if (row === 0) {
          const door = col === cols >> 1 && width > 5, shop = kind === HOUSE && shops && width > 6;
          if (kind === TOWER || Math.abs(terrain) > 1.3) cell = 0;
          else if (kind === CHURCH) cell = door && cols > 1 && cols < 5 ? DOOR : 0;
          else cell = door ? DOOR : shop ? SHOP : WINDOW;
          if (cell && !fits(wall, u, cell === WINDOW ? half : Math.min(stepX * 0.4, 1.3), Math.max(0.5, bottom + 0.05), ground - 0.6)) cell = 0;
        } else if (at + sill > terrain + 0.4 && fits(wall, u, half + 0.15, at + sill - 0.2, at + head + 0.3)) cell = WINDOW;
        cells.push(cell);
      }
      const square = wall.area > 0.9 * width * tall && width > 3 && tall > 4;
      records.push(start, cols, rows, kind, margin, stepX, ground, floor, width, square ? top : 0, seed, groundAt(width / 2));
    }

    function fits(wall: Wall, u: number, half: number, low: number, high: number) {
      for (const [x, y] of [[-half, low], [half, low], [-half, high], [half, high], [0, (low + high) / 2]]) {
        if (!wall.triangles.some((t) => covers(t, wall, u + x + wall.u0, y + base))) return false;
      }
      return true;
    }
  }

  function covers(t: number, wall: Wall, u: number, y: number) {
    let sign = 0;
    for (let k = 0; k < 3; k++) {
      const a = indices[t * 3 + k] * 3, b = indices[t * 3 + ((k + 1) % 3)] * 3;
      const au = p[a] * wall.ax + p[a + 2] * wall.az, bu = p[b] * wall.ax + p[b + 2] * wall.az;
      const side = (bu - au) * (y - p[a + 1]) - (p[b + 1] - p[a + 1]) * (u - au);
      if (Math.abs(side) < 1e-3) continue;
      if (sign && Math.sign(side) !== sign) return false;
      sign = Math.sign(side);
    }
    return true;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
  geometry.setAttribute('facade', new THREE.BufferAttribute(facade, 3)); // metres along the wall, metres up, wall record
  const point = new THREE.Vector3(), box = new THREE.Box3();
  for (const chunk of chunks) {
    box.makeEmpty();
    for (let i = chunk.start; i < chunk.start + chunk.count; i++) box.expandByPoint(point.fromArray(position, i * 3));
    box.getBoundingSphere(chunk.bounds);
  }
  return { geometry, chunks, walls: floatTexture(records), cells: byteTexture(cells) };
}

/** Joins triangles that share a corner and face the same way. */
function findWalls(p: Float32Array, indices: Uint32Array, normals: Float32Array, areas: Float32Array, from: number, to: number): Wall[] {
  const at = new Map<number, number[]>(), group = new Map<number, Wall>();
  for (let t = from; t < to; t++) {
    if (Math.abs(normals[t * 3 + 1]) > 0.05 || areas[t] < 1e-3) continue;
    for (let k = 0; k < 3; k++) { const v = indices[t * 3 + k], list = at.get(v); if (list) list.push(t); else at.set(v, [t]); }
  }
  const walls: Wall[] = [];
  for (let seed = from; seed < to; seed++) {
    if (group.has(seed) || Math.abs(normals[seed * 3 + 1]) > 0.05 || areas[seed] < 1e-3) continue;
    const wall: Wall = { triangles: [], ax: 0, az: 0, u0: Infinity, u1: -Infinity, y0: Infinity, y1: -Infinity, area: 0 };
    const queue = [seed];
    group.set(seed, wall);
    let nx = 0, nz = 0;
    for (let t = queue.pop(); t !== undefined; t = queue.pop()) {
      wall.triangles.push(t); wall.area += areas[t];
      nx += normals[t * 3] * areas[t]; nz += normals[t * 3 + 2] * areas[t];
      for (let k = 0; k < 3; k++) for (const other of at.get(indices[t * 3 + k])!) {
        if (group.has(other) || normals[t * 3] * normals[other * 3] + normals[t * 3 + 2] * normals[other * 3 + 2] < 0.9985) continue;
        group.set(other, wall); queue.push(other);
      }
    }
    const l = Math.hypot(nx, nz) || 1;
    wall.ax = -nz / l; wall.az = nx / l;
    for (const t of wall.triangles) for (let k = 0; k < 3; k++) {
      const v = indices[t * 3 + k] * 3, u = p[v] * wall.ax + p[v + 2] * wall.az;
      wall.u0 = Math.min(wall.u0, u); wall.u1 = Math.max(wall.u1, u); wall.y0 = Math.min(wall.y0, p[v + 1]); wall.y1 = Math.max(wall.y1, p[v + 1]);
    }
    walls.push(wall);
  }
  return walls;
}

function inside(ring: Point[], x: number, z: number): boolean {
  let result = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) result = !result;
  }
  return result;
}

export const inWater = ({ outer, inner }: Water, x: number, z: number) => outer.some((r) => inside(r, x, z)) && !inner.some((r) => inside(r, x, z));

function floatTexture(values: number[]) {
  const data = new Float32Array(TEXELS * Math.max(1, Math.ceil(values.length / 4 / TEXELS)) * 4);
  data.set(values);
  const texture = new THREE.DataTexture(data, TEXELS, data.length / 4 / TEXELS, THREE.RGBAFormat, THREE.FloatType);
  texture.needsUpdate = true;
  return texture;
}

function byteTexture(values: number[]) {
  const data = new Uint8Array(TEXELS * Math.max(1, Math.ceil(values.length / TEXELS)));
  data.set(values);
  const texture = new THREE.DataTexture(data, TEXELS, data.length / TEXELS, THREE.RedFormat);
  texture.unpackAlignment = 1; texture.needsUpdate = true;
  return texture;
}
