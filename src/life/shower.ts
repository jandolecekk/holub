import * as THREE from 'three';

const DROPS = 1500, BOX = 34, PUDDLES = 46;

/** A short shower: streaks around the camera and puddles that mirror the sky. Two draw calls, only while it rains or dries. */
export class Shower {
  readonly group = new THREE.Group();
  private readonly look = { uTime: { value: 0 }, uRain: { value: 0 } };
  private readonly puddles: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  private left = 0; private wet = 0;

  constructor() {
    const seeds = new Float32Array(DROPS * 6);
    for (let i = 0; i < DROPS; i++) { const at = [Math.random(), Math.random(), Math.random()]; seeds.set([...at, ...at], i * 6); }
    const ends = Float32Array.from({ length: DROPS * 2 }, (_, i) => i % 2), g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(seeds, 3)); g.setAttribute('end', new THREE.BufferAttribute(ends, 1));
    const rain = new THREE.LineSegments(g, new THREE.ShaderMaterial({
      uniforms: this.look, transparent: true, depthWrite: false,
      // The box of drops moves with the camera, but each drop keeps its place in the world.
      vertexShader: `attribute float end; uniform float uTime, uRain; varying float vFade;
        void main() {
          vec3 p = position * ${BOX.toFixed(1)}; p.y -= uTime * (17.0 + position.x * 5.0); p.x += uTime * 1.6;
          p = mod(p - cameraPosition, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)};
          float d = length(p); p += cameraPosition + vec3(-0.05, 0.6, 0.0) * end;
          vFade = uRain * smoothstep(0.8, 3.0, d) * (1.0 - smoothstep(11.0, 17.0, d)) * (0.35 + 0.65 * end) * step(position.z, uRain);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: 'varying float vFade; void main() { gl_FragColor = vec4(vec3(0.95, 0.9, 0.86), vFade * 0.42);\n#include <colorspace_fragment>\n}',
    }));
    rain.frustumCulled = false; rain.renderOrder = 8;
    this.puddles = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0c0d11, roughness: 0.04, metalness: 0.2, envMapIntensity: 1.6, alphaMap: puddleTexture(), transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -7 }), PUDDLES);
    this.puddles.frustumCulled = false; this.puddles.renderOrder = 1; this.puddles.receiveShadow = true;
    this.group.add(rain, this.puddles);
    this.group.visible = false;
  }

  get raining() { return this.left > 0; }

  /** `places` are spots on the ground where water may stand. */
  start(seconds: number, places: { x: number; y: number; z: number }[]) {
    this.left = seconds; this.group.visible = true;
    let n = 0;
    for (const p of places.slice(0, PUDDLES)) this.puddles.setMatrixAt(n++, matrix.compose(at.set(p.x, p.y + 0.025, p.z), turn.setFromAxisAngle(UP, Math.random() * 6.28), size.set(1.4 + Math.random() * 2.8, 1, 1 + Math.random() * 1.8)));
    this.puddles.count = n; this.puddles.instanceMatrix.needsUpdate = true;
  }

  update(dt: number) {
    if (!this.group.visible) return;
    this.left -= dt; this.look.uTime.value += dt;
    this.look.uRain.value += ((this.left > 1.5 ? 1 : 0) - this.look.uRain.value) * (1 - Math.exp(-1.1 * dt));
    // Fills quickly, dries slowly.
    this.wet = Math.min(1, Math.max(0, this.wet + dt * (this.left > 0 ? 0.13 : -0.035)));
    this.puddles.material.opacity = this.wet * 0.8;
    if (this.left < -4 && this.wet <= 0) this.group.visible = false;
  }
}

function puddleTexture(): THREE.Texture {
  const n = 96, data = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const x = ((i % n) / n - 0.5) * 2, y = (Math.floor(i / n) / n - 0.5) * 2, a = Math.atan2(y, x), edge = 0.7 + 0.13 * Math.sin(a * 3 + 1) + 0.08 * Math.sin(a * 5 + 4), v = 255 * Math.min(1, Math.max(0, (edge - Math.hypot(x, y)) * 7));
    data.set([v, v, v, 255], i * 4);
  }
  const texture = new THREE.DataTexture(data, n, n);
  texture.magFilter = texture.minFilter = THREE.LinearFilter; texture.needsUpdate = true;
  return texture;
}

const UP = new THREE.Vector3(0, 1, 0), matrix = new THREE.Matrix4(), at = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3();
