import * as THREE from 'three';
import { cityLight, worldPosition } from './light.ts';
import type { Piece } from './survey.ts';

/** A melted tree: the box it fills. Everything photographed inside goes, leaves grow on its old surface. */
export interface Thicket { x: [number, number]; z: [number, number]; from: number }
/** The bushes on the bank north of Charles Bridge. */
export const THICKETS: Record<string, Thicket[]> = { bridge: [{ x: [-25, -11.8], z: [-3, 11.6], from: 1.7 }], square: [] };
export const inThicket = (t: Thicket, x: number, z: number) => x > t.x[0] && x < t.x[1] && z > t.z[0] && z < t.z[1];

/** Four little sprays of leaves, drawn once. */
function sprays(random: () => number): THREE.CanvasTexture {
  const SIDE = 512, canvas = document.createElement('canvas'), pen = canvas.getContext('2d')!; canvas.width = canvas.height = SIDE;
  for (let k = 0; k < 4; k++) {
    const cx = (k % 2 + 0.5) * SIDE / 2, cy = (Math.floor(k / 2) + 0.5) * SIDE / 2;
    for (let i = 0; i < 70; i++) {
      const a = random() * Math.PI * 2, r = Math.sqrt(random()) * 96, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r, l = 19 + random() * 15, turn = a + (random() - 0.5) * 2, v = Math.round(150 + random() * 105);
      pen.save(); pen.translate(x, y); pen.rotate(turn); pen.fillStyle = `rgb(${v},${v},${v})`;
      pen.beginPath(); pen.moveTo(-l, 0); pen.quadraticCurveTo(-l * 0.1, -l * 0.62, l, 0); pen.quadraticCurveTo(-l * 0.1, l * 0.62, -l, 0); pen.fill();
      pen.strokeStyle = `rgba(40,40,40,0.35)`; pen.lineWidth = 1.5; pen.beginPath(); pen.moveTo(-l, 0); pen.lineTo(l, 0); pen.stroke(); pen.restore();
    }
  }
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
  return texture;
}

export function buildThickets(pieces: Piece[], thickets: Thicket[]): THREE.Mesh[] {
  if (!thickets.length) return [];
  let state = 5; const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
  const leaf = { position: [] as number[], normal: [] as number[], uv: [] as number[], color: [] as number[] }, core = { position: [] as number[], normal: [] as number[], uv: [] as number[], color: [] as number[] };
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), p = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), out = new THREE.Vector3();
  let finest = Infinity;
  const inside = (piece: Piece) => thickets.some((t) => piece.x + piece.reach > t.x[0] && piece.x - piece.reach < t.x[1] && piece.z + piece.reach > t.z[0] && piece.z - piece.reach < t.z[1]);
  for (const piece of pieces) if (inside(piece)) finest = Math.min(finest, piece.reach);
  for (const { position, index, uv, x, y, z, reach, picture } of pieces.filter(inside)) {
    if (reach > finest * 2.6) continue; // a coarse stand-in for tiles that are here as well
    for (let t = 0; t < index.length; t += 3) {
      [a, b, c].forEach((v, k) => v.set(position[index[t + k] * 3] + x, position[index[t + k] * 3 + 1] + y, position[index[t + k] * 3 + 2] + z));
      p.copy(a).add(b).add(c).divideScalar(3);
      const home = thickets.find((q) => inThicket(q, p.x, p.z) && p.y > q.from);
      if (!home) continue;
      n.crossVectors(right.copy(b).sub(a), up.copy(c).sub(a)); const area = n.length() / 2;
      if (area < 1e-4) continue;
      n.normalize();
      // Leaves are lit as part of a round crown, not one by one.
      out.set(p.x - (home.x[0] + home.x[1]) / 2, (p.y - home.from) * 0.35, p.z - (home.z[0] + home.z[1]) / 2).normalize().add(n).normalize();
      for (const v of [a, b, c]) { core.position.push(v.x - n.x * 0.75, v.y - n.y * 0.75, v.z - n.z * 0.75); core.normal.push(out.x, out.y, out.z); core.uv.push(0.25, 0.75); core.color.push(0.012, 0.016, 0.007); }
      const i = index[t] * 2, k = (Math.min(picture.height - 1, Math.floor(uv[i + 1] * picture.height)) * picture.width + Math.min(picture.width - 1, Math.floor(uv[i] * picture.width))) * picture.step, light = Math.max(picture.data[k], picture.data[k + 1], picture.data[k + 2]) / 255;
      for (let want = area * 3.2; want > 0; want--) {
        if (random() > want) break;
        let u = random(), v = random(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
        const q = p.copy(a).addScaledVector(right.copy(b).sub(a), u).addScaledVector(up.copy(c).sub(a), v).addScaledVector(n, random() * 0.75 - 0.5), size = 0.45 + random() * 0.4;
        right.set(random() - 0.5, random() - 0.5, random() - 0.5).addScaledVector(n, 0.35); right.crossVectors(right, n).normalize();
        up.crossVectors(n, right).addScaledVector(n, (random() - 0.5) * 1.6).normalize();
        const s = Math.floor(random() * 4), u0 = (s % 2) / 2, v0 = Math.floor(s / 2) / 2, tone = (0.65 + 0.7 * random()) * (0.75 + 0.5 * light), yellow = random();
        for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
          leaf.position.push(q.x + (right.x * i + up.x * j) * size, q.y + (right.y * i + up.y * j) * size, q.z + (right.z * i + up.z * j) * size);
          leaf.normal.push(out.x, out.y, out.z); leaf.uv.push(u0 + (i + 1) / 4, v0 + (j + 1) / 4); leaf.color.push((0.075 + 0.05 * yellow) * tone, (0.115 + 0.03 * yellow) * tone, 0.030 * tone);
        }
      }
    }
  }
  const mesh = (from: typeof leaf, map: THREE.Texture | null) => {
    const g = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 3]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(from[name], size));
    const material = new THREE.MeshStandardMaterial({ map, alphaTest: map ? 0.4 : 0, vertexColors: true, roughness: 0.75, metalness: 0, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      worldPosition(shader);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
        // The back of a leaf is as bright as its front.
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(vNormal);');
      cityLight(shader, '0.85');
    };
    material.customProgramCacheKey = () => `hybrid-leaves-${Boolean(map)}`;
    const made = new THREE.Mesh(g, material); made.castShadow = made.receiveShadow = true;
    return made;
  };
  return leaf.position.length ? [mesh(leaf, sprays(random)), mesh(core, null)] : [];
}
