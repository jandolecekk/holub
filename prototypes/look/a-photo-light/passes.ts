import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import type { Area } from './maps.ts';
import { unpackGlsl } from './light.ts';

const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
type Uniforms = Record<string, THREE.IUniform>;

export function screenPass(uniforms: Uniforms, fragmentShader: string) {
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader: `varying vec2 vUv;\n${fragmentShader}`, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending });
  const quad = new FullScreenQuad(material);
  return { uniforms, draw(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null) { renderer.setRenderTarget(target); quad.render(renderer); } };
}
const target = (w: number, h: number, format: THREE.PixelFormat = THREE.RGBAFormat, options: THREE.RenderTargetOptions = {}) =>
  new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...options });

/** AgX tone curve as in three.js (MIT), with a little more contrast and colour at its end. */
const toneGlsl = `
  vec3 film(vec3 color) {
    const mat3 toRec2020 = mat3(vec3(0.6274, 0.0691, 0.0164), vec3(0.3293, 0.9195, 0.0880), vec3(0.0433, 0.0113, 0.8956));
    const mat3 fromRec2020 = mat3(vec3(1.6605, -0.1246, -0.0182), vec3(-0.5876, 1.1329, -0.1006), vec3(-0.0728, -0.0083, 1.1187));
    const mat3 inset = mat3(vec3(0.856627153315983, 0.137318972929847, 0.11189821299995), vec3(0.0951212405381588, 0.761241990602591, 0.0767994186031903), vec3(0.0482516061458583, 0.101439036467562, 0.811302368396859));
    const mat3 outset = mat3(vec3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826), vec3(-0.11060664309660323, 1.157823702216272, -0.11060664309660294), vec3(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405));
    color = inset * (toRec2020 * color);
    color = clamp((log2(max(color, 1e-10)) + 12.47393) / 16.5, 0.0, 1.0);
    vec3 x2 = color * color, x4 = x2 * x2;
    color = 15.5 * x4 * x2 - 40.14 * x4 * color + 31.96 * x4 - 6.868 * x2 * color + 0.4298 * x2 + 0.1191 * color - 0.00232;
    color = pow(max(color, 0.0), vec3(uContrast));
    float l = dot(color, vec3(0.2126, 0.7152, 0.0722));
    color = l + uColour * (color - l);
    color = fromRec2020 * pow(max(outset * color, 0.0), vec3(2.2));
    return clamp(color, 0.0, 1.0);
  }`;

export interface PostOptions { ao: boolean; bloom: boolean; view: number; exposure: number; key: number; contrast: number; colour: number }

/** City into a sharp, multisampled float picture; then contact shade, glow, exposure and film curve. */
export class Post {
  readonly scene: THREE.WebGLRenderTarget;
  private readonly shade: THREE.WebGLRenderTarget; private readonly soft: THREE.WebGLRenderTarget; private readonly glow: THREE.WebGLRenderTarget[] = [];
  private readonly aoPass; private readonly softPass; private readonly downPass; private readonly upPass; private readonly finalPass;
  private readonly renderer: THREE.WebGLRenderer; private readonly options: PostOptions;

  constructor(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, options: PostOptions) {
    this.renderer = renderer; this.options = options;
    const { x: w, y: h } = renderer.getDrawingBufferSize(new THREE.Vector2()), hw = Math.ceil(w / 2), hh = Math.ceil(h / 2);
    this.scene = target(w, h, THREE.RGBAFormat, { samples: 4, depthBuffer: true, stencilBuffer: false });
    this.scene.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.scene.depthTexture.minFilter = this.scene.depthTexture.magFilter = THREE.NearestFilter;
    const nearest = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
    this.shade = target(hw, hh, THREE.RGFormat, nearest); this.soft = target(hw, hh, THREE.RGFormat, nearest);
    for (let i = 0, a = hw, b = hh; i < 5; i++, a = Math.ceil(a / 2), b = Math.ceil(b / 2)) this.glow.push(target(a, b));

    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), lens = { value: new THREE.Vector4(tan * camera.aspect, tan, camera.near, camera.far) };
    const depth = { value: this.scene.depthTexture }, size = { value: new THREE.Vector2(w, h) }, halfSize = { value: new THREE.Vector2(hw, hh) };
    const depthGlsl = `uniform highp sampler2D tDepth; uniform vec4 uLens;
      float awayAt(vec2 uv) { float d = textureLod(tDepth, uv, 0.0).r; return uLens.z * uLens.w / (uLens.w - d * (uLens.w - uLens.z)); }`;

    this.aoPass = screenPass({ tDepth: depth, uLens: lens, uFull: size }, `${depthGlsl} uniform vec2 uFull;
      vec3 placeAt(vec2 uv) { float z = awayAt(uv); return vec3((uv * 2.0 - 1.0) * uLens.xy * z, -z); }
      void main() {
        vec2 dot1 = 1.0 / uFull, uv = (floor(vUv * uFull) + 0.5) * dot1;
        vec3 p = placeAt(uv);
        if (-p.z > 600.0) { gl_FragColor = vec4(1.0, -p.z, 0.0, 1.0); return; }
        // Surface direction from the calmer neighbour on each side.
        vec3 l = p - placeAt(uv - vec2(dot1.x, 0.0)), r = placeAt(uv + vec2(dot1.x, 0.0)) - p, d = p - placeAt(uv - vec2(0.0, dot1.y)), u = placeAt(uv + vec2(0.0, dot1.y)) - p;
        vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(d.z) < abs(u.z) ? d : u));
        const float REACH = 2.6;
        vec2 span = min(vec2(REACH / (-p.z)) / uLens.xy * 0.5, vec2(0.16));
        vec2 grain = floor(mod(gl_FragCoord.xy, 4.0));
        float turn = (grain.x * 4.0 + grain.y + mod(grain.x + grain.y, 2.0) * 8.0) / 16.0, start = fract(turn * 5.0 + 0.31), hidden = 0.0;
        for (int i = 0; i < 4; i++) {
          float a = (float(i) + turn) * 1.57079633; vec2 way = vec2(cos(a), sin(a)); float most = 0.0;
          for (int k = 0; k < 4; k++) {
            float s = (float(k) + 0.25 + start * 0.75) / 4.0; s *= s;
            vec2 at = uv + way * max(span * s, dot1 * (1.5 + float(k)));
            if (at.x < 0.0 || at.y < 0.0 || at.x > 1.0 || at.y > 1.0) break;
            vec3 v = placeAt(at) - p; float far = length(v);
            // Lift of 0.14: the mesh is full of small false edges.
            most = max(most, (dot(v, n) / max(far, 1e-3) - 0.14) * (1.0 - smoothstep(REACH * 0.25, REACH, far)));
          }
          hidden += most;
        }
        gl_FragColor = vec4(clamp(1.0 - hidden / 4.0 * 1.35, 0.0, 1.0), -p.z, 0.0, 1.0);
      }`);
    this.softPass = screenPass({ tShade: { value: this.shade.texture }, uHalf: halfSize }, `uniform sampler2D tShade; uniform vec2 uHalf;
      void main() {
        ivec2 at = ivec2(gl_FragCoord.xy), last = ivec2(uHalf) - 1; vec2 here = texelFetch(tShade, at, 0).rg; float sum = 0.0, weight = 0.0;
        for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
          vec2 s = texelFetch(tShade, clamp(at + ivec2(x, y), ivec2(0), last), 0).rg; float w = exp(-abs(s.g - here.g) / (0.03 * here.g + 0.05)) + 1e-4;
          sum += s.r * w; weight += w;
        }
        gl_FragColor = vec4(sum / weight, here.g, 0.0, 1.0);
      }`);
    this.downPass = screenPass({ tFrom: { value: null }, uDot: { value: new THREE.Vector2() }, uFirst: { value: 0 } }, `uniform sampler2D tFrom; uniform vec2 uDot; uniform float uFirst; ${unpackGlsl}
      vec3 take(vec2 o) { vec3 c = texture2D(tFrom, vUv + o * uDot).rgb; return uFirst > 0.5 ? min(unpack(c), vec3(12.0)) : c; }
      void main() { gl_FragColor = vec4((take(vec2(-1.0, -1.0)) + take(vec2(1.0, -1.0)) + take(vec2(-1.0, 1.0)) + take(vec2(1.0, 1.0))) * 0.25, 1.0); }`);
    this.upPass = screenPass({ tSmall: { value: null }, tBig: { value: null }, uDot: { value: new THREE.Vector2() } }, `uniform sampler2D tSmall, tBig; uniform vec2 uDot;
      void main() {
        vec3 c = texture2D(tSmall, vUv).rgb * 4.0;
        for (int i = 0; i < 4; i++) { vec2 o = (i < 2 ? vec2(1.0, 0.0) : vec2(0.0, 1.0)) * (i == 0 || i == 2 ? 1.0 : -1.0) * uDot; c += texture2D(tSmall, vUv + o).rgb * 2.0 + texture2D(tSmall, vUv + vec2(o.x + o.y, o.y - o.x)).rgb; }
        gl_FragColor = vec4(mix(texture2D(tBig, vUv).rgb, c / 16.0, 0.6), 1.0);
      }`);
    this.finalPass = screenPass({
      tScene: { value: this.scene.texture }, tDepth: depth, uLens: lens, tShade: { value: this.soft.texture }, uHalf: halfSize, tGlow: { value: null },
      uExposure: { value: 1 }, uAo: { value: options.ao ? 1 : 0 }, uGlow: { value: options.bloom ? 0.07 : 0 }, uView: { value: options.view }, uContrast: { value: options.contrast }, uColour: { value: options.colour },
    }, `uniform sampler2D tScene, tShade, tGlow; uniform vec2 uHalf; uniform float uExposure, uAo, uGlow, uView, uContrast, uColour;
      ${depthGlsl} ${unpackGlsl} ${toneGlsl}
      float shadeAt(float away) {
        vec2 p = vUv * uHalf - 0.5; ivec2 low = ivec2(floor(p)), last = ivec2(uHalf) - 1; vec2 f = fract(p); float sum = 0.0, weight = 0.0;
        for (int i = 0; i < 4; i++) {
          ivec2 o = ivec2(i & 1, i >> 1); vec2 s = texelFetch(tShade, clamp(low + o, ivec2(0), last), 0).rg;
          float w = (o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y) * exp(-abs(s.g - away) / (0.03 * away + 0.05)) + 1e-5;
          sum += s.r * w; weight += w;
        }
        return sum / weight;
      }
      vec3 toScreen(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 1e-6), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
      void main() {
        vec4 s = texture2D(tScene, vUv); vec3 c = unpack(s.rgb); float ao = uAo > 0.5 ? shadeAt(awayAt(vUv)) : 1.0;
        if (uView > 0.5) { gl_FragColor = vec4(uView > 5.5 ? vec3(ao) : toScreen(clamp(c, 0.0, 1.0)), 1.0); return; }
        // Only light from the sky is shaded, warmer in the corners, where light bounces between stones.
        c *= mix(vec3(1.0), pow(vec3(ao), vec3(1.0, 1.08, 1.16)), clamp(s.a, 0.0, 1.0));
        if (uGlow > 0.0) c = mix(c, texture2D(tGlow, vUv).rgb, uGlow);
        c = toScreen(film(c * uExposure));
        c += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
        gl_FragColor = vec4(c, 1.0);
      }`);
  }

  render(scene: THREE.Scene, camera: THREE.Camera) {
    const { renderer, options } = this;
    renderer.setRenderTarget(this.scene); renderer.render(scene, camera);
    if (options.ao) { this.aoPass.draw(renderer, this.shade); this.softPass.draw(renderer, this.soft); }
    if (options.bloom && !options.view) {
      let from: THREE.WebGLRenderTarget = this.scene;
      const down = this.downPass.uniforms, up = this.upPass.uniforms, { glow } = this;
      for (const to of glow) { down.tFrom.value = from.texture; down.uDot.value.set(0.5 / from.width, 0.5 / from.height); down.uFirst.value = from === this.scene ? 1 : 0; this.downPass.draw(renderer, to); from = to; }
      // Going up uses the pictures of the way down once more, so a second set is needed only for the results.
      for (let i = glow.length - 2; i >= 0; i--) { const to = this.upTargets[i]; up.tSmall.value = (i === glow.length - 2 ? glow[i + 1] : this.upTargets[i + 1]).texture; up.tBig.value = glow[i].texture; up.uDot.value.set(1 / glow[i + 1].width, 1 / glow[i + 1].height); this.upPass.draw(renderer, to); }
      this.finalPass.uniforms.tGlow.value = this.upTargets[0].texture;
    }
    this.finalPass.draw(renderer, null);
  }
  private upTargetList: THREE.WebGLRenderTarget[] | null = null;
  private get upTargets() { return (this.upTargetList ??= this.glow.slice(0, -1).map((g) => target(g.width, g.height))); }

  /** Sets the exposure once from the picture itself, like a camera: the middle brightness of the city, sky left out. */
  meter() {
    const { renderer, options } = this, SIDE = 48, small = new THREE.WebGLRenderTarget(SIDE, SIDE, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    screenPass({ tScene: { value: this.scene.texture }, tDepth: { value: this.scene.depthTexture } }, `uniform sampler2D tScene; uniform highp sampler2D tDepth; ${unpackGlsl}
      void main() {
        vec2 sum = vec2(0.0);
        for (int y = 0; y < 6; y++) for (int x = 0; x < 6; x++) {
          vec2 at = vUv + (vec2(float(x), float(y)) / 6.0 - 0.417) / ${SIDE.toFixed(1)};
          if (textureLod(tDepth, at, 0.0).r < 0.99999) sum += vec2(log2(max(dot(unpack(texture2D(tScene, at).rgb), vec3(0.2126, 0.7152, 0.0722)), 1e-4)), 1.0);
        }
        gl_FragColor = vec4(sum, 0.0, 1.0);
      }`).draw(renderer, small);
    const data = new Float32Array(SIDE * SIDE * 4);
    renderer.readRenderTargetPixels(small, 0, 0, SIDE, SIDE, data); renderer.setRenderTarget(null); small.dispose();
    let sum = 0, count = 0;
    for (let i = 0; i < data.length; i += 4) { sum += data[i]; count += data[i + 1]; }
    const middle = count ? 2 ** (sum / count) : 0.12, exposure = THREE.MathUtils.clamp(options.key / middle, 0.3, 8) * options.exposure;
    this.finalPass.uniforms.uExposure.value = exposure;
    return { middle, exposure };
  }
}

/**
 * Sweeps the pavement: the photo from above, without people, stalls and old midday shadows. What is left is its broad
 * colour; fine structure comes from the detail texture.
 */
export function sweepPavement(renderer: THREE.WebGLRenderer, scene: THREE.Scene, hide: THREE.Object3D[], bake: { value: number }, area: Area, middleY: number): THREE.Texture {
  const SIDE = 2048, mips = { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter };
  const seen = target(SIDE, SIDE, THREE.RGBAFormat, { ...mips, depthBuffer: true }), bright = target(512, 512, THREE.RGBAFormat, mips), clean = target(SIDE, SIDE);
  const camera = new THREE.OrthographicCamera(-area.size / 2, area.size / 2, area.size / 2, -area.size / 2, 1, 600);
  camera.position.set(area.x, middleY + 300, area.z); camera.up.set(0, 0, -1); camera.lookAt(area.x, middleY, area.z); camera.updateMatrixWorld();
  const shown = hide.map((o) => o.visible), colour = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
  hide.forEach((o) => { o.visible = false; });
  bake.value = 1; renderer.setClearColor(0x000000, 0); renderer.setRenderTarget(seen); renderer.clear(); renderer.render(scene, camera); bake.value = 0;
  hide.forEach((o, i) => { o.visible = shown[i]; }); renderer.setClearColor(colour, alpha);

  // Bright pavement counts most: weight by brightness.
  screenPass({ tSeen: { value: seen.texture } }, `uniform sampler2D tSeen;
    void main() { vec4 s = textureLod(tSeen, vUv, 2.0); vec3 c = s.rgb / max(s.a, 1e-3); float l = dot(c, vec3(0.25, 0.60, 0.15)), w = s.a * pow(l * 4.0 + 0.02, 2.0); gl_FragColor = vec4(c * w, w); }`).draw(renderer, bright);
  screenPass({ tSeen: { value: seen.texture }, tBright: { value: bright.texture } }, `uniform sampler2D tSeen, tBright;
    float luma(vec3 c) { return dot(c, vec3(0.25, 0.60, 0.15)); }
    vec4 wide(sampler2D t, float lod, float r) {
      vec4 s = textureLod(t, vUv, lod) * 2.0;
      for (int i = 0; i < 8; i++) { float a = float(i) * 0.7853982; s += textureLod(t, vUv + vec2(cos(a), sin(a)) * r, lod); }
      return s / 10.0;
    }
    /** Colour of the stone at one spot, once the old light is known. */
    vec3 stoneAt(vec3 c, float inShade) { return c / mix(vec3(1.0), vec3(0.120, 0.148, 0.180), inShade) / vec3(1.0, 1.10, 1.12); }
    void main() {
      // About 0.3 m, 0.8 m, 2.5 m and 8 m around; the smallest with enough pavement in it counts.
      vec4 a = wide(tSeen, 0.5, 1.5 / 2048.0), s = wide(tSeen, 1.5, 3.5 / 2048.0), m = wide(tSeen, 4.0, 18.0 / 2048.0), f = wide(tSeen, 5.5, 60.0 / 2048.0);
      vec4 some = s.a > 0.45 ? s : m.a > 0.25 ? m : f, b = wide(tBright, 3.5, 12.0 / 512.0);
      if (some.a < 0.03) { gl_FragColor = vec4(0.0); return; }
      vec3 c = some.rgb / some.a, sharp = a.a > 0.6 ? a.rgb / a.a : c, near = b.a > 1e-6 ? b.rgb / b.a : c;
      // Old shadows were lit by blue sky only, so they are bluer than any paving: that tells them from dark stone.
      float blue = c.b / max(c.r, 1e-4), nearBlue = near.b / max(near.r, 1e-4), dim = luma(c) / max(luma(near), 1e-4);
      float inShade = max(smoothstep(1.27, 1.62, blue), smoothstep(1.10, 1.35, blue / max(nearBlue, 1e-3)) * (1.0 - smoothstep(0.50, 0.75, dim)));
      vec3 broad = stoneAt(c, inShade), fine = stoneAt(sharp, inShade);
      float l = clamp(luma(fine), luma(broad) * 0.65, luma(broad) * 1.4), green = smoothstep(1.10, 1.30, broad.g / (max(broad.r, broad.b) + 0.001));
      float level = pow(l / 0.15, 0.8); level = 0.23 * level / (1.0 + 0.18 * level);
      vec3 tint = mix(vec3(1.0), broad / max(luma(broad), 1e-4), mix(0.55, 1.0, green));
      gl_FragColor = vec4(clamp(tint * level, 0.0, 0.7), smoothstep(0.03, 0.12, some.a));
    }`).draw(renderer, clean);
  renderer.setRenderTarget(null); seen.dispose(); bright.dispose();
  return clean.texture;
}
