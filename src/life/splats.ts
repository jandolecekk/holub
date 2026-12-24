import * as THREE from 'three';
import type { Contact } from './ballistics.ts';
import { ball, standing } from './shapes.ts';

const DECALS = 260, DOLLOPS = 60, DROPS = 220, STAINS = 4;

interface Carrier { x: number; y: number; z: number; yaw: number }
interface Decal { matrix: THREE.Matrix4; size: number; age: number; carrier: Carrier | null }
interface Drop { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; size: number; floor: number }

/** Everything white: stains that stay, lumps on statues, flying drops and confetti. */
export class Splats {
  readonly group = new THREE.Group();
  private readonly decals: Decal[] = []; private nextDecal = 0;
  private readonly stains: THREE.InstancedMesh; private readonly dollops: THREE.InstancedMesh; private nextDollop = 0;
  private readonly drops: Drop[] = []; private readonly dropMesh: THREE.InstancedMesh; private nextDrop = 0;
  private readonly color = new THREE.Color(); private flying = false;

  constructor() {
    const plane = new THREE.PlaneGeometry(1, 1), stain = new THREE.InstancedBufferAttribute(new Float32Array(DECALS), 1);
    for (let i = 0; i < DECALS; i++) stain.array[i] = i % STAINS;
    plane.setAttribute('stain', stain);
    const material = new THREE.MeshStandardMaterial({ map: stainTexture(), transparent: true, depthWrite: false, roughness: 0.35, emissive: 0x3a3a34, emissiveIntensity: 0.6, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float stain;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv = vec2((uv.x + stain) / ${STAINS.toFixed(1)}, uv.y);`);
    };
    this.stains = new THREE.InstancedMesh(plane, material, DECALS);
    this.stains.receiveShadow = true; this.stains.renderOrder = 2;
    this.dollops = new THREE.InstancedMesh(ball(0.2, 0, 0, 0, 9).scale(1.1, 0.6, 1.1), new THREE.MeshStandardMaterial({ color: 0xf1efe2, roughness: 0.3 }), DOLLOPS);
    this.dropMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 0.4 }), DROPS);
    for (let i = 0; i < DROPS; i++) this.dropMesh.setColorAt(i, this.color.set(0xffffff));
    for (const mesh of [this.stains, this.dollops, this.dropMesh]) { mesh.count = 0; mesh.frustumCulled = false; this.group.add(mesh); }
  }

  /** `carrier` is a moving thing the stain rides on, such as a tram. */
  stain(c: Contact, size: number, carrier: Carrier | null = null) {
    const normal = new THREE.Vector3(c.nx, c.ny, c.nz), turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    // Walls get drips pointing down, everything else a random turn.
    const wall = Math.abs(c.ny) < 0.5;
    if (wall) turn.setFromRotationMatrix(new THREE.Matrix4().lookAt(normal, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)));
    else turn.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.random() * 6.28));
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3(c.x, c.y, c.z).addScaledVector(normal, 0.03), turn, new THREE.Vector3(1, wall ? 1.5 : 1, 1));
    if (carrier) matrix.premultiply(standing(carrier.x, carrier.y, carrier.z, carrier.yaw).clone().invert());
    this.decals[this.nextDecal] = { matrix, size, age: 0, carrier };
    this.nextDecal = (this.nextDecal + 1) % DECALS;
  }

  dollop(x: number, y: number, z: number, scale = 1) {
    this.dollops.setMatrixAt(this.nextDollop, standing(x, y, z, Math.random() * 6, 0, 0, scale));
    this.nextDollop = (this.nextDollop + 1) % DOLLOPS;
    this.dollops.count = Math.max(this.dollops.count, this.nextDollop || DOLLOPS);
    this.dollops.instanceMatrix.needsUpdate = true;
  }

  burst(c: Contact, count: number, palette: number[] = [0xf6f4ea, 0xf6f4ea, 0xffffff, 0x6d7350], power = 1) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * 6.28, out = (0.8 + Math.random() * 2.6) * power;
      this.drops[this.nextDrop] = {
        x: c.x + c.nx * 0.1, y: c.y + c.ny * 0.1 + 0.05, z: c.z + c.nz * 0.1, vx: Math.cos(a) * out + c.nx * 2, vy: (1.5 + Math.random() * 3) * power * (c.ny > 0.3 ? 1 : 0.4), vz: Math.sin(a) * out + c.nz * 2,
        life: 1.1 * power, size: 0.018 + Math.random() * 0.04, floor: c.ny > 0.3 ? c.y : c.y - 6,
      };
      this.dropMesh.setColorAt(this.nextDrop, this.color.set(palette[i % palette.length]));
      this.nextDrop = (this.nextDrop + 1) % DROPS;
    }
    this.dropMesh.instanceColor!.needsUpdate = true;
    this.flying = true;
  }

  update(dt: number) {
    let changed = false;
    const matrix = new THREE.Matrix4(), scale = new THREE.Vector3();
    this.decals.forEach((d, i) => {
      if (d.age > 0.5 && !d.carrier) return;
      changed = true; d.age += dt;
      const t = Math.min(1, d.age / 0.16), size = d.size * (t < 1 ? t * 1.25 : 1 + 0.25 * Math.max(0, 1 - (d.age - 0.16) * 6));
      if (d.carrier) matrix.copy(standing(d.carrier.x, d.carrier.y, d.carrier.z, d.carrier.yaw)).multiply(d.matrix); else matrix.copy(d.matrix);
      this.stains.setMatrixAt(i, matrix.scale(scale.setScalar(size)));
    });
    this.stains.count = this.decals.length;
    if (changed) this.stains.instanceMatrix.needsUpdate = true;

    if (!this.flying) return;
    this.flying = false;
    this.drops.forEach((d, i) => {
      if (d.life > 0) {
        this.flying = true; d.life -= dt;
        if (d.y > d.floor + 0.02) { d.vy -= 9.81 * dt; d.x += d.vx * dt; d.y = Math.max(d.floor + 0.01, d.y + d.vy * dt); d.z += d.vz * dt; }
      }
      this.dropMesh.setMatrixAt(i, standing(d.x, d.y, d.z, 0, 0, 0, Math.max(0, Math.min(1, d.life * 4)) * d.size));
    });
    this.dropMesh.count = this.drops.length;
    this.dropMesh.instanceMatrix.needsUpdate = true;
  }
}

/** Four hand-shaped stains side by side: white with a dark heart, drips downwards. */
function stainTexture(): THREE.Texture {
  const size = 128, canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
  canvas.width = size * STAINS; canvas.height = size;
  for (let s = 0; s < STAINS; s++) {
    ctx.save(); ctx.translate(size * (s + 0.5), size * 0.45);
    ctx.fillStyle = '#f5f3e8';
    const arms = 9 + s;
    ctx.beginPath();
    for (let i = 0; i <= arms * 8; i++) {
      const a = (i / (arms * 8)) * Math.PI * 2, wave = Math.cos(a * arms + s) * 0.5 + 0.5;
      const r = 24 + wave ** 3 * (9 + ((s * 5 + Math.floor((a / 6.2832) * arms) * 7) % 13));
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.fill();
    for (let i = 0; i < 9; i++) { const a = i * 2.4 + s, r = 38 + ((i * 11 + s * 7) % 16); ctx.beginPath(); ctx.arc(Math.cos(a) * r, Math.sin(a) * r, 2 + (i % 4), 0, 7); ctx.fill(); }
    for (const x of [-12, 4, 15]) { ctx.beginPath(); ctx.roundRect(x - 3, 0, 6, 40 + ((x * 7 + s * 13 + 70) % 22), 3); ctx.fill(); }
    const heart = ctx.createRadialGradient(3, -3, 2, 3, -3, 17);
    heart.addColorStop(0, '#4d5238'); heart.addColorStop(0.55, '#7d8266'); heart.addColorStop(1, '#f5f3e800');
    ctx.fillStyle = heart; ctx.beginPath(); ctx.arc(3, -3, 17, 0, 7); ctx.fill();
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
  return texture;
}
