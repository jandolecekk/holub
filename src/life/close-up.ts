import * as THREE from 'three';
import type { Trace } from './ballistics.ts';

/** Height of the picture in dots, and its width to height, as on a cinema screen. */
const PIXELS = 384, RATIO = 1.6;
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
  /** The camera of the player's picture, once it has been drawn. */
  main: THREE.PerspectiveCamera | null = null;
  private readonly target = new THREE.WebGLRenderTarget(Math.round(PIXELS * RATIO), PIXELS, { type: THREE.HalfFloatType, samples: 4 });
  readonly camera = new THREE.PerspectiveCamera(38, RATIO, 0.1, 12000);
  private readonly look = new THREE.Vector3();
  private readonly uniforms = { map: { value: this.target.texture }, open: { value: 0 }, aspect: { value: 1 }, lower: { value: 0 }, wide: { value: 0.4 } };
  private renderer: THREE.WebGLRenderer | null = null;
  private subject: (() => Subject) | null = null;
  private left = 0; private frame = 0;
  /** Set when the camera travels along with the subject. */
  private ride: THREE.Vector3 | null = null;

  constructor() {
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, depthTest: false, depthWrite: false, transparent: true,
      // Drawn straight in screen space: a second shot in the upper left corner, opened by two bars like the title of the film.
      vertexShader: `uniform float aspect, lower, wide; varying vec2 at;
        void main() {
          at = position.xy;
          vec2 size = vec2(wide, wide / ${RATIO.toFixed(3)}), margin = vec2(0.045);
          vec2 p = position.xy * (size + 0.03);
          gl_Position = vec4(-1.0 + (margin.x + size.x + p.x) / aspect, 1.0 - margin.y - size.y - lower + p.y, 0.0, 1.0);
        }`,
      fragmentShader: `uniform sampler2D map; uniform float open, wide; varying vec2 at;
        void main() {
          vec2 size = vec2(wide, wide / ${RATIO.toFixed(3)}), p = at * (size + 0.03), d = abs(p) - size;
          float shade = 0.42 * open * (1.0 - smoothstep(0.0, 0.03, max(d.x, d.y)));
          if (max(d.x, d.y) > 0.0) { gl_FragColor = vec4(0.05, 0.03, 0.05, shade); return; }
          vec2 uv = p / size * 0.5 + 0.5;
          float edge = min(-d.x, -d.y), bar = step(size.y * open, abs(p.y));
          // A hairline frame and slightly darker corners.
          vec3 shot = texture2D(map, uv).rgb * (1.0 - 0.28 * dot(p / size, p / size) * 0.5);
          gl_FragColor = vec4(shot, smoothstep(0.0, 0.25, open));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0, 0.96, 0.91), 0.55 * (1.0 - smoothstep(0.0022, 0.004, edge)));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.0), bar);
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 100; this.mesh.visible = false;
    // Systems do not get the renderer, but anything that is drawn is told about it.
    this.probe = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3)), new THREE.MeshBasicMaterial());
    this.probe.frustumCulled = false;
    this.probe.onBeforeRender = (renderer, _scene, camera) => { this.renderer = renderer; if (camera !== this.camera && (camera as THREE.PerspectiveCamera).isPerspectiveCamera) this.main = camera as THREE.PerspectiveCamera; };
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
    open.value += ((this.left > 0 ? 1 : 0) - open.value) * (1 - Math.exp(-7 * dt));
    this.mesh.visible = open.value > 0.02;
    if (!this.mesh.visible || !this.subject || !this.renderer) return;
    const renderer = this.renderer, { x, y, z } = this.subject();
    aspect.value = renderer.domElement.width / renderer.domElement.height;
    this.uniforms.lower.value = aspect.value < 0.8 ? 220 / renderer.domElement.clientHeight : 0; // room for the clock on phones
    // Never wider than a good third of the screen, so the clock in the middle stays free.
    this.uniforms.wide.value = Math.min(0.42, aspect.value * (aspect.value < 0.8 ? 0.62 : 0.34));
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
