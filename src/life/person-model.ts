import * as THREE from 'three';
import { ball, box, join, mark, piece, tube } from './shapes.ts';

/** Things a person can carry or wear. The shader hides the ones without their flag. */
export const GEAR = { phone: 1, umbrella: 2, splat: 4, backpack: 8, hat: 16, dress: 32, veil: 64, flag: 128, sponge: 256, bun: 512 } as const;

const BODY = 0, LEG_L = 1, LEG_R = 2, ARM_L = 3, ARM_R = 4, HEAD = 5, GEAR_FROM = 6;
const SKIN = 0, SHIRT = 1, TROUSERS = 2, HAIR = 3, ACCENT = 4, WHITE = 5, DARK = 6, YELLOW = 7;

function part(geometry: THREE.BufferGeometry, group: number, tint: number, turn = 0) {
  const g = piece(geometry, 0xffffff, (p) => { if (turn) p.translate(-Math.sign(turn) * 0.23, -1.36, 0).rotateZ(turn).translate(Math.sign(turn) * 0.23, 1.36, 0); });
  g.deleteAttribute('color');
  return mark(mark(g, 'aPart', group), 'aTint', tint);
}

/** The same person with far fewer corners and only the gear that shows from afar. */
function distantGeometry(): THREE.BufferGeometry {
  const gear = (index: number) => GEAR_FROM + index;
  return join([
    part(tube(0.17, 0.2, 0.62, 0, 1.14, 0, 5), BODY, SHIRT), part(ball(0.19, 0, 1.66, 0, 5), HEAD, SKIN), part(ball(0.2, 0, 1.7, 0.04, 5), HEAD, HAIR),
    part(tube(0.09, 0.08, 0.86, -0.1, 0.43, 0, 3), LEG_L, TROUSERS), part(tube(0.09, 0.08, 0.86, 0.1, 0.43, 0, 3), LEG_R, TROUSERS),
    part(tube(0.07, 0.06, 0.6, -0.245, 1.1, 0, 3), ARM_L, SHIRT, -0.14), part(tube(0.07, 0.06, 0.6, 0.245, 1.1, 0, 3), ARM_R, SHIRT, 0.14),
    part(new THREE.ConeGeometry(0.72, 0.3, 6, 1, true).translate(0.1, 2.38, 0), gear(1), ACCENT), part(ball(0.23, 0, 1.74, 0, 5), gear(2), WHITE),
    part(tube(0.31, 0.31, 0.1, 0, 1.79, 0, 6), gear(4), ACCENT), part(tube(0.17, 0.42, 0.95, 0, 0.5, 0, 6), gear(5), SHIRT),
    part(tube(0.12, 0.3, 0.85, 0, 1.38, 0.17, 5), gear(6), WHITE), part(box(0.03, 0.24, 0.36, 0.3, 2.5, 0.19), gear(7), YELLOW),
  ]);
}

/** About 1.75 m tall, facing -z. The head is a little big so faces read from the air. */
function personGeometry(): THREE.BufferGeometry {
  const capsule = (r: number, h: number, x: number, y: number, z = 0) => new THREE.CapsuleGeometry(r, h, 2, 7).translate(x, y, z);
  const umbrella = new THREE.ConeGeometry(0.72, 0.3, 8, 1, true).translate(0.1, 2.38, 0);
  const inner = umbrella.clone().scale(0.98, 0.98, 0.98).translate(0, 0.03, 0);
  const splat = ball(0.185, 0, 1.75, 0, 8).scale(1.02, 1, 1.02);
  const gear = (index: number) => GEAR_FROM + index;
  return join([
    part(capsule(0.2, 0.3, 0, 1.13).scale(1, 1, 0.72), BODY, SHIRT),
    part(tube(0.17, 0.19, 0.16, 0, 0.88), BODY, TROUSERS),
    part(tube(0.07, 0.07, 0.12, 0, 1.45), HEAD, SKIN),
    part(tube(0.085, 0.07, 0.8, -0.1, 0.47, 0, 6), LEG_L, TROUSERS), part(box(0.12, 0.09, 0.27, -0.1, 0.045, -0.04), LEG_L, DARK),
    part(tube(0.085, 0.07, 0.8, 0.1, 0.47, 0, 6), LEG_R, TROUSERS), part(box(0.12, 0.09, 0.27, 0.1, 0.045, -0.04), LEG_R, DARK),
    part(capsule(0.062, 0.46, -0.245, 1.12), ARM_L, SHIRT, -0.14), part(ball(0.07, -0.245, 0.82, 0, 6), ARM_L, SKIN, -0.14),
    part(capsule(0.062, 0.46, 0.245, 1.12), ARM_R, SHIRT, 0.14), part(ball(0.07, 0.245, 0.82, 0, 6), ARM_R, SKIN, 0.14),
    part(ball(0.175, 0, 1.64, 0, 10), HEAD, SKIN),
    part(ball(0.187, 0, 1.69, 0.025, 10).scale(1, 1, 1), HEAD, HAIR),
    part(ball(0.03, 0, 1.62, -0.18, 5), HEAD, SKIN),
    part(ball(0.026, -0.065, 1.655, -0.16, 5), HEAD, DARK), part(ball(0.026, 0.065, 1.655, -0.16, 5), HEAD, DARK),
    part(box(0.09, 0.16, 0.02, 0.27, 0.74, -0.05), gear(0), DARK),
    part(umbrella, gear(1), ACCENT), part(inner, gear(1), ACCENT), part(tube(0.012, 0.012, 0.75, 0.1, 2.1, 0, 5), gear(1), DARK),
    part(splat, gear(2), WHITE), part(ball(0.07, 0.03, 1.94, 0, 6), gear(2), WHITE),
    part(capsule(0.05, 0.16, 0.12, 1.62, -0.14), gear(2), WHITE), part(capsule(0.04, 0.24, -0.15, 1.6, -0.08), gear(2), WHITE),
    part(box(0.3, 0.42, 0.18, 0, 1.18, 0.23), gear(3), ACCENT),
    part(tube(0.17, 0.19, 0.13, 0, 1.81, 0.01, 10), gear(4), ACCENT), part(tube(0.31, 0.31, 0.02, 0, 1.75, 0, 10), gear(4), ACCENT),
    part(tube(0.17, 0.42, 0.95, 0, 0.5, 0, 10), gear(5), SHIRT),
    part(tube(0.12, 0.3, 0.85, 0, 1.38, 0.17, 8).scale(1, 1, 0.9), gear(6), WHITE),
    part(tube(0.012, 0.012, 1, 0.3, 2.15, 0, 5), gear(7), DARK), part(box(0.02, 0.24, 0.36, 0.3, 2.5, 0.19), gear(7), YELLOW),
    part(box(0.18, 0.1, 0.12, 0.27, 0.74, -0.03), gear(8), YELLOW),
    part(ball(0.09, 0, 1.86, 0.1, 6), gear(9), HAIR),
  ]);
}

const POSE = /* glsl */ `
  attribute float aPart; attribute float aTint; attribute float aFlags;
  attribute vec4 aPlace; attribute vec4 aPose; attribute vec4 aLook;
  vec3 turnX(vec3 p, float a) { float s = sin(a), c = cos(a); return vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c); }
  vec3 posePerson(vec3 p, float w) {
    if (aPart > 5.5 && w > 0.5 && mod(floor(aFlags / floor(exp2(aPart - 6.0) + 0.5)), 2.0) < 0.5) return vec3(aPlace.x, aPlace.y - 50.0, aPlace.z);
    bool legL = aPart > 0.5 && aPart < 1.5, legR = aPart > 1.5 && aPart < 2.5;
    bool armL = aPart > 2.5 && aPart < 3.5;
    bool armR = (aPart > 3.5 && aPart < 4.5) || (aPart > 5.5 && aPart < 6.5) || (aPart > 13.5 && aPart < 14.5);
    bool head = (aPart > 4.5 && aPart < 5.5) || (aPart > 7.5 && aPart < 8.5) || (aPart > 9.5 && aPart < 10.5) || (aPart > 11.5 && aPart < 12.5) || aPart > 14.5;
    if (legL || legR) {
      vec3 hip = vec3(0.0, 0.86, 0.0) * w, knee = vec3(0.0, 0.47, 0.0) * w;
      float a = legL ? aPose.x : aPose.y;
      p = aLook.z > 0.5 && position.y < 0.47 ? p - knee + turnX(knee - hip, a) + hip : turnX(p - hip, a) + hip;
    } else if (armL || armR) {
      vec3 shoulder = vec3(armL ? -0.23 : 0.23, 1.36, 0.0) * w;
      p = turnX(p - shoulder, armL ? aPose.z : aPose.w) + shoulder;
    } else if (head) {
      vec3 neck = vec3(0.0, 1.47, 0.0) * w;
      p = turnX(p - neck, aLook.x) + neck;
    }
    p.y -= aLook.z * 0.4 * w;
    p = turnX(p, -aLook.y);
    p *= mix(1.0, aLook.w, w);
    float s = sin(aPlace.w), c = cos(aPlace.w);
    return vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c) + aPlace.xyz * w;
  }`;

const usePose = (shader: { vertexShader: string }) => {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${POSE}`)
    .replace('#include <begin_vertex>', 'vec3 transformed = posePerson(position, 1.0);');
};

export interface PersonLook { skin: THREE.Color; shirt: THREE.Color; trousers: THREE.Color; hair: THREE.Color; accent: THREE.Color }

const FIELDS = [['aPlace', 4], ['aPose', 4], ['aLook', 4], ['aFlags', 1], ['aSkin', 3], ['aShirt', 3], ['aTrousers', 3], ['aHair', 3], ['aAccent', 3]] as const;
const STRIDE = FIELDS.reduce((sum, [, size]) => sum + size, 0), COLORS_AT = 13;

/** The colours of a person in the order the mesh wants them. */
export const packLook = (l: PersonLook) => Float32Array.from([l.skin, l.shirt, l.trousers, l.hair, l.accent].flatMap((c) => c.toArray()));

/** All visible people in one draw call, posed in the vertex shader. */
export class PeopleMesh {
  readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly capacity: number;
  private readonly data: Float32Array; private readonly buffer: THREE.InstancedInterleavedBuffer;
  private count = 0;

  constructor(capacity: number, distant: boolean) {
    this.capacity = capacity;
    const base = distant ? distantGeometry() : personGeometry();
    this.geometry.setIndex(base.index);
    for (const name of Object.keys(base.attributes)) this.geometry.setAttribute(name, base.attributes[name]);
    this.data = new Float32Array(capacity * STRIDE);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    let offset = 0;
    for (const [name, size] of FIELDS) { this.geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, size, offset)); offset += size; }

    const material = new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      usePose(shader);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 aSkin, aShirt, aTrousers, aHair, aAccent; varying vec3 vTint;')
        .replace('#include <beginnormal_vertex>', `vec3 objectNormal = posePerson(normal, 0.0);
          vTint = aTint < 0.5 ? aSkin : aTint < 1.5 ? aShirt : aTint < 2.5 ? aTrousers : aTint < 3.5 ? aHair : aTint < 4.5 ? aAccent
            : aTint < 5.5 ? vec3(0.92, 0.92, 0.86) : aTint < 6.5 ? vec3(0.02) : vec3(0.95, 0.62, 0.05);`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTint;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb = vTint;');
    };
    const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    depth.onBeforeCompile = usePose;
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.customDepthMaterial = depth;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  begin() { this.count = 0; }
  push(x: number, y: number, z: number, yaw: number, legL: number, legR: number, armL: number, armR: number, headUp: number, lean: number, sit: number, scale: number, gear: number, colors: Float32Array) {
    if (this.count >= this.capacity) return;
    const d = this.data;
    let at = this.count++ * STRIDE;
    d.set(colors, at + COLORS_AT);
    d[at++] = x; d[at++] = y; d[at++] = z; d[at++] = yaw;
    d[at++] = legL; d[at++] = legR; d[at++] = armL; d[at++] = armR;
    d[at++] = headUp; d[at++] = lean; d[at++] = sit; d[at++] = scale; d[at] = gear;
  }
  end() {
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, this.count * STRIDE);
    this.buffer.needsUpdate = true;
  }
}
