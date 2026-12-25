import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

type Uniforms = Record<string, THREE.IUniform>;
function pass(uniforms: Uniforms, fragmentShader: string) {
  const material = new THREE.ShaderMaterial({
    uniforms, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: `varying vec2 vUv;\n${fragmentShader}`,
    depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
  });
  const quad = new FullScreenQuad(material);
  return { uniforms, material, draw(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null) { renderer.setRenderTarget(target); quad.render(renderer); } };
}
const target = (filter: THREE.MagnificationTextureFilter, format: THREE.PixelFormat = THREE.RGBAFormat) =>
  new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, format, depthBuffer: false, minFilter: filter, magFilter: filter });

const depthGlsl = `uniform highp sampler2D tDepth; uniform vec4 uLens;
  float awayAt(vec2 uv) { float d = textureLod(tDepth, uv, 0.0).r; return uLens.z * uLens.w / (uLens.w - d * (uLens.w - uLens.z)); }`;

/** Brighter than this counts as glare: the sun and its glitter, not the bright western sky. */
const GLARE = 5, LEVELS = 5;

/** After the scene is drawn in full light: contact shadows on sky light, and a glow around the sun and its glitter. */
export class Finish {
  readonly needsDepthTexture = true;
  contact = true; glow = true;
  private readonly lens = { value: new THREE.Vector4(1, 1, 0.1, 12000) };
  private readonly depth: THREE.IUniform = { value: null }; private readonly full = { value: new THREE.Vector2(1, 1) }; private readonly half = { value: new THREE.Vector2(1, 1) };
  private readonly raw = target(THREE.NearestFilter, THREE.RGFormat); private readonly soft = target(THREE.NearestFilter, THREE.RGFormat);
  private readonly small = Array.from({ length: LEVELS }, () => target(THREE.LinearFilter)); private readonly big = Array.from({ length: LEVELS - 1 }, () => target(THREE.LinearFilter));
  private readonly look = pass({ tDepth: this.depth, uLens: this.lens, uFull: this.full }, `${depthGlsl} uniform vec2 uFull;
    vec3 placeAt(vec2 uv) { float z = awayAt(uv); return vec3((uv * 2.0 - 1.0) * uLens.xy * z, -z); }
    void main() {
      vec2 dot1 = 1.0 / uFull, uv = (floor(vUv * uFull) + 0.5) * dot1;
      vec3 p = placeAt(uv);
      if (-p.z > 400.0) { gl_FragColor = vec4(1.0, -p.z, 0.0, 1.0); return; }
      // Surface direction from the calmer neighbour on each side.
      vec3 l = p - placeAt(uv - vec2(dot1.x, 0.0)), r = placeAt(uv + vec2(dot1.x, 0.0)) - p, d = p - placeAt(uv - vec2(0.0, dot1.y)), u = placeAt(uv + vec2(0.0, dot1.y)) - p;
      vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(d.z) < abs(u.z) ? d : u));
      const float REACH = 2.6;
      vec2 span = min(vec2(REACH / (-p.z)) / uLens.xy * 0.5, vec2(0.16)), grain = floor(mod(gl_FragCoord.xy, 4.0));
      float turn = (grain.x * 4.0 + grain.y + mod(grain.x + grain.y, 2.0) * 8.0) / 16.0, start = fract(turn * 5.0 + 0.31), hidden = 0.0;
      for (int i = 0; i < 4; i++) {
        float a = (float(i) + turn) * 1.57079633, most = 0.0; vec2 way = vec2(cos(a), sin(a));
        for (int k = 0; k < 3; k++) {
          float s = (float(k) + 0.25 + start * 0.75) / 3.0; s *= s;
          vec2 at = uv + way * max(span * s, dot1 * (1.5 + float(k)));
          if (at.x < 0.0 || at.y < 0.0 || at.x > 1.0 || at.y > 1.0) break;
          vec3 v = placeAt(at) - p; float far = length(v);
          // Lifted by 0.14, because the mesh is full of small false edges.
          most = max(most, (dot(v, n) / max(far, 1e-3) - 0.14) * (1.0 - smoothstep(REACH * 0.25, REACH, far)));
        }
        hidden += most;
      }
      gl_FragColor = vec4(clamp(1.0 - hidden / 4.0 * 1.35, 0.0, 1.0), -p.z, 0.0, 1.0);
    }`);
  private readonly blur = pass({ tShade: { value: this.raw.texture }, uHalf: this.half }, `uniform sampler2D tShade; uniform vec2 uHalf;
    void main() {
      ivec2 at = ivec2(gl_FragCoord.xy), last = ivec2(uHalf) - 1; vec2 here = texelFetch(tShade, at, 0).rg; float sum = 0.0, weight = 0.0;
      for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
        vec2 s = texelFetch(tShade, clamp(at + ivec2(x, y), ivec2(0), last), 0).rg; float w = exp(-abs(s.g - here.g) / (0.03 * here.g + 0.05)) + 1e-4;
        sum += s.r * w; weight += w;
      }
      gl_FragColor = vec4(sum / weight, here.g, 0.0, 1.0);
    }`);
  private readonly down = pass({ tFrom: { value: null }, uDot: { value: new THREE.Vector2() }, uFirst: { value: 0 } }, `uniform sampler2D tFrom; uniform vec2 uDot; uniform float uFirst;
    vec3 take(vec2 o) { vec3 c = max(texture2D(tFrom, vUv + o * uDot).rgb, 0.0); if (uFirst < 0.5) return c; float l = max(c.r, max(c.g, c.b)); return min(c * smoothstep(${GLARE.toFixed(1)}, ${(GLARE * 2).toFixed(1)}, l), vec3(24.0)); }
    void main() { gl_FragColor = vec4((take(vec2(-1.0, -1.0)) + take(vec2(1.0, -1.0)) + take(vec2(-1.0, 1.0)) + take(vec2(1.0, 1.0))) * 0.25, 1.0); }`);
  private readonly up = pass({ tSmall: { value: null }, tBig: { value: null }, uDot: { value: new THREE.Vector2() } }, `uniform sampler2D tSmall, tBig; uniform vec2 uDot;
    void main() {
      vec3 c = texture2D(tSmall, vUv).rgb * 2.0;
      c += texture2D(tSmall, vUv + uDot).rgb + texture2D(tSmall, vUv - uDot).rgb + texture2D(tSmall, vUv + vec2(uDot.x, -uDot.y)).rgb + texture2D(tSmall, vUv + vec2(-uDot.x, uDot.y)).rgb;
      gl_FragColor = vec4(mix(texture2D(tBig, vUv).rgb, c / 6.0, 0.6), 1.0);
    }`);
  private readonly join = pass({ tScene: { value: null }, tDepth: this.depth, uLens: this.lens, tShade: { value: this.soft.texture }, uHalf: this.half, tGlow: { value: this.big[0].texture }, uContact: { value: 1 }, uGlow: { value: 1 } }, `
    uniform sampler2D tScene, tShade, tGlow; uniform vec2 uHalf; uniform float uContact, uGlow; ${depthGlsl}
    float shadeAt(float away) {
      vec2 p = vUv * uHalf - 0.5, f = fract(p); ivec2 low = ivec2(floor(p)), last = ivec2(uHalf) - 1; float sum = 0.0, weight = 0.0;
      for (int i = 0; i < 4; i++) {
        ivec2 o = ivec2(i & 1, i >> 1); vec2 s = texelFetch(tShade, clamp(low + o, ivec2(0), last), 0).rg;
        float w = (o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y) * exp(-abs(s.g - away) / (0.03 * away + 0.05)) + 1e-5;
        sum += s.r * w; weight += w;
      }
      return sum / weight;
    }
    void main() {
      vec4 s = texture2D(tScene, vUv); vec3 c = s.rgb;
      // Alpha tells how much light did not come from the sky: only the rest is shaded, warmer in the corners.
      if (uContact > 0.5 && s.a < 0.98) c *= mix(pow(vec3(shadeAt(awayAt(vUv))), vec3(1.0, 1.08, 1.16)), vec3(1.0), clamp(s.a, 0.0, 1.0));
      if (uGlow > 0.5) c += texture2D(tGlow, vUv).rgb * 0.11;
      gl_FragColor = vec4(c, 1.0);
    }`);

  setSize(w: number, h: number) {
    const hw = Math.ceil(w / 2), hh = Math.ceil(h / 2);
    this.full.value.set(w, h); this.half.value.set(hw, hh); this.raw.setSize(hw, hh); this.soft.setSize(hw, hh);
    for (let i = 0, a = Math.ceil(hw / 2), b = Math.ceil(hh / 2); i < LEVELS; i++, a = Math.max(1, Math.ceil(a / 2)), b = Math.max(1, Math.ceil(b / 2))) { this.small[i].setSize(a, b); this.big[i]?.setSize(a, b); }
  }
  setDepthTexture(texture: THREE.Texture) { this.depth.value = texture; }
  /** Called with the camera of the picture that is just being drawn. */
  through(camera: THREE.Camera) {
    const { projectionMatrix: p, near = 0.1, far = 12000 } = camera as THREE.PerspectiveCamera;
    this.lens.value.set(1 / p.elements[0], 1 / p.elements[5], near, far);
  }

  render(renderer: THREE.WebGLRenderer, to: THREE.WebGLRenderTarget, from: THREE.WebGLRenderTarget) {
    const contact = this.contact && this.depth.value !== null;
    if (contact) { this.look.draw(renderer, this.raw); this.blur.draw(renderer, this.soft); }
    if (this.glow) {
      const { small, big } = this, down = this.down.uniforms, up = this.up.uniforms;
      let source = from;
      for (const next of small) { down.tFrom.value = source.texture; down.uDot.value.set(0.5 / next.width, 0.5 / next.height); down.uFirst.value = source === from ? 1 : 0; this.down.draw(renderer, next); source = next; }
      for (let i = LEVELS - 2; i >= 0; i--) { up.tSmall.value = (big[i + 1] ?? small[i + 1]).texture; up.tBig.value = small[i].texture; up.uDot.value.set(0.7 / small[i + 1].width, 0.7 / small[i + 1].height); this.up.draw(renderer, big[i]); }
    }
    const { uniforms } = this.join;
    uniforms.tScene.value = from.texture; uniforms.uContact.value = contact ? 1 : 0; uniforms.uGlow.value = this.glow ? 1 : 0;
    this.join.draw(renderer, to);
  }
}
