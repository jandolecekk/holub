import * as THREE from 'three';
import { bakeBody, BONES, FRAMES, type Motion, type V3 } from './motions.ts';

interface Level { vertices: number; indices: number; position: number; normal: number; uv: number; bone: number; weight: number; index: number }
interface Body { id: string; sex: 'male' | 'female'; tall: number; joints: V3[]; levels: Level[] }

/** Bodies, clothes and hair by MakeHuman (CC0), put together by scripts/build-people.mjs. */
export interface Cast {
  bodies: Body[]; bin: ArrayBuffer; start: number; picture: THREE.Texture;
  /** Bone matrices, FRAMES x bones x 12 numbers per body. */
  poses: Float32Array; strides: Partial<Record<Motion, number>>[];
}

export async function loadCast(base: string): Promise<Cast> {
  const get = async (file: string) => { const r = await fetch(base + file); if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`); return r; };
  const [bin, picture] = await Promise.all([get('people.bin').then((r) => r.arrayBuffer()), new THREE.TextureLoader().loadAsync(`${base}people.webp`)]);
  picture.colorSpace = THREE.SRGBColorSpace; picture.flipY = false; picture.anisotropy = 8;
  return { ...readCast(bin), picture };
}
export function readCast(bin: ArrayBuffer): Omit<Cast, 'picture'> {
  const size = new Uint32Array(bin, 0, 1)[0], { bones, people } = JSON.parse(new TextDecoder().decode(new Uint8Array(bin, 4, size))) as { bones: string[]; people: Body[] };
  if (bones.join() !== BONES.join()) throw new Error('people.bin has other bones than motions.ts');
  const each = FRAMES * BONES.length * 12, poses = new Float32Array(each * people.length);
  return { bodies: people, bin, start: 4 + size, poses, strides: people.map((p, i) => bakeBody(p.joints, poses, i * each)) };
}

/** How cloth of each body takes a new colour: brightness of the cloth in the picture, and how much is dyed. */
const DYE: Record<string, { shirt: [number, number]; trousers: [number, number] }> = {
  'man-shirt': { shirt: [0.07, 0.85], trousers: [0.09, 0.7] }, 'man-tee': { shirt: [0.085, 1], trousers: [0.13, 0.75] }, 'man-hat': { shirt: [0.05, 0.6], trousers: [0.13, 0.8] },
  'man-jacket': { shirt: [0.03, 0.8], trousers: [0.13, 0.75] }, 'man-stout': { shirt: [0.72, 1], trousers: [0.13, 0.75] }, 'woman-jeans': { shirt: [0.085, 1], trousers: [0.13, 0.6] },
  'woman-skirt': { shirt: [0.05, 0.75], trousers: [0.05, 0.85] }, 'woman-shorts': { shirt: [0.085, 1], trousers: [0.13, 0.7] }, 'woman-old': { shirt: [0.05, 0.75], trousers: [0.05, 0.85] },
  'woman-pony': { shirt: [0.085, 1], trousers: [0.13, 0.65] }, 'man-lean': { shirt: [0.085, 1], trousers: [0.13, 0.75] }, 'man-calm': { shirt: [0.07, 0.8], trousers: [0.09, 0.75] },
  'man-elder': { shirt: [0.72, 1], trousers: [0.13, 0.85] }, 'woman-afro': { shirt: [0.085, 1], trousers: [0.13, 0.7] }, 'woman-office': { shirt: [0.05, 0.85], trousers: [0.05, 0.9] }, 'woman-short': { shirt: [0.085, 1], trousers: [0.13, 0.8] }, suit: { shirt: [0.02, 0.6], trousers: [0.02, 0.6] }, bride: { shirt: [0.05, 1], trousers: [0.05, 1] },
};
/** Instances per body in each level of detail, and the distance in metres up to which the level is used. */
const ROOM = [16, 50, 110, 60], CASTER = 3;
export const REACH = [10, 32];
/** Up to this distance people throw a shadow, all from their simplest shape. */
const SHADOW_REACH = 70;
/** Seen only by the sun; src/world/light.ts switches this layer on for it. */
const SHADOW_LAYER = 1;
const STRIDE = 16;

const SKINNING = /* glsl */ `
  attribute float aPart; attribute vec4 aBones; attribute vec4 aWeights; attribute vec4 aPlace; attribute vec4 aFrame;
  uniform highp sampler2D uPoses;
  uniform int uBody;
  mat3x4 boneRow(int frame, int bone) { int x = (uBody * ${BONES.length} + bone) * 3; return mat3x4(texelFetch(uPoses, ivec2(x, frame), 0), texelFetch(uPoses, ivec2(x + 1, frame), 0), texelFetch(uPoses, ivec2(x + 2, frame), 0)); }
  mat3x4 poseAt(int frame) {
    mat3x4 m = boneRow(frame, int(aBones.x + 0.5)) * aWeights.x;
    if (aWeights.y > 0.0) m += boneRow(frame, int(aBones.y + 0.5)) * aWeights.y;
    if (aWeights.z > 0.0) m += boneRow(frame, int(aBones.z + 0.5)) * aWeights.z;
    if (aWeights.w > 0.0) m += boneRow(frame, int(aBones.w + 0.5)) * aWeights.w;
    return m;
  }
  mat3x4 personPose() {
    mat3x4 m = poseAt(int(aFrame.x + 0.5));
    return aFrame.z < 0.999 ? m * aFrame.z + poseAt(int(aFrame.y + 0.5)) * (1.0 - aFrame.z) : m;
  }
  vec3 turnPerson(vec3 p) { float s = sin(aPlace.w), c = cos(aPlace.w); return vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c); }`;

export class PeopleMesh {
  readonly group = new THREE.Group();
  readonly cast: Cast;
  private readonly sets: { mesh: THREE.Mesh; geometry: THREE.InstancedBufferGeometry; data: Float32Array; buffer: THREE.InstancedInterleavedBuffer; count: number; room: number }[][];

  constructor(cast: Cast) {
    this.cast = cast;
    // One row per frame, the bodies side by side; half precision is plenty for people.
    const wide = BONES.length * 3, all = cast.bodies.length, half = new Uint16Array(wide * all * FRAMES * 4);
    for (let b = 0; b < all; b++) for (let f = 0; f < FRAMES; f++) for (let k = 0; k < wide * 4; k++) half[(f * all + b) * wide * 4 + k] = THREE.DataUtils.toHalfFloat(cast.poses[(b * FRAMES + f) * wide * 4 + k]);
    const poses = new THREE.DataTexture(half, wide * all, FRAMES, THREE.RGBAFormat, THREE.HalfFloatType);
    poses.needsUpdate = true;
    const pose = (body: number) => (shader: { vertexShader: string; uniforms: Record<string, unknown> }) => {
      shader.uniforms.uPoses = { value: poses }; shader.uniforms.uBody = { value: body };
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${SKINNING}`)
        .replace('#include <begin_vertex>', 'vec3 transformed = turnPerson((vec4(position, 1.0) * personPose()) * aFrame.w) + aPlace.xyz;');
    };
    this.sets = cast.bodies.map((body, b) => {
      const material = new THREE.MeshStandardMaterial({ map: cast.picture, roughness: 0.82, side: THREE.DoubleSide, alphaTest: 0.4, alphaToCoverage: true }), dye = DYE[body.id];
      material.onBeforeCompile = (shader) => {
        pose(b)(shader);
        shader.uniforms.uDye = { value: new THREE.Vector4(...dye.shirt, ...dye.trousers) };
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nattribute vec4 aShirt, aTrousers; varying vec4 vShirt, vTrousers; varying float vPart; varying vec3 vRest;')
          .replace('#include <beginnormal_vertex>', 'vRest = position; vec3 objectNormal = turnPerson(vec4(normal, 0.0) * personPose()); vShirt = aShirt; vTrousers = aTrousers; vPart = aPart;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec4 uDye; varying vec4 vShirt, vTrousers; varying float vPart; varying vec3 vRest;')
          .replace('#include <map_fragment>', `
            vec4 cloth = texture2D(map, vMapUv);
            float light = dot(cloth.rgb, vec3(0.25, 0.6, 0.15));
            // The whole number of the hair shade picks a pattern for the shirt: plain, stripes, a chest band, checks.
            float pattern = floor(vShirt.a), hair = fract(vShirt.a) * 2.0; vec3 shirt = vShirt.rgb, pale = mix(shirt, vec3(0.62, 0.58, 0.52), 0.72);
            if (pattern > 2.5) shirt = mix(shirt, pale, 0.42 * (step(0.5, fract(vRest.y * 15.0)) + step(0.5, fract(atan(vRest.x, vRest.z) * 3.2))));
            else if (pattern > 1.5) shirt = mix(shirt, pale, smoothstep(1.21, 1.215, vRest.y) * (1.0 - smoothstep(1.31, 1.315, vRest.y)));
            else if (pattern > 0.5) shirt = mix(shirt, pale, smoothstep(0.62, 0.7, fract(vRest.y * 21.0)));
            // Some suits are one piece of cloth, so the waist decides what counts as a shirt.
            bool below = vRest.y < 0.93;
            if (vPart > 0.5 && vPart < 1.5 && !below) cloth.rgb = mix(cloth.rgb, shirt * min(light / uDye.x, 2.2), uDye.y);
            else if (vPart > 0.5 && vPart < 2.5) cloth.rgb = mix(cloth.rgb, vTrousers.rgb * min(light / (vPart < 1.5 ? uDye.x : uDye.z), 2.2), uDye.w);
            else if (vPart > 2.5 && vPart < 3.5) cloth.rgb *= hair;
            else cloth.a = vPart > 6.5 ? cloth.a : 1.0;
            if (vPart < 0.5) cloth.rgb *= vTrousers.a;
            diffuseColor *= cloth;`)
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (vPart < 0.5) roughnessFactor = 0.62; else if (vPart > 2.5 && vPart < 3.5) roughnessFactor = 0.55; else if (vPart > 5.5 && vPart < 6.5) roughnessFactor = 0.15;');
      };
      const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
      depth.onBeforeCompile = pose(b);
      return [...body.levels, body.levels[2]].map((level, k) => {
        const geometry = new THREE.InstancedBufferGeometry(), at = cast.start, n = level.vertices;
        const packed = new Uint16Array(cast.bin, at + level.position, n * 3), position = Float32Array.from(packed, (v, i) => (v / 65535) * 2.4 - (i % 3 === 1 ? 0 : 1.2));
        const normals = new Int8Array(cast.bin, at + level.normal, n * 4);
        geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
        geometry.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => normals[Math.floor(i / 3) * 4 + (i % 3)] / 127), 3));
        geometry.setAttribute('aPart', new THREE.BufferAttribute(Float32Array.from({ length: n }, (_, i) => normals[i * 4 + 3]), 1));
        geometry.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(cast.bin, at + level.uv, n * 2), 2, true));
        geometry.setAttribute('aBones', new THREE.BufferAttribute(new Uint8Array(cast.bin, at + level.bone, n * 4), 4));
        geometry.setAttribute('aWeights', new THREE.BufferAttribute(new Uint8Array(cast.bin, at + level.weight, n * 4), 4, true));
        geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(cast.bin, at + level.index, level.indices), 1));
        const room = ROOM[k], data = new Float32Array(room * STRIDE), buffer = new THREE.InstancedInterleavedBuffer(data, STRIDE);
        buffer.setUsage(THREE.DynamicDrawUsage);
        ['aPlace', 'aFrame', 'aShirt', 'aTrousers'].forEach((name, i) => geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, 4, i * 4)));
        const mesh = new THREE.Mesh(geometry, material);
        mesh.customDepthMaterial = depth; mesh.receiveShadow = true;
        if (k === CASTER) { mesh.castShadow = true; mesh.layers.set(SHADOW_LAYER); } mesh.frustumCulled = false; mesh.visible = false;
        mesh.name = `${body.id} ${k}`; mesh.userData.body = b;
        this.group.add(mesh);
        return { mesh, geometry, data, buffer, count: 0, room };
      });
    });
  }

  begin() { for (const levels of this.sets) for (const set of levels) set.count = 0; }

  /** `frame` and `before` count within one body; `blend` goes from 0, the old pose, to 1. `colors` holds shirt, hair shade, trousers, skin shade. */
  push(body: number, distance: number, x: number, y: number, z: number, yaw: number, frame: number, before: number, blend: number, scale: number, colors: Float32Array) {
    const levels = this.sets[body];
    let k = distance < REACH[0] ? 0 : distance < REACH[1] ? 1 : 2;
    while (levels[k].count >= levels[k].room) if (++k > 2) return;
    const set = levels[k], d = set.data, start = set.count++ * STRIDE;
    let at = start;
    d[at++] = x; d[at++] = y; d[at++] = z; d[at++] = yaw;
    d[at++] = frame; d[at++] = before; d[at++] = blend; d[at++] = scale;
    d.set(colors, at);
    const caster = levels[CASTER];
    if (distance < SHADOW_REACH && caster.count < caster.room) caster.data.set(d.subarray(start, start + STRIDE), caster.count++ * STRIDE);
  }

  end() {
    for (const levels of this.sets) for (const { mesh, geometry, buffer, count } of levels) {
      mesh.visible = count > 0;
      if (!count) continue;
      geometry.instanceCount = count;
      buffer.clearUpdateRanges(); buffer.addUpdateRange(0, count * STRIDE); buffer.needsUpdate = true;
    }
  }

  /** Matrix of a bone in body space, for things that are carried. */
  bone(body: number, frame: number, bone: number, out: THREE.Matrix4): THREE.Matrix4 {
    const m = this.cast.poses, at = ((body * FRAMES + frame) * BONES.length + bone) * 12;
    return out.set(m[at], m[at + 1], m[at + 2], m[at + 3], m[at + 4], m[at + 5], m[at + 6], m[at + 7], m[at + 8], m[at + 9], m[at + 10], m[at + 11], 0, 0, 0, 1);
  }
}
