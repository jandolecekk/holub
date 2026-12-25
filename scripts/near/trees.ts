/**
 * Trees. In the photo mesh they are melted lumps. Trunks with limbs and leaf cards grow in their place, as large as the lump was.
 * Leaf cards share one picture of a spray of leaves on BLACK: the game has to leave out dots of kind `leaves` that are nearly black.
 */
import { groundAt, blocks, clamp, CORE, groups, type Ground } from './shadows.ts';
import type { Build, Out, Patch, Site, Vec3 } from './types.ts';

const STEP = 0.5;
/** Cards per square metre of crown, half size of a card in metres, and the most cards for one group of trees within a square. */
const DENSE = 1.15, CARD = 0.52, MOST = 3300;
/** Linden in summer, as reflectance. Bluer than by day: the low sun of the game is orange and turns plain leaf green into autumn. Chosen by eye. */
const LEAF: Vec3 = [50, 82, 58];

function randomFrom(seed: number) { let s = (Math.abs(Math.round(seed)) % 2147483646) + 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

/** Pointed leaves around a middle, light on black. */
function spray(): Patch {
  const w = 128, rgb = new Uint8Array(w * w * 3), random = randomFrom(77);
  for (let i = 0; i < 34; i++) {
    const a = random() * Math.PI * 2, r = Math.sqrt(random()) * 45, cx = 64 + Math.cos(a) * r, cy = 64 + Math.sin(a) * r, l = 11 + random() * 6, turn = a + (random() - 0.5) * 2, c = Math.cos(turn), s = Math.sin(turn), v = 165 + random() * 90;
    for (let y = Math.max(0, Math.floor(cy - l)); y < Math.min(w, cy + l); y++) for (let x = Math.max(0, Math.floor(cx - l)); x < Math.min(w, cx + l); x++) {
      const u = ((x - cx) * c + (y - cy) * s) / l, t = ((y - cy) * c - (x - cx) * s) / l, half = 0.58 * (1 - u * u) * (1 - 0.35 * u);
      if (Math.abs(u) < 1 && Math.abs(t) < half) { const shade = v * (Math.abs(t) < 0.05 ? 0.8 : 1) * (0.85 + (t > 0 ? 0.15 : 0)); rgb.fill(Math.round(shade), (y * w + x) * 3, (y * w + x) * 3 + 3); }
    }
  }
  return { w, h: w, rgb };
}

export const build: Build = async (site, out) => {
  const leaf = spray(), done = new Set<string>();
  for (const [x, z] of blocks(site, 48)) {
    const cx = Math.floor((x + 1) / CORE) * CORE, cz = Math.floor((z + 1) / CORE) * CORE, name = `${cx},${cz}`;
    if (done.has(name)) continue;
    done.add(name); await square(site, out, await groundAt(site, x + 1, z + 1), cx, cz, leaf);
  }
};

/** Where a tree stands: mapped trees inside the crown, or its middle. */
async function square(site: Site, out: Out, ground: Ground, x0: number, z0: number, leaf: Patch) {
  const n = CORE / STEP, mark = new Uint8Array(n * n), X = (i: number) => x0 + ((i % n) + 0.5) * STEP, Z = (i: number) => z0 + (Math.floor(i / n) + 0.5) * STEP;
  for (let i = 0; i < mark.length; i++) if (site.wanted(X(i), Z(i)) && ground.tree(X(i), Z(i))) mark[i] = 1;
  // Gaps inside a crown and low branches at its rim are part of the tree too, otherwise shreds of the photo hang between the leaves.
  for (let turn = 0; turn < 4; turn++) {
    const more: number[] = [];
    for (let i = 0; i < mark.length; i++) {
      if (mark[i]) continue;
      const c = i % n; let beside = 0; for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) if (c + u >= 0 && c + u < n && mark[i + v * n + u]) beside++;
      if (!beside) continue;
      const x = X(i), z = Z(i); if (ground.house(x, z) || ground.bridge(x, z) || ground.keep(x, z) || !site.wanted(x, z)) continue;
      if (ground.above(x, z) > (beside > 4 ? 0.5 : 1.3) && ground.toHouse(x, z) > 0.6) more.push(i);
    }
    for (const i of more) mark[i] = 1;
  }
  // Statues and their pedestals beside a tree stay clear of leaves.
  for (const { at: [sx, sz] } of site.map.points.statues) for (let v = -3; v <= 3; v += STEP) for (let u = -3; u <= 3; u += STEP) { const c = Math.floor((sx + u - x0) / STEP), r = Math.floor((sz + v - z0) / STEP); if (Math.hypot(u, v) < 3 && c >= 0 && r >= 0 && c < n && r < n) mark[r * n + c] = 0; }
  for (const cells of groups(mark, n, 1)) {
    if (cells.length * STEP * STEP < 3) continue;
    let ax = Infinity, az = Infinity, bx = -Infinity, bz = -Infinity, top = -Infinity, foot = 0; const own = new Set(cells);
    for (const i of cells) { ax = Math.min(ax, X(i)); az = Math.min(az, Z(i)); bx = Math.max(bx, X(i)); bz = Math.max(bz, Z(i)); top = Math.max(top, ground.height(X(i), Z(i)) + ground.above(X(i), Z(i))); foot += ground.height(X(i), Z(i)) / cells.length; }
    const tall = top - foot; if (tall < 2.6) continue;
    // High trees show their trunks, bushes are green down to the ground.
    const under = tall > 6 ? clamp(tall * 0.22, 1.8, 3.6) : 0.25, random = randomFrom(ax * 131 + az * 17 + cells.length), crown = (i: number) => ground.height(X(i), Z(i)) + ground.above(X(i), Z(i));
    trunks(site, out, ground, own, cells, n, x0, z0, under, tall);
    const tri = await site.photo.triangles([ax - 0.3, foot, az - 0.3], [bx + 0.3, top + 0.5, bz + 0.3]), mine: number[] = []; let area = 0;
    for (let t = 0; t < tri.length; t += 9) {
      const x = (tri[t] + tri[t + 3] + tri[t + 6]) / 3, y = (tri[t + 1] + tri[t + 4] + tri[t + 7]) / 3, z = (tri[t + 2] + tri[t + 5] + tri[t + 8]) / 3, c = Math.floor((x - x0) / STEP), r = Math.floor((z - z0) / STEP);
      if (c < 0 || r < 0 || c >= n || r >= n) continue;
      // The side of a lump lies just outside its cells.
      if (![0, 1, -1, n, -n].some((d) => own.has(r * n + c + d)) || y < ground.height(x, z) + under) continue;
      const m = cross(tri, t), s = Math.hypot(...m) / 2; if (s > 1e-4) { mine.push(t); area += s; }
    }
    cards(out, ground, tri, mine, Math.min(DENSE, MOST / Math.max(1, area)), random, { middle: [(ax + bx) / 2, foot + (tall + under) / 2, (az + bz) / 2], half: [(bx - ax) / 2, (tall - under) / 2, (bz - az) / 2] }, leaf);
    // The photo reaches a little higher and wider than the survey says: the highest crown within a metre counts, and lumps bulge out over their feet.
    const near = new Map<number, number>(), reach = Math.round(1 / STEP);
    for (const i of cells) { const h = crown(i), c = i % n, r = Math.floor(i / n); for (let v = -reach; v <= reach; v++) for (let u = -reach; u <= reach; u++) if (c + u >= 0 && c + u < n && r + v >= 0 && r + v < n) { const j = i + v * n + u; near.set(j, Math.max(near.get(j) ?? -99, h)); } }
    for (const [i, h] of near) { const x = X(i), z = Z(i); if (own.has(i) || (!ground.tree(x, z) && ground.open(x, z) && !ground.bridge(x, z) && !ground.keep(x, z))) out.cut(x, z, ground.height(x, z) + 0.1, h + 1.5); }
  }
}
const cross = (p: Float32Array, t: number): Vec3 => { const u = [p[t + 3] - p[t], p[t + 4] - p[t + 1], p[t + 5] - p[t + 2]], v = [p[t + 6] - p[t], p[t + 7] - p[t + 1], p[t + 8] - p[t + 2]]; return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; };

/** Cards go to pieces of 24 m, so that each lands in the cell it stands in. */
function cards(out: Out, ground: Ground, p: Float32Array, list: number[], dense: number, random: () => number, { middle, half }: { middle: Vec3; half: Vec3 }, leaf: Patch) {
  const wide = Math.max(half[0], half[2]) * 2;
  const parts = new Map<string, { position: number[]; normal: number[]; uv: number[]; tint: number[]; open: number[]; index: number[] }>();
  for (const t of list) {
    const m = cross(p, t), l = Math.hypot(...m), n = m.map((v) => v / l);
    for (let want = (l / 2) * dense; want > 0 && random() < want; want--) {
      let u = random(), v = random(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
      // A third of the cards are large and dark and lie deep inside, so that one cannot look through.
      const inner = random() < 0.32, depth = inner ? -0.9 - random() * 0.9 : random() * 0.5 - 0.35, q = [0, 1, 2].map((k) => p[t + k] + (p[t + 3 + k] - p[t + k]) * u + (p[t + 6 + k] - p[t + k]) * v + n[k] * depth);
      // Lumps of single trees are boxy; their leaves move halfway to a round crown.
      if (wide < 15) { const e = q.map((v3, k) => (v3 - middle[k]) / Math.max(0.5, half[k])), far = Math.max(0.45, Math.hypot(...e)), pull = 1 + ((inner ? 0.72 : 1) / far - 1) * 0.5; for (let k = 0; k < 3; k++) q[k] = middle[k] + (q[k] - middle[k]) * pull; }
      if (ground.bridge(q[0], q[2])) continue; // no loose leaves over the roadway
      // Lit as part of a round crown, not leaf by leaf. In wide groups the surface itself tells the direction.
      const out3 = [q[0] - middle[0], (q[1] - middle[1]) * 1.2, q[2] - middle[2]], far = Math.hypot(...out3) || 1, round = wide < 14 ? 1 : 0.25, d = n.map((k, i) => k + (out3[i] / far) * round), dl = Math.hypot(...d) || 1, normal = d.map((k) => k / dl);
      const spin = random() * Math.PI * 2, a = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], e1 = unit(crossed(a, n)), e2 = crossed(n, e1), tilt = (random() - 0.5) * 1.5, lean = (random() - 0.5) * 1.2, right = unit([0, 1, 2].map((k) => e1[k] * Math.cos(spin) + e2[k] * Math.sin(spin) + n[k] * lean)), up = unit([0, 1, 2].map((k) => e2[k] * Math.cos(spin) - e1[k] * Math.sin(spin) + n[k] * tilt)), size = inner ? 0.95 : CARD * (0.75 + 0.5 * random());
      const name = `${Math.floor(q[0] / 24)},${Math.floor(q[2] / 24)}`; let s = parts.get(name); if (!s) parts.set(name, s = { position: [], normal: [], uv: [], tint: [], open: [], index: [] });
      const first = s.position.length / 3, tone = inner ? 0.5 : 0.75 + 0.45 * random(), yellow = inner ? 0 : random() * 9, sky = Math.round(255 * (inner ? 0.2 : clamp(0.6 + 0.3 * normal[1] + depth * 0.5, 0.3, 1)));
      for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { s.position.push(...[0, 1, 2].map((k) => q[k] + (right[k] * i + up[k] * j) * size)); s.normal.push(...normal); s.uv.push((i + 1) / 2, (j + 1) / 2); s.tint.push(...LEAF.map((c, k) => Math.min(255, Math.round(c * tone + (k === 0 ? yellow : 0))))); s.open.push(sky); }
      s.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
  }
  for (const s of parts.values()) out.add({ kind: 'leaves', position: Float32Array.from(s.position), normal: Float32Array.from(s.normal), uv: Float32Array.from(s.uv), tint: Uint8Array.from(s.tint), open: Uint8Array.from(s.open), index: Uint32Array.from(s.index) }, leaf);
}
const crossed = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: number[]) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };

function trunks(site: Site, out: Out, ground: Ground, own: Set<number>, cells: number[], n: number, x0: number, z0: number, under: number, tall: number) {
  const inside = (x: number, z: number) => own.has(Math.floor((z - z0) / STEP) * n + Math.floor((x - x0) / STEP)), spots = site.map.points.trees.filter(([x, z]) => x > x0 && z > z0 && x < x0 + CORE && z < z0 + CORE && inside(x, z));
  if (!spots.length) spots.push([cells.reduce((s, i) => s + x0 + ((i % n) + 0.5) * STEP, 0) / cells.length, cells.reduce((s, i) => s + z0 + (Math.floor(i / n) + 0.5) * STEP, 0) / cells.length]);
  for (const [x, z] of spots) {
    if (tall < 4) continue;
    const g = ground.height(x, z), top = g + under + (tall - under) * 0.55, r = clamp(tall * 0.02, 0.13, 0.4), seed = randomFrom(x * 31 + z * 7), position: number[] = [], normal: number[] = [], open: number[] = [], index: number[] = [];
    /** A tapering limb through points [x, y, z, thickness]. */
    const limb = (points: number[][], sides: number, sky: number) => points.forEach(([px, py, pz, wide], k) => { for (let s = 0; s < sides; s++) { const a = (s / sides) * Math.PI * 2; position.push(px + Math.cos(a) * wide, py, pz + Math.sin(a) * wide); normal.push(Math.cos(a), 0, Math.sin(a)); open.push(Math.round(sky * (1 - 0.6 * (k / points.length)))); if (k) { const b = (s + 1) % sides, i = position.length / 3 - 1 - s - sides, j = i + sides; index.push(i + s, j + s, j + b, i + s, j + b, i + b); } } });
    const lean = [(seed() - 0.5) * 0.5, (seed() - 0.5) * 0.5], at = (t: number) => [x + lean[0] * t * t, g + (top - g) * t, z + lean[1] * t * t], fork = clamp((under + 0.6) / (top - g), 0.2, 0.7);
    limb([[x, g - 0.3, z, r * 1.9], [x, g + 0.25, z, r * 1.25], [...at(fork * 0.5), r], [...at(fork), r * 0.82], [...at(1), r * 0.25]], 8, 150);
    for (let k = 0; k < 3; k++) { const [fx, fy, fz] = at(fork * (0.92 + 0.16 * k)), a = seed() * 1.2 + k * 2.1, long = (tall - under) * (0.22 + 0.1 * seed()); limb([[fx, fy, fz, r * 0.5], [fx + Math.cos(a) * long * 0.5, fy + long * 0.55, fz + Math.sin(a) * long * 0.5, r * 0.34], [fx + Math.cos(a) * long, fy + long * 1.25, fz + Math.sin(a) * long, r * 0.12]], 5, 80); }
    out.add({ kind: 'wood', position: Float32Array.from(position), normal: Float32Array.from(normal), open: Uint8Array.from(open), tint: Uint8Array.from({ length: position.length }, (_, i) => [62, 64, 62][i % 3]), index: Uint32Array.from(index) });
  }
}
