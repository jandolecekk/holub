// Builds public/data/people.bin and a recipe for the texture atlas from MakeHuman's CC0 assets.
// Usage: node scripts/build-people.mjs <folder with the MakeHuman files> <folder for the recipe>
// The folder holds `mh/` (from github.com/makehumancommunity/makehuman) and `assets/` (the unpacked system assets).
import { readFileSync, writeFileSync } from 'node:fs';
import { simplify } from './simplify.mjs';

const [SOURCE, RECIPE] = process.argv.slice(2);
if (!RECIPE) throw new Error('Give the source folder and the recipe folder');
const DATA = `${SOURCE}/mh/makehuman/data`, OUT = new URL('../public/data/', import.meta.url);
const text = (file) => readFileSync(file, 'utf8');

/** Everyone in town. `age` 0 is young, 1 is old; `weight` -1 to 1, `tall` in metres with shoes. Colours are changed per person in the game. */
const CAST = [
  { id: 'man-shirt', sex: 'male', race: 'caucasian', age: 0.15, weight: 0, tall: 1.80, skin: 'young_caucasian_male', clothes: ['male_casualsuit01', 'shoes01'], hair: 'short02' },
  { id: 'man-tee', sex: 'male', race: 'african', age: 0, weight: -0.1, tall: 1.84, skin: 'young_african_male', clothes: ['male_casualsuit04', 'shoes05'], hair: 'short04' },
  { id: 'man-hat', sex: 'male', race: 'caucasian', age: 1, weight: 0.45, tall: 1.72, skin: 'old_caucasian_male', clothes: ['male_casualsuit03', 'shoes02', 'fedora01'], hair: 'short01' },
  { id: 'man-jacket', sex: 'male', race: 'asian', age: 0.1, weight: 0, tall: 1.76, skin: 'young_asian_male', clothes: ['male_casualsuit05', 'shoes06'], hair: 'short04' },
  { id: 'man-stout', sex: 'male', race: 'caucasian', age: 0.55, weight: 0.75, tall: 1.78, skin: 'middleage_caucasian_male', clothes: ['male_casualsuit06', 'shoes04'], hair: 'short01' },
  { id: 'woman-jeans', sex: 'female', race: 'caucasian', age: 0, weight: 0, tall: 1.70, skin: 'young_caucasian_female', clothes: ['female_casualsuit01', 'shoes05'], hair: 'long01' },
  { id: 'woman-skirt', sex: 'female', race: 'african', age: 0.1, weight: 0.1, tall: 1.73, skin: 'young_african_female', clothes: ['female_elegantsuit01', 'shoes03'], hair: 'braid01' },
  { id: 'woman-shorts', sex: 'female', race: 'asian', age: 0, weight: -0.2, tall: 1.63, skin: 'young_asian_female', clothes: ['female_casualsuit02', 'shoes06'], hair: 'bob01' },
  { id: 'woman-old', sex: 'female', race: 'caucasian', age: 1, weight: 0.4, tall: 1.60, skin: 'old_caucasian_female', clothes: ['female_elegantsuit01', 'shoes04'], hair: 'bob02' },
  { id: 'woman-pony', sex: 'female', race: 'caucasian', age: 0.5, weight: 0.35, tall: 1.67, skin: 'middleage_caucasian_female', clothes: ['female_casualsuit01', 'shoes01'], hair: 'ponytail01' },
  { id: 'man-lean', sex: 'male', race: 'caucasian', age: 0.05, weight: -0.45, tall: 1.86, skin: 'young_caucasian_male2', clothes: ['male_casualsuit02', 'shoes06'], hair: 'short03' },
  { id: 'man-calm', sex: 'male', race: 'african', age: 0.6, weight: 0.35, tall: 1.77, skin: 'middleage_african_male', clothes: ['male_casualsuit01', 'shoes03'], hair: 'short01' },
  { id: 'man-elder', sex: 'male', race: 'asian', age: 0.95, weight: 0, tall: 1.68, skin: 'old_asian_male', clothes: ['male_casualsuit06', 'shoes02', 'fedora_cocked'], hair: 'short02' },
  { id: 'woman-afro', sex: 'female', race: 'african', age: 0.1, weight: 0.25, tall: 1.69, skin: 'young_african_female', clothes: ['female_casualsuit01', 'shoes06'], hair: 'afro01' },
  { id: 'woman-office', sex: 'female', race: 'asian', age: 0.5, weight: 0, tall: 1.62, skin: 'middleage_asian_female', clothes: ['female_elegantsuit01', 'shoes01'], hair: 'bob01' },
  { id: 'woman-short', sex: 'female', race: 'caucasian', age: 0.35, weight: 0.65, tall: 1.66, skin: 'young_caucasian_female2', clothes: ['female_casualsuit01', 'shoes04'], hair: 'short04' },
  { id: 'suit', sex: 'male', race: 'caucasian', age: 0.1, weight: 0, tall: 1.83, skin: 'young_caucasian_male2', clothes: ['male_elegantsuit01', 'shoes03'], hair: 'short04' },
  { id: 'bride', sex: 'female', race: 'caucasian', age: 0.05, weight: -0.1, tall: 1.69, skin: 'young_caucasian_female2', clothes: ['female_elegantsuit01', 'shoes04'], hair: 'long01' },
];
/** Triangles per level of detail. */
const LEVELS = [6500, 1700, 420];

// The texture cell of one person. Every part gets the piece of its picture that is really used.
const CELL = { width: 960, height: 640, columns: 3 };
const SLOT = { cloth: [0, 0, 640, 640], face: [640, 0, 320, 320], hair: [640, 320, 208, 208], shoes: [848, 320, 112, 112], hat: [848, 432, 112, 112], skin: [848, 544, 112, 96], eyes: [640, 528, 48, 48], brows: [640, 580, 160, 56] };
const PART = { skin: 0, face: 0, cloth: 1, trousers: 2, hair: 3, shoes: 4, hat: 5, eyes: 6, brows: 7 };

const BONES = ['pelvis', 'spine', 'chest', 'neck', 'head', 'clavicle.L', 'upperarm.L', 'forearm.L', 'hand.L', 'clavicle.R', 'upperarm.R', 'forearm.R', 'hand.R', 'thigh.L', 'shin.L', 'foot.L', 'thigh.R', 'shin.R', 'foot.R'];
const JOINTS = { pelvis: 'root', spine: 'spine05', chest: 'spine02', neck: 'neck01', head: 'head', clavicle: 'clavicle', upperarm: 'upperarm01', forearm: 'lowerarm01', hand: 'wrist', thigh: 'upperleg01', shin: 'lowerleg01', foot: 'foot' };
/** Which of our bones carries a bone of the full skeleton. */
function carrier(name, bones) {
  for (let b = name; b; b = bones[b].parent) {
    const side = b.match(/\.[LR]$/)?.[0] ?? '', stem = b.replace(/\.[LR]$/, '');
    const found = stem === 'root' || stem === 'pelvis' ? 'pelvis' : /^spine0[45]$/.test(stem) ? 'spine' : /^spine0[123]$|^breast$/.test(stem) ? 'chest' : /^neck/.test(stem) ? 'neck' : stem === 'head' ? 'head'
      : /^(clavicle|shoulder01)$/.test(stem) ? `clavicle${side}` : /^upperarm/.test(stem) ? `upperarm${side}` : /^lowerarm/.test(stem) ? `forearm${side}` : stem === 'wrist' ? `hand${side}`
      : /^upperleg/.test(stem) ? `thigh${side}` : /^lowerleg/.test(stem) ? `shin${side}` : stem === 'foot' ? `foot${side}` : null;
    if (found) return BONES.indexOf(found);
  }
  return 0;
}

function readObj(file) {
  const points = [], uvs = [], faces = []; let group = '';
  for (const line of text(file).split('\n')) {
    const w = line.trim().split(/\s+/);
    if (w[0] === 'v') points.push(+w[1], +w[2], +w[3]);
    else if (w[0] === 'vt') uvs.push([+w[1], +w[2]]);
    else if (w[0] === 'g') group = w[1];
    else if (w[0] === 'f') faces.push({ group, corners: w.slice(1).map((c) => c.split('/').map((n) => n - 1)) });
  }
  return { points, uvs, faces };
}
const base = readObj(`${DATA}/3dobjs/base.obj`), rig = JSON.parse(text(`${DATA}/rigs/default.mhskel`)), weights = JSON.parse(text(`${DATA}/rigs/default_weights.mhw`)).weights;
const bodyWeights = Array.from({ length: base.points.length / 3 }, () => new Map());
for (const [bone, list] of Object.entries(weights)) { const to = carrier(bone, rig.bones); for (const [v, w] of list) bodyWeights[v].set(to, (bodyWeights[v].get(to) ?? 0) + w); }

function addTarget(points, name, amount) {
  if (!amount) return;
  for (const line of text(`${DATA}/targets/macrodetails/${name}.target`).split('\n')) {
    if (!line || line[0] === '#') continue;
    const [v, x, y, z] = line.trim().split(/\s+/).map(Number);
    points[v * 3] += x * amount; points[v * 3 + 1] += y * amount; points[v * 3 + 2] += z * amount;
  }
}
function shapeBody(p) {
  const points = [...base.points];
  for (const [age, a] of [['young', 1 - p.age], ['old', p.age]]) {
    addTarget(points, `${p.race}-${p.sex}-${age}`, a);
    addTarget(points, `universal-${p.sex}-${age}-averagemuscle-averageweight`, a * (1 - Math.abs(p.weight)));
    addTarget(points, `universal-${p.sex}-${age}-averagemuscle-${p.weight > 0 ? 'max' : 'min'}weight`, a * Math.abs(p.weight));
  }
  return points;
}

/** Reads a garment and drapes it over the body: every vertex hangs on three body vertices. */
function wear(folder, name, body) {
  const file = assetFile(folder, name, '.mhclo'), lines = text(file).split('\n'), scale = [1, 1, 1], hung = [], hidden = new Set();
  let mode = '', mesh = '', picture = '';
  for (const line of lines) {
    const w = line.trim().split(/\s+/);
    if (!w[0] || w[0][0] === '#') continue;
    if (w[0] === 'obj_file') mesh = w[1];
    const axis = ['x_scale', 'y_scale', 'z_scale'].indexOf(w[0]);
    if (axis >= 0) scale[axis] = Math.abs(body[w[1] * 3 + axis] - body[w[2] * 3 + axis]) / +w[3];
    else if (w[0] === 'material') picture = w[1];
    else if (w[0] === 'verts') mode = 'verts';
    else if (w[0] === 'delete_verts') mode = 'delete';
    else if (mode === 'verts' && /^\d/.test(w[0])) hung.push(w.length === 1 ? [[+w[0], 0, 0], [1, 0, 0], [0, 0, 0]] : [w.slice(0, 3).map(Number), w.slice(3, 6).map(Number), w.slice(6, 9).map(Number)]);
    else if (mode === 'delete') { const all = line.match(/\d+(\s*-\s*\d+)?/g) ?? []; for (const range of all) { const [a, b] = range.split('-').map(Number); for (let v = a; v <= (b ?? a); v++) hidden.add(v); } }

  }
  const obj = readObj(`${folder}/${name}/${mesh}`), points = [], bones = [];
  for (const [v, w, d] of hung) {
    for (let k = 0; k < 3; k++) points.push(body[v[0] * 3 + k] * w[0] + body[v[1] * 3 + k] * w[1] + body[v[2] * 3 + k] * w[2] + d[k] * scale[k]);
    const sum = new Map();
    v.forEach((vertex, i) => { for (const [bone, x] of bodyWeights[vertex]) sum.set(bone, (sum.get(bone) ?? 0) + x * Math.max(0, w[i])); });
    bones.push(sum);
  }
  const material = picture ? text(`${folder}/${name}/${picture}`) : '', diffuse = material.match(/diffuseTexture\s+(\S+)/)?.[1], ao = material.match(/aomapTexture\s+(\S+)/)?.[1];
  return { points, bones, uvs: obj.uvs, faces: obj.faces, hidden, picture: `${folder}/${name}/${diffuse}`, shade: ao ? `${folder}/${name}/${ao}` : null };
}
function assetFile(folder, name, end) { return `${folder}/${name}/${name}${end}`; }

/** Splits faces into the pieces that hang together, so a shirt and trousers can be told apart. */
function shells(faces, points) {
  const parent = new Map(), find = (v) => { let r = v; while (parent.get(r) !== r) r = parent.get(r); parent.set(v, r); return r; };
  for (const f of faces) { for (const [v] of f.corners) if (!parent.has(v)) parent.set(v, v); for (const [v] of f.corners) parent.set(find(v), find(f.corners[0][0])); }
  const height = new Map();
  for (const v of parent.keys()) { const r = find(v), h = height.get(r) ?? [Infinity, -Infinity]; h[0] = Math.min(h[0], points[v * 3 + 1]); h[1] = Math.max(h[1], points[v * 3 + 1]); height.set(r, h); }
  return (v) => height.get(find(v));
}

const people = [], recipe = [], chunks = []; let offset = 0;
const store = (array) => { const pad = (4 - (offset % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); offset += pad; } const at = offset; chunks.push(Buffer.from(array.buffer, array.byteOffset, array.byteLength)); offset += array.byteLength; return at; };

CAST.forEach((p, index) => {
  const body = shapeBody(p), A = `${SOURCE}/assets`;
  const garments = [...p.clothes.map((name) => ({ name, slot: /^shoes/.test(name) ? 'shoes' : /^fedora/.test(name) ? 'hat' : 'cloth', ...wear(`${A}/clothes`, name, body) })),
    { name: p.hair, slot: 'hair', ...wear(`${A}/hair`, p.hair, body) }, { name: 'brows', slot: 'brows', ...wear(`${A}/eyebrows`, 'eyebrow001', body) }, { name: 'eyes', slot: 'eyes', ...wear(`${A}/eyes`, 'low-poly', body) }];
  garments.find((g) => g.slot === 'eyes').picture = `${A}/eyes/materials/${p.race === 'caucasian' && index % 2 ? 'blue' : 'brown'}_eye.png`;
  const hidden = new Set(garments.flatMap((g) => [...g.hidden]));
  const skin = { slot: 'skin', points: body, bones: bodyWeights, uvs: base.uvs, faces: base.faces.filter((f) => f.group === 'body' && !f.corners.every(([v]) => hidden.has(v))) };
  skin.picture = `${A}/skins/${p.skin}/${text(`${A}/skins/${p.skin}/${p.skin}.mhmat`).match(/diffuseTexture\s+(\S+)/)[1]}`;

  // The face gets most of the picture, arms and legs share a small piece.
  const neckLine = rig.joints[rig.bones.neck01.head].reduce((sum, v) => sum + body[v * 3 + 1], 0) / rig.joints[rig.bones.neck01.head].length;
  const isFace = (f) => f.corners.every(([v, t]) => body[v * 3 + 1] > neckLine - 0.2 && base.uvs[t][0] > 0.6 && Math.abs(base.uvs[t][1] - 0.52) < 0.36), face = { ...skin, slot: 'face', faces: skin.faces.filter(isFace) };
  skin.faces = skin.faces.filter((f) => !isFace(f));

  const points = [], bones = [], uvs = [], parts = [], triangles = [], cell = [(index % CELL.columns) * CELL.width, Math.floor(index / CELL.columns) * CELL.height];
  for (const g of [skin, face, ...garments]) {
    // Crop the picture to the part that is used.
    const used = new Set(g.faces.flatMap((f) => f.corners.map((c) => c[1]))), us = [...used].map((i) => g.uvs[i][0]), vs = [...used].map((i) => g.uvs[i][1]);
    const u0 = Math.max(0, Math.min(...us) - 0.004), u1 = Math.min(1, Math.max(...us) + 0.004), v0 = Math.max(0, Math.min(...vs) - 0.004), v1 = Math.min(1, Math.max(...vs) + 0.004), [sx, sy, sw, sh] = SLOT[g.slot], pad = 2;
    recipe.push({ person: p.id, slot: g.slot, name: g.name ?? p.skin, picture: g.picture.slice(SOURCE.length + 1), shade: g.shade?.slice(SOURCE.length + 1) ?? null, from: [u0, 1 - v1, u1 - u0, v1 - v0], to: [cell[0] + sx + pad, cell[1] + sy + pad, sw - 2 * pad, sh - 2 * pad] });
    const start = g.slot === 'face' ? 0 : points.length / 3, uvStart = uvs.length, shell = shells(g.faces, g.points);
    if (g.slot !== 'face') { for (const v of g.points) points.push(v); bones.push(...g.bones); } // the face shares the points of the skin
    for (const [u, v] of g.uvs) uvs.push([(cell[0] + sx + pad + ((u - u0) / (u1 - u0)) * (sw - 2 * pad)), (cell[1] + sy + pad + ((v1 - v) / (v1 - v0)) * (sh - 2 * pad))]);
    for (const f of g.faces) {
      let part = PART[g.slot];
      if (g.slot === 'cloth') { const [, high] = shell(f.corners[0][0]); if (high < 2.4) part = PART.trousers; }
      const c = f.corners.map(([v, t]) => [v + start, t + uvStart]);
      for (const v of c) parts[v[0]] = part;
      triangles.push([c[0], c[1], c[2]]);
      if (c.length === 4) triangles.push([c[0], c[2], c[3]]);
    }
  }
  // MakeHuman works in decimetres and looks along +z; the game uses metres and looks along -z.
  let low = Infinity, top = -Infinity;
  for (const t of triangles) for (const [v] of t) { low = Math.min(low, points[v * 3 + 1]); if (parts[v] === PART.face) top = Math.max(top, points[v * 3 + 1]); }
  const size = p.tall / (top - low);
  const turn = (a) => { for (let i = 0; i < a.length; i += 3) { a[i] *= -size; a[i + 1] = (a[i + 1] - low) * size; a[i + 2] *= -size; } return a; };
  turn(points);
  const joint = (bone) => {
    const [stem, side] = bone.split('.'), full = JOINTS[stem] + (side ? `.${side}` : ''), list = rig.joints[rig.bones[full].head], sum = [0, 0, 0];
    for (const v of list) for (let k = 0; k < 3; k++) sum[k] += points[v * 3 + k] / list.length; // body vertices come first
    return sum.map((x) => Math.round(x * 1e4) / 1e4);
  };
  const normals = new Float64Array(points.length);
  for (const t of triangles) {
    const [a, b, c] = t.map(([v]) => v * 3), u = [0, 1, 2].map((k) => points[b + k] - points[a + k]), w = [0, 1, 2].map((k) => points[c + k] - points[a + k]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) normals[v + k] += n[k];
  }
  const neck = joint('neck')[1], drop = [[], [PART.brows], [PART.brows, PART.eyes]];
  const important = (v) => (parts[v] === PART.skin && points[v * 3 + 1] > neck ? 6 : parts[v] === PART.skin ? 0.35 : parts[v] === PART.shoes ? 0.5 : 1); // faces matter, fingers do not
  let current = triangles;
  const levels = LEVELS.map((target, level) => {
    current = simplify(points, current.filter((t) => !drop[level].includes(parts[t[0][0]])), target, important);
    const index = new Map(), order = [], indices = [];
    for (const t of current) for (const [v, t2] of t) { const key = v * 1e6 + t2; if (!index.has(key)) { index.set(key, order.length); order.push([v, t2]); } indices.push(index.get(key)); }
    const n = order.length, position = new Uint16Array(n * 3), normal = new Int8Array(n * 4), uv = new Uint16Array(n * 2), bone = new Uint8Array(n * 4), weight = new Uint8Array(n * 4);
    const W = CELL.width * CELL.columns, H = CELL.height * Math.ceil(CAST.length / CELL.columns);
    order.forEach(([v, t], i) => {
      for (let k = 0; k < 3; k++) position[i * 3 + k] = Math.round(((points[v * 3 + k] + (k === 1 ? 0 : 1.2)) / 2.4) * 65535);
      const l = Math.hypot(normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2]) || 1;
      for (let k = 0; k < 3; k++) normal[i * 4 + k] = Math.round((normals[v * 3 + k] / l) * 127);
      normal[i * 4 + 3] = parts[v];
      uv[i * 2] = Math.round((uvs[t][0] / W) * 65535); uv[i * 2 + 1] = Math.round((uvs[t][1] / H) * 65535);
      const best = [...bones[v]].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = best.reduce((s, b) => s + b[1], 0) || 1;
      if (!best.length) best.push([4, 1]);
      let rest = 255;
      best.forEach(([b, w], k) => { bone[i * 4 + k] = b; const q = Math.round((w / sum) * 255); weight[i * 4 + k] = q; rest -= q; });
      weight[i * 4] += rest;
    });
    return { vertices: n, indices: indices.length, position: store(position), normal: store(normal), uv: store(uv), bone: store(bone), weight: store(weight), index: store(Uint16Array.from(indices)) };
  });
  let high = 0;
  for (const t of triangles) for (const [v] of t) high = Math.max(high, points[v * 3 + 1]);
  people.push({ id: p.id, sex: p.sex, tall: Math.round(high * 100) / 100, joints: BONES.map(joint), levels });
  console.log(p.id, `${high.toFixed(2)} m`, `${triangles.length} ->`, levels.map((l) => `${l.indices / 3}/${l.vertices}`).join(' '));
});
const header = Buffer.from(JSON.stringify({ bones: BONES, people }));
const padded = Buffer.concat([header, Buffer.alloc((4 - (header.length % 4)) % 4, 32)]);
writeFileSync(new URL('people.bin', OUT), Buffer.concat([Buffer.from(Uint32Array.of(padded.length).buffer), padded, ...chunks]));
writeFileSync(`${RECIPE}/people.json`, JSON.stringify({ width: CELL.width * CELL.columns, height: CELL.height * Math.ceil(CAST.length / CELL.columns), recipe }));
console.log(`people.bin: ${((offset + padded.length) / 1e6).toFixed(1)} MB`);
