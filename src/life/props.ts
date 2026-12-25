import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { box, join, piece, tube } from './shapes.ts';
import { stainTextures, STAINS } from './stain-texture.ts';

export const PROPS = ['phone', 'umbrella', 'flag', 'sponge', 'splat', 'veil', 'contact'] as const;
export type Prop = (typeof PROPS)[number];
const ROOM: Record<Prop, number> = { phone: 90, umbrella: 90, flag: 12, sponge: 40, splat: 24, veil: 2, contact: 340 };

/** Things people carry or wear, placed by the crowd at the hand or the head. */
export class Props {
  readonly group = new THREE.Group();
  private readonly meshes: Record<Prop, THREE.InstancedMesh>;
  private readonly tint = new THREE.Color();

  constructor() {
    const painted = (roughness: number, side: THREE.Side = THREE.FrontSide) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness, side });
    const make = (prop: Prop, geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.InstancedMesh(geometry, material, ROOM[prop]);
      mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = prop !== 'splat' && prop !== 'contact'; mesh.receiveShadow = prop !== 'contact';
      this.group.add(mesh);
      return mesh;
    };
    // The origin of hand things is the palm; phones and sponges follow the fingers along -y.
    this.meshes = {
      phone: make('phone', join([piece(box(0.076, 0.155, 0.009, 0, -0.1, -0.03), 0x0b0c0e), piece(box(0.068, 0.143, 0.002, 0, -0.1, -0.0245), 0x3d4a5c)]), painted(0.2)),
      umbrella: make('umbrella', umbrellaGeometry(), painted(0.6, THREE.DoubleSide)),
      flag: make('flag', join([piece(tube(0.008, 0.01, 1.1, 0, 0.5, 0, 6), 0x2a2a2a), piece(new THREE.PlaneGeometry(0.24, 0.15, 6, 1).translate(0.12, 0.97, 0), 0x8c2f2a, ripple)]), painted(0.8, THREE.DoubleSide)),
      sponge: make('sponge', piece(box(0.12, 0.05, 0.08, 0, -0.12, -0.02), 0xb79a4a), painted(0.95)),
      splat: make('splat', capGeometry(), capMaterial()),
      veil: make('veil', new THREE.CylinderGeometry(0.11, 0.36, 1.15, 18, 6, true, -1.25, 2.5).translate(0, -0.47, 0.03), new THREE.MeshStandardMaterial({ color: 0xf4f1ea, transparent: true, opacity: 0.5, roughness: 0.9, side: THREE.DoubleSide, depthWrite: false })),
      // Dark ground between the feet. The sun's shadow map is too coarse for that, and without it people seem to float.
      contact: make('contact', new THREE.PlaneGeometry(1.15, 0.95).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: softSpot(), transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 })),
    };
    this.meshes.contact.renderOrder = 1;
    for (let i = 0; i < ROOM.umbrella; i++) this.meshes.umbrella.setColorAt(i, this.tint.set(0xffffff));
  }

  begin() { for (const prop of PROPS) this.meshes[prop].count = 0; }
  put(prop: Prop, matrix: THREE.Matrix4, color?: THREE.Color) {
    const mesh = this.meshes[prop];
    if (mesh.count >= ROOM[prop]) return;
    if (color) mesh.setColorAt(mesh.count, color);
    mesh.setMatrixAt(mesh.count++, matrix);
  }
  end() {
    for (const prop of PROPS) { const mesh = this.meshes[prop]; mesh.visible = mesh.count > 0; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; }
  }
}

function softSpot(): THREE.Texture {
  const size = 64, data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) { const d = Math.hypot((i % size) - 31.5, Math.floor(i / size) - 31.5) / 32, v = 255 * Math.max(0, 1 - d) ** 1.7; data.set([v, v, v, 255], i * 4); }
  const texture = new THREE.DataTexture(data, size, size);
  texture.magFilter = texture.minFilter = THREE.LinearFilter; texture.needsUpdate = true;
  return texture;
}

function ripple(g: THREE.BufferGeometry) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 16) * 0.025); g.computeVertexNormals(); }

/** Eight panels sagging between the ribs, as cloth does. */
function umbrellaGeometry(): THREE.BufferGeometry {
  const canopy = new THREE.CircleGeometry(1, 48, 0, Math.PI * 2), around = 48, rings = 7, positions: number[] = [], indices: number[] = [];
  canopy.dispose();
  for (let r = 0; r <= rings; r++) for (let k = 0; k < around; k++) {
    const a = (k / around) * Math.PI * 2, t = r / rings, sag = Math.abs(Math.sin(a * 4)) * t, radius = 0.52 * Math.sin(t * 1.45) * (1 - 0.07 * sag);
    positions.push(Math.cos(a) * radius, 0.9 - 0.26 * (1 - Math.cos(t * 1.45)) + sag * 0.012, Math.sin(a) * radius);
    if (r < rings) { const b = (k + 1) % around, i = r * around; indices.push(i + k, i + b, i + around + k, i + b, i + around + b, i + around + k); }
  }
  const cloth = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  cloth.setIndex(indices); cloth.computeVertexNormals();
  const ribs = Array.from({ length: 8 }, (_, i) => piece(tube(0.003, 0.003, 0.5, 0, 0, 0, 3).rotateZ(1.25).translate(0.25, 0.79, 0).rotateY((i / 8) * Math.PI * 2), 0x3a3a3a));
  return mergeGeometries([piece(cloth, 0xffffff), piece(tube(0.007, 0.007, 1, 0, 0.45, 0, 6), 0x2c2c2c), piece(tube(0.014, 0.014, 0.12, 0, -0.02, 0, 6), 0x15110d), ...ribs])!;
}

/** A shell over the crown of the head that the stain is painted on. */
function capGeometry(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, 1.75), p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), angle = Math.acos(Math.min(1, y)) / 1.75, flat = Math.hypot(x, z) || 1;
    // The stain seen from above, its rays running down the hair.
    uv.setXY(i, 0.5 + (x / flat) * angle * 0.46, 0.5 + (z / flat) * angle * 0.46);
    p.setXYZ(i, x * 0.098, y * 0.125, z * 0.118);
  }
  g.computeVertexNormals();
  return g;
}
function capMaterial() {
  const { map } = stainTextures(), material = new THREE.MeshStandardMaterial({ map, roughness: 0.3, alphaTest: 0.45, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => { shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv = vec2(uv.x / ${STAINS.toFixed(1)}, uv.y);`); };
  return material;
}
