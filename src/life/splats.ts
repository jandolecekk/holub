import * as THREE from 'three';
import type { Contact } from './ballistics.ts';
import { ball, standing } from './shapes.ts';
import { drape, type Patch, type Skin } from './skin.ts';
import { FLAT_STAINS, STAINS, stainTextures } from './stain-texture.ts';

/** Room for the stains: each may cover this many corners of the city surface. */
const DECALS = 240, CORNERS = 450, RIDING = 40, DROPS = 260;

interface Carrier { x: number; y: number; z: number; yaw: number }
interface Drop { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; size: number; floor: number }

/** Everything white: stains that stay, flying drops and confetti. */
export class Splats {
  readonly group = new THREE.Group();
  /** Stains on the city, cut to the shape of whatever they hit. */
  private readonly laid: THREE.Mesh; private readonly at: THREE.BufferAttribute; private readonly look: THREE.BufferAttribute; private next = 0;
  /** Flat stains on things that move. */
  private readonly riding: { mesh: THREE.Mesh; carrier: Carrier; local: THREE.Matrix4 }[] = [];
  private readonly material: THREE.MeshStandardMaterial;
  private readonly time = { value: 0 };
  private readonly drops: Drop[] = []; private readonly dropMesh: THREE.InstancedMesh; private nextDrop = 0;
  private readonly color = new THREE.Color(); private flying = false;
  private readonly skin: Skin;

  constructor(skin: Skin) {
    this.skin = skin;
    const { map, normalMap } = stainTextures();
    this.material = new THREE.MeshStandardMaterial({ map, normalMap, transparent: true, depthWrite: false, roughness: 0.28, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: THREE.DoubleSide });
    this.material.onBeforeCompile = (shader) => {
      shader.uniforms.uNow = this.time;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 look; varying vec4 vLook;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLook = look;');
      // Spreads in a moment, then the runs creep down for a few seconds.
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNow; varying vec4 vLook; vec2 stainUv;')
        .replace('#include <map_fragment>', `
          float age = uNow - vLook.w, spread = 1.0 - 0.75 * exp(-age * 26.0);
          vec2 p = (vLook.xy - 0.5) / spread + 0.5;
          if (min(min(p.x, p.y), min(1.0 - p.x, 1.0 - p.y)) < 0.004) discard;
          stainUv = vec2((p.x + vLook.z) / ${STAINS.toFixed(1)}, p.y);
          vec2 slope = vec2(vLook.x / ${STAINS.toFixed(1)}, vLook.y);
          vec4 stain = textureGrad(map, stainUv, dFdx(slope), dFdy(slope));
          if (vLook.z > ${(FLAT_STAINS - 0.5).toFixed(1)}) stain.a *= smoothstep(0.0, 0.03, p.y - mix(0.5, -0.03, 1.0 - exp(-age * 0.7)));
          diffuseColor *= stain;
          if (diffuseColor.a < 0.02) discard;`)
        .replace('#include <normal_fragment_maps>', `
          vec3 dent = textureGrad(normalMap, stainUv, dFdx(slope), dFdy(slope)).xyz * 2.0 - 1.0;
          vec3 alongX = normalize(dFdx(vViewPosition) * dFdy(vLook.y) - dFdy(vViewPosition) * dFdx(vLook.y) + 1e-6), alongY = cross(normal, alongX);
          normal = normalize(normal + alongX * dent.x * 0.7 + alongY * dent.y * 0.7);`);
    };
    const geometry = new THREE.BufferGeometry(), count = DECALS * CORNERS;
    this.at = new THREE.BufferAttribute(new Float32Array(count * 3), 3); this.look = new THREE.BufferAttribute(new Float32Array(count * 4), 4);
    const normal = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    geometry.setAttribute('position', this.at); geometry.setAttribute('normal', normal); geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2)); geometry.setAttribute('look', this.look);
    geometry.setDrawRange(0, 0);
    this.laid = new THREE.Mesh(geometry, this.material);

    this.dropMesh = new THREE.InstancedMesh(ball(1, 0, 0, 0, 7), new THREE.MeshStandardMaterial({ roughness: 0.25 }), DROPS);
    for (let i = 0; i < DROPS; i++) this.dropMesh.setColorAt(i, this.color.set(0xffffff));
    this.dropMesh.count = 0;
    for (const mesh of [this.laid, this.dropMesh]) { mesh.frustumCulled = false; mesh.receiveShadow = true; this.group.add(mesh); }
    this.laid.renderOrder = 2;
  }

  /** Number of the newest stain on the city, to wipe it off later. */
  last = 0;
  wipe(stain: number) { for (let i = 0; i < CORNERS; i++) this.at.setXYZ(stain * CORNERS + i, 0, -99, 0); this.at.addUpdateRange(stain * CORNERS * 3, CORNERS * 3); this.at.needsUpdate = true; }

  /** Lays a stain over the visible surface. `path` is the way it was flying. Returns where it really landed. */
  lay(c: Contact, path: THREE.Vector3, size: number, patch: Patch | null = this.skin.patch(c, path, size)): Contact {
    const normal = patch?.normal ?? new THREE.Vector3(c.nx, c.ny, c.nz), point = patch?.point ?? new THREE.Vector3(c.x, c.y, c.z);
    const steep = normal.y < 0.86, up = steep ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0).applyAxisAngle(UP, Math.random() * 6.28);
    up.addScaledVector(normal, -up.dot(normal)).normalize();
    const wide = steep ? size * 1.35 : size;
    let corners = patch ? drape(patch, up, wide) : [];
    if (!corners.length) corners = flat(point, normal, up, wide);
    this.write(corners, normal, steep);
    return { ...c, x: point.x, y: point.y, z: point.z, nx: normal.x, ny: normal.y, nz: normal.z };
  }

  private write(corners: number[], normal: THREE.Vector3, runs: boolean) {
    const from = this.next * CORNERS, count = Math.min(CORNERS, corners.length / 5), kind = Math.floor(Math.random() * FLAT_STAINS) + (runs ? FLAT_STAINS : 0), normals = this.laid.geometry.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < CORNERS; i++) {
      const k = (i < count ? i : 0) * 5, to = from + i; // spare corners fold into one point
      this.at.setXYZ(to, corners[k], corners[k + 1], corners[k + 2]);
      normals.setXYZ(to, normal.x, normal.y, normal.z);
      this.look.setXYZW(to, corners[k + 3], corners[k + 4], kind, this.time.value);
    }
    for (const attribute of [this.at, normals, this.look]) { attribute.addUpdateRange(from * attribute.itemSize, CORNERS * attribute.itemSize); attribute.needsUpdate = true; }
    this.last = this.next;
    this.next = (this.next + 1) % DECALS;
    const { drawRange } = this.laid.geometry;
    this.laid.geometry.setDrawRange(0, Math.max(drawRange.count, from + CORNERS));
  }

  /** A stain that rides on something moving, such as a tram. */
  ride(c: Contact, size: number, carrier: Carrier) {
    const normal = new THREE.Vector3(c.nx, c.ny, c.nz), steep = c.ny < 0.86, up = steep ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    up.addScaledVector(normal, -up.dot(normal)).normalize();
    const corners = flat(new THREE.Vector3(c.x, c.y, c.z), normal, up, size), kind = Math.floor(Math.random() * FLAT_STAINS) + (steep ? FLAT_STAINS : 0), g = new THREE.BufferGeometry(), n = corners.length / 5;
    g.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: n }, (_, i) => corners.slice(i * 5, i * 5 + 3)).flat(), 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => normal.toArray()).flat(), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
    g.setAttribute('look', new THREE.Float32BufferAttribute(Array.from({ length: n }, (_, i) => [corners[i * 5 + 3], corners[i * 5 + 4], kind, this.time.value]).flat(), 4));
    const mesh = new THREE.Mesh(g, this.material);
    mesh.matrixAutoUpdate = false; mesh.renderOrder = 3; mesh.frustumCulled = false;
    this.group.add(mesh);
    this.riding.push({ mesh, carrier, local: standing(carrier.x, carrier.y, carrier.z, carrier.yaw).clone().invert() });
    if (this.riding.length > RIDING) { const old = this.riding.shift()!; this.group.remove(old.mesh); old.mesh.geometry.dispose(); }
  }

  burst(c: Contact, count: number, palette: number[] = [0xf1efe4, 0xf1efe4, 0xe6e4d6, 0x5f634a], power = 1) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * 6.28, out = (0.6 + Math.random() ** 2 * 3.2) * power;
      this.drops[this.nextDrop] = {
        x: c.x + c.nx * 0.05, y: c.y + c.ny * 0.05 + 0.03, z: c.z + c.nz * 0.05, vx: Math.cos(a) * out + c.nx * 1.6, vy: (0.8 + Math.random() * 2.6) * power * (c.ny > 0.3 ? 1 : 0.4), vz: Math.sin(a) * out + c.nz * 1.6,
        life: 0.9 * power, size: 0.008 + Math.random() ** 2 * 0.03, floor: c.ny > 0.3 ? c.y : c.y - 6,
      };
      this.dropMesh.setColorAt(this.nextDrop, this.color.set(palette[i % palette.length]));
      this.nextDrop = (this.nextDrop + 1) % DROPS;
    }
    this.dropMesh.instanceColor!.needsUpdate = true;
    this.flying = true;
  }

  update(dt: number) {
    this.time.value += dt;
    for (const { mesh, carrier, local } of this.riding) { mesh.matrix.copy(standing(carrier.x, carrier.y, carrier.z, carrier.yaw)).multiply(local); mesh.matrixWorldNeedsUpdate = true; }
    if (!this.flying) return;
    this.flying = false;
    this.drops.forEach((d, i) => {
      let long = 1;
      if (d.life > 0) {
        this.flying = true; d.life -= dt;
        if (d.y > d.floor + 0.02) { d.vy -= 9.81 * dt; d.x += d.vx * dt; d.y = Math.max(d.floor + 0.01, d.y + d.vy * dt); d.z += d.vz * dt; long = 1 + Math.hypot(d.vx, d.vy, d.vz) * 0.3; }
      }
      const size = Math.max(0, Math.min(1, d.life * 5)) * d.size;
      turn.setFromUnitVectors(UP, way.set(d.vx, d.vy, d.vz).normalize());
      this.dropMesh.setMatrixAt(i, matrix.compose(place.set(d.x, d.y, d.z), turn, scale.set(size, size * long, size)));
    });
    this.dropMesh.count = this.drops.length;
    this.dropMesh.instanceMatrix.needsUpdate = true;
  }
}

const UP = new THREE.Vector3(0, 1, 0), turn = new THREE.Quaternion(), way = new THREE.Vector3(), place = new THREE.Vector3(), scale = new THREE.Vector3(), matrix = new THREE.Matrix4();

/** A plain square, for when no surface was found. Same layout as `drape`. */
function flat(point: THREE.Vector3, normal: THREE.Vector3, up: THREE.Vector3, size: number): number[] {
  const right = new THREE.Vector3().crossVectors(up, normal).normalize(), h = size / 2, at = new THREE.Vector3();
  return [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].flatMap(([r, t]) => { at.copy(point).addScaledVector(right, r * h).addScaledVector(up, t * h).addScaledVector(normal, 0.02); return [at.x, at.y, at.z, r / 2 + 0.5, t / 2 + 0.5]; });
}
