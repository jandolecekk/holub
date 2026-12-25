import * as THREE from 'three';
import { HEADING, HOME } from './place.ts';

const LENGTH = 17, BLOCK = 2.6;
/** Seen from the side: a worn walking edge, a drip groove and two mouldings underneath. Metres outwards and up. */
const PROFILE: [number, number][] = [[-0.62, -0.9], [-0.62, 0], [0.5, 0], [0.56, -0.02], [0.6, -0.07], [0.6, -0.2], [0.55, -0.24], [0.5, -0.25], [0.47, -0.33], [0.36, -0.42], [0.3, -0.44], [0.3, -0.52], [0.16, -0.6], [0.1, -0.9]];

/**
 * A small stone cornice, made for close looks. The photographed city melts from this near, so the ledge
 * stands on its own in front of the bridge tower and runs out of the picture on both sides.
 */
export function buildLedge(): THREE.Group {
  const group = new THREE.Group(), stone = stoneTextures();
  const material = new THREE.MeshStandardMaterial({ map: stone.colour, bumpMap: stone.bump, bumpScale: 2.2, roughness: 0.94 });
  const shape = new THREE.Shape(PROFILE.map(([x, y]) => new THREE.Vector2(x, y)));
  for (let i = 0; i < Math.round(LENGTH / BLOCK); i++) {
    // Every block sits a little differently, as old stones do.
    const block = new THREE.ExtrudeGeometry(shape, { depth: BLOCK - 0.018, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, steps: 10 });
    wear(block, i);
    const mesh = new THREE.Mesh(block, material);
    // The extrusion runs along z; turn it so the profile points ahead and the length lies across the picture.
    mesh.position.set((i - LENGTH / BLOCK / 2 + 0.28) * BLOCK, wobble(i * 3.1) * 0.008, wobble(i * 7.7) * 0.012);
    mesh.rotation.y = Math.PI / 2;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  group.position.set(HOME.x, HOME.y, HOME.z);
  // A few degrees off square, so the edge leads the eye to the bridge.
  group.rotation.y = -HEADING + 0.1;
  return group;
}

/** A pile of old newspapers for the archive. */
export function buildPile(): THREE.Group {
  const group = new THREE.Group(), paper = new THREE.MeshStandardMaterial({ color: 0xb9b3a4, roughness: 1 }), face = new THREE.MeshStandardMaterial({ map: printed(), roughness: 1 });
  for (let i = 0; i < 7; i++) {
    const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.016, 0.46), [paper, paper, i === 6 ? face : paper, paper, paper, paper]);
    sheet.position.set(wobble(i) * 0.03, 0.008 + i * 0.0165, wobble(i + 9) * 0.03);
    sheet.rotation.y = wobble(i * 5) * 0.16;
    sheet.castShadow = sheet.receiveShadow = true;
    group.add(sheet);
  }
  return group;
}
export const PILE_HEIGHT = 0.12;

const wobble = (n: number) => { const s = Math.sin(n * 91.7 + 4.1) * 43758.5; return (s - Math.floor(s)) * 2 - 1; };

/** Rubs the edges down and lays the picture over the block in metres, so the grain has one size everywhere. */
function wear(geometry: THREE.BufferGeometry, seed: number) {
  const p = geometry.attributes.position, uv = geometry.attributes.uv, n = geometry.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), along = z + seed * BLOCK;
    if (x > 0.45 && y > -0.1) p.setX(i, x - Math.abs(Math.sin(along * 2.3) * Math.sin(along * 5.9 + 1)) * 0.035);
    if (Math.abs(n.getY(i)) > 0.6) uv.setXY(i, along / 4, x / 4 + 0.5); else uv.setXY(i, along / 4, y / 4);
  }
  geometry.computeVertexNormals();
}

function canvas(width: number, height: number) {
  const element = Object.assign(document.createElement('canvas'), { width, height });
  return { element, c: element.getContext('2d')! };
}

/** Sandstone: grain, soft stains, lichen, and streaks where pigeons have been sitting for centuries. */
function stoneTextures() {
  const SIZE = 1024, colour = canvas(SIZE, SIZE), bump = canvas(SIZE, SIZE);
  colour.c.fillStyle = '#a08d74'; colour.c.fillRect(0, 0, SIZE, SIZE);
  bump.c.fillStyle = '#808080'; bump.c.fillRect(0, 0, SIZE, SIZE);
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const blot = (c: CanvasRenderingContext2D, x: number, y: number, r: number, inner: string) => {
    // Drawn on the neighbouring tiles too, so the picture repeats without a seam.
    for (const dx of [-SIZE, 0, SIZE]) for (const dy of [-SIZE, 0, SIZE]) {
      if (x + dx < -r || x + dx > SIZE + r || y + dy < -r || y + dy > SIZE + r) continue;
      const g = c.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
      g.addColorStop(0, inner); g.addColorStop(1, inner.slice(0, 7) + '00');
      c.fillStyle = g; c.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
    }
  };
  for (let i = 0; i < 260; i++) blot(colour.c, random() * SIZE, random() * SIZE, 30 + random() * 130, ['#6b5a4730', '#c2ad8c30', '#4a413a28', '#8c7a6030'][i % 4]);
  for (let i = 0; i < 70; i++) blot(colour.c, random() * SIZE, random() * SIZE, 4 + random() * 15, ['#7d8262a0', '#c9c4a490', '#3b352f90'][i % 3]);
  for (let i = 0; i < 42000; i++) {
    const x = random() * SIZE, y = random() * SIZE, size = 0.6 + random() * 1.9, light = random() > 0.5;
    colour.c.fillStyle = light ? '#d8c5a424' : '#2e261f2c'; colour.c.fillRect(x, y, size, size);
    bump.c.fillStyle = light ? '#ffffff30' : '#00000038'; bump.c.fillRect(x, y, size, size);
  }
  for (let i = 0; i < 300; i++) blot(bump.c, random() * SIZE, random() * SIZE, 3 + random() * 12, '#00000070');
  for (let i = 0; i < 26; i++) {
    const x = random() * SIZE, y = random() * SIZE;
    for (let k = 0; k < 6; k++) blot(colour.c, x + (random() - 0.5) * 24, y + (random() - 0.5) * 18, 3 + random() * 9, '#e6e3d6b0');
  }
  const wrap = (element: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(element); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
  const map = wrap(colour.element); map.colorSpace = THREE.SRGBColorSpace;
  return { colour: map, bump: wrap(bump.element) };
}

function printed() {
  const { element, c } = canvas(256, 192);
  c.fillStyle = '#c9c4b6'; c.fillRect(0, 0, 256, 192);
  c.fillStyle = '#26222a'; c.font = '700 34px Didot, Georgia, serif'; c.fillText('Večerní vrkot', 14, 36, 228);
  c.fillRect(14, 44, 228, 2); c.fillRect(14, 54, 170, 12); c.fillStyle = '#6d6862'; c.fillRect(14, 76, 130, 84);
  for (let y = 76; y < 180; y += 7) c.fillRect(154, y, 60 + (y * 13) % 28, 2);
  const texture = new THREE.CanvasTexture(element); texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
