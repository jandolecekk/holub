import * as THREE from 'three';
import type { Trace } from './ballistics.ts';

const PIXELS = 448, SHARE = 0.27;
/** Looks a little over the head, so the speech bubble fits in. */
const AIM = 1.6;

export interface Subject { x: number; y: number; z: number }

/**
 * A droppings-eye camera in the corner. A dropping keeps the pigeon's speed and lands right below it,
 * where the chase camera cannot look, so without this the player would miss the reaction.
 */
export class CloseUp {
  readonly mesh: THREE.Mesh; readonly probe: THREE.Mesh;
  enabled = true;
  private readonly target = new THREE.WebGLRenderTarget(PIXELS, PIXELS, { type: THREE.HalfFloatType, samples: 4 });
  readonly camera = new THREE.PerspectiveCamera(46, 1, 0.1, 12000);
  private readonly look = new THREE.Vector3();
  private readonly uniforms = { map: { value: this.target.texture }, open: { value: 0 }, aspect: { value: 1 }, lower: { value: 0 } };
  private renderer: THREE.WebGLRenderer | null = null;
  private subject: (() => Subject) | null = null;
  private left = 0; private frame = 0;
  /** Set when the camera travels along with the subject. */
  private ride: THREE.Vector3 | null = null;

  constructor() {
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, depthTest: false, depthWrite: false, transparent: true,
      // Drawn straight in screen space: a tilted print in the upper left corner.
      vertexShader: `uniform float open; uniform float aspect; uniform float lower; varying vec2 at;
        void main() {
          at = uv;
          float s = ${SHARE.toFixed(2)} * open, tilt = -0.05 + (1.0 - open) * 0.8;
          vec2 p = position.xy * s;
          p = vec2(p.x * cos(tilt) - p.y * sin(tilt), p.x * sin(tilt) + p.y * cos(tilt));
          gl_Position = vec4(-1.0 + (${(SHARE + 0.05).toFixed(2)} + p.x) / aspect, 1.0 - ${(SHARE + 0.05).toFixed(2)} - lower + p.y, 0.0, 1.0);
        }`,
      fragmentShader: `uniform sampler2D map; varying vec2 at;
        void main() {
          vec2 edge = min(at, 1.0 - at);
          bool paper = min(edge.x, edge.y) < 0.035;
          gl_FragColor = vec4(paper ? vec3(0.93, 0.89, 0.8) : texture2D(map, (at - 0.035) / 0.93).rgb, 1.0);
          if (!paper) {
            #include <tonemapping_fragment>
          }
          #include <colorspace_fragment>
        }`,
    });
    // Systems do not get the renderer, but anything that is drawn is told about it.
    this.probe = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3)), new THREE.MeshBasicMaterial());
    this.probe.frustumCulled = false;
    this.probe.onBeforeRender = (renderer) => { this.renderer = renderer; };
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 100; this.mesh.visible = false;
  }

  get showing() { return this.left > 0; }
  get at() { return this.subject!(); }

  /** Films a subject from where the pigeon is heading, because that is where people look and shout. */
  film(subject: () => Subject, seconds: number, heading: number, trace: Trace, reach = 5, ride = false) {
    if (!this.enabled) return;
    const at = subject();
    this.subject = subject; this.left = seconds; this.frame = 0;
    this.stand(at, heading, trace, reach);
    this.ride = ride ? this.camera.position.clone().sub(at) : null;
  }

  /** Takes the first place around the subject with a clear view. */
  private stand(at: Subject, heading: number, trace: Trace, reach: number) {
    let best = heading + Math.PI;
    for (const turn of [2.7, -2.7, 2, -2, 1.2, -1.2, 0]) {
      const a = heading + turn, x = at.x - Math.sin(a) * reach, z = at.z + Math.cos(a) * reach;
      if (trace({ x0: at.x, y0: at.y + 1.6, z0: at.z, x1: x, y1: at.y + reach * 0.55, z1: z })) continue;
      best = a; break;
    }
    this.camera.position.set(at.x - Math.sin(best) * reach, at.y + reach * 0.5, at.z + Math.cos(best) * reach);
    this.look.set(at.x, at.y + AIM, at.z);
  }

  /** Looks at a spot without drawing it, so a streamed city already loads it sharply. */
  prepare(at: Subject, heading: number, trace: Trace, scene: THREE.Scene) {
    if (!this.enabled || this.left > 0 || this.frame++ % 3) return;
    this.stand(at, heading, trace, 6);
    this.camera.lookAt(this.look);
    this.camera.updateMatrixWorld();
    // Such a city is a level-of-detail object; the main picture updates it again right after.
    scene.traverse((object) => { const city = object as THREE.LOD; if (city.isLOD && city.autoUpdate) city.update(this.camera); });
  }

  /** Called before the main picture is drawn. */
  update(dt: number, scene: THREE.Scene) {
    const { open, aspect } = this.uniforms;
    this.left = Math.max(0, this.left - dt);
    open.value += ((this.left > 0 ? 1 : 0) - open.value) * (1 - Math.exp(-13 * dt));
    this.mesh.visible = open.value > 0.02;
    if (!this.mesh.visible || !this.subject || !this.renderer) return;
    const renderer = this.renderer, { x, y, z } = this.subject();
    aspect.value = renderer.domElement.width / renderer.domElement.height;
    this.uniforms.lower.value = aspect.value < 0.8 ? 220 / renderer.domElement.clientHeight : 0; // room for the clock on phones
    // Every third frame is enough for a small picture and keeps it cheap.
    if (this.frame++ % 3) return;
    if (this.ride) { this.camera.position.set(x, y, z).add(this.ride); this.look.set(x, y + AIM, z); }
    this.look.lerp(new THREE.Vector3(x, y + AIM, z), 1 - Math.exp(-18 * dt));
    this.camera.lookAt(this.look);
    const before = renderer.getRenderTarget(), shadows = renderer.shadowMap.autoUpdate;
    this.mesh.visible = false;
    renderer.shadowMap.autoUpdate = false; // the shadows of the last frame are good enough
    renderer.setRenderTarget(this.target);
    renderer.render(scene, this.camera);
    renderer.setRenderTarget(before);
    renderer.shadowMap.autoUpdate = shadows;
    this.mesh.visible = true;
  }
}
