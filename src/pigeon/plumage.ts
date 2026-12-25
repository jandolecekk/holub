import * as THREE from 'three';
import { KINDS, type Kind } from './feathers.ts';
import type { Plumage } from './variants.ts';
import { coatTextures, vaneTextures, vaneWidth } from './textures.ts';

/**
 * How each kind of feather is shaded:
 * melt: 0 a stiff vane with shaft and clear edge, 1 a downy one that dissolves into its neighbours,
 * glow: how much light comes through; a bird's covert lies over several others, the end of a flight feather over none,
 * cover: how dark it gets towards the quill, where the row above lies on it,
 * relief: how much its own curve and barbs show in the light.
 */
const LOOK: Record<Kind, [melt: number, glow: number, cover: number, relief: number]> = {
  covert: [1, 0.05, 0.2, 0.22],
  check: [1, 0.05, 0.2, 0.22],
  flight: [0, 1, 0.26, 0.32],
  tail: [0.4, 0.8, 0.22, 0.3],
  body: [1, 0, 0.16, 0.25],
  under: [1, 0.12, 0.12, 0.25],
};
/** Overall strength of light through feathers, and what the feather itself filters out of it. */
const THROUGH = 0.85, FILTER = [1, 0.84, 0.64];
/** Mirror-like part of the neck gloss in direct light. */
const GLOSS = 0.8;
const { ShaderChunk } = THREE;

/** Thin feathers let the low sun through. Added to the normal light loop, so shadows and sun colour still apply. */
const TRANSLUCENT = `#include <lights_physical_pars_fragment>
  void RE_Direct_Feather(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
    vec3 before = reflectedLight.directSpecular;
    RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
    // Down scatters light: without this the nape glares like wet plastic when the sun is ahead.
    reflectedLight.directSpecular = mix(before, reflectedLight.directSpecular, 0.35);
    // Barbs scatter forwards: a grazing sun still enters, and most comes out towards someone looking at the sun.
    float enter = saturate((0.15 - dot(geometryNormal, directLight.direction)) / 1.15);
    float ahead = pow2(pow2(saturate(-dot(geometryViewDir, directLight.direction))));
    vec3 filtered = mix(material.diffuseColor, sqrt(material.diffuseColor), 0.5) * vec3(${FILTER.map((v) => v.toFixed(3)).join(', ')});
    reflectedLight.directDiffuse += thin * enter * (0.35 + 1.15 * ahead) * directLight.color * filtered * RECIPROCAL_PI * ${THROUGH.toFixed(3)};
  }
  #undef RE_Direct
  #define RE_Direct RE_Direct_Feather`;

/** Structural colour shines back only where light hits it, so it lives in the light loop too and fades by itself in shade. */
const IRIDESCENT = `#include <lights_physical_pars_fragment>
  void RE_Direct_Neck(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
    vec3 before = reflectedLight.directSpecular;
    RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
    // Down scatters light: without this the nape glares like wet plastic when the sun is ahead.
    reflectedLight.directSpecular = mix(before, reflectedLight.directSpecular, 0.35);
    float facing = saturate(dot(geometryNormal, normalize(directLight.direction + geometryViewDir)));
    reflectedLight.directSpecular += gloss * film * directLight.color * saturate(dot(geometryNormal, directLight.direction)) * pow(facing, 9.0) * RECIPROCAL_PI * ${GLOSS.toFixed(3)};
  }
  #undef RE_Direct
  #define RE_Direct RE_Direct_Neck`;

/** Body, neck and head: vertex colours over a coat of contour feathers, with `sheen` marking the glossy neck. */
export function plumageMaterial(plumage: Plumage): THREE.MeshStandardMaterial {
  const coat = coatTextures();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, map: coat.map, normalMap: coat.normalMap, normalScale: new THREE.Vector2(0.24, 0.24) });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGloss = { value: plumage.gloss };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 sheen; varying vec2 vSheen;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSheen = sheen;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGloss; varying vec2 vSheen; float gloss; vec3 film;')
      .replace('#include <lights_physical_pars_fragment>', IRIDESCENT)
      // Each feather decides by its own random number (green) whether it still belongs to the glossy part, and only its middle (blue) shines.
      .replace('#include <map_fragment>', `vec4 coat = texture2D(map, vMapUv);
        diffuseColor.rgb *= coat.r;
        gloss = uGloss * smoothstep(0.0, 0.45, vSheen.x * 1.2 - coat.g * 0.3 - 0.08) * mix(0.6, 1.0, coat.b);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.58, saturate(gloss));')
      // A thin film over dark feathers. The hue slides with the viewing angle, mostly green up the neck and purple below.
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float look = saturate(dot(normal, normalize(vViewPosition)));
        float phase = vSheen.y * 0.6 + (1.0 - look) * 0.85 + (coat.g - 0.5) * 0.16;
        film = mix(vec3(0.03, 0.20, 0.17), vec3(0.18, 0.08, 0.20), smoothstep(0.36, 0.64, phase));
        film = mix(film, vec3(0.07, 0.24, 0.22), smoothstep(1.0, 1.3, phase));
        diffuseColor.rgb = mix(diffuseColor.rgb, film * 0.6, saturate(gloss * 0.28));`);
  };
  return material;
}

/** Instanced feathers. `band` holds start and end of the dark bar, how dark the tip gets, and the kind with a random fraction (see growFeathers). */
export function featherMaterial(plumage: Plumage): THREE.MeshStandardMaterial {
  const vane = vaneTextures();
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.8, side: THREE.DoubleSide, map: vane.map, normalMap: vane.normalMap, normalScale: new THREE.Vector2(0.8, 0.8),
    // Soft edges without sorting: a half transparent pixel covers half of its samples. The shadow pass cuts at one half by itself.
    alphaTest: 0.4, alphaToCoverage: true,
    // Coverage uses up the alpha value; the canvas must keep its own, or the page would shine through the edges.
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBar = { value: new THREE.Color(plumage.bar) };
    shader.uniforms.uLining = { value: new THREE.Color(plumage.lining) };
    shader.uniforms.uLook = { value: KINDS.map((kind) => new THREE.Vector4(...LOOK[kind])) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 band; uniform vec4 uLook[${KINDS.length}]; varying vec3 vBand; varying vec2 vVane; varying vec4 vLook; varying vec2 vSide;`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        float code = floor(band.w), left = step(7.5, code);
        int kind = int(code - left * 8.0 + 0.5);
        vBand = band.xyz; vVane = uv; vLook = uLook[kind];
        vSide = vec2(1.0 - 2.0 * left, kind == ${KINDS.indexOf('check')} ? 1.0 : 0.0);
        // Coverts take the light like one surface, not each like a little roof tile.
        objectNormal = normalize(mix(vec3(0.0, 1.0, 0.0), objectNormal, vLook.w));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uBar, uLining; varying vec3 vBand; varying vec2 vVane; varying vec4 vLook; varying vec2 vSide; float thin;')
      .replace('#include <lights_physical_pars_fragment>', TRANSLUCENT)
      .replace('#include <map_fragment>', `float across = vVane.x * 2.0 - 1.0, stiff = 1.0 - vLook.x;
        // The shaft of a flight feather runs closer to its outer edge. Same curve as vaneWidth, so the outline stays where it was.
        float rim = max(0.03, (0.42 + 0.58 * pow(clamp(vVane.y / 0.3, 0.0, 1.0), 0.7)) * sqrt(max(0.0, 1.0 - pow(max(0.0, (vVane.y - 0.74) / 0.26), 2.2))));
        float web = across * vSide.x - 0.32 * stiff * max(0.0, rim - across * across / rim);
        vec2 vaneUv = vec2(web * vSide.x * 0.5 + 0.5, vVane.y);
        vec4 vane = texture2D(map, vaneUv);
        float grain = mix(vane.r, vane.g, vLook.x);
        diffuseColor.rgb *= grain;
        diffuseColor.a = mix(vane.a, vane.b, vLook.x);`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // Dark outer web, pale hidden inner one.
        diffuseColor.rgb *= mix(1.0, mix(1.16, 0.82, smoothstep(-0.05, 0.05, web)), stiff);
        float along = vVane.y - abs(across) * 0.025 + (grain - 0.9) * 0.15;
        float bar = smoothstep(vBand.x - 0.045, vBand.x + 0.045, along) * (1.0 - smoothstep(vBand.y - 0.045, vBand.y + 0.045, along));
        // A chequered covert is dark with a pale notch at the end of the shaft.
        bar *= mix(1.0, smoothstep(0.0, 0.16, abs(across) - (vVane.y - 0.6) * 0.75), vSide.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, uBar * grain, bar * 0.95);
        diffuseColor.rgb *= 1.0 - vBand.z * smoothstep(0.15, 0.95, along);
        // Pale and silvery underneath.
        if (!gl_FrontFacing) diffuseColor.rgb = mix(diffuseColor.rgb, uLining * 0.75 * grain, 0.55 * (1.0 - bar * 0.7) * (1.0 - vBand.z * 0.6));
        diffuseColor.rgb *= 1.0 - vLook.z * (1.0 - smoothstep(0.3, 0.9, vVane.y));
        // The row above and the neighbours block the light nearer the quill.
        thin = vLook.y * smoothstep(0.25, 0.85, vVane.y);`)
      .replace('#include <alphatest_fragment>', `float blur = mix(clamp(fwidth(diffuseColor.a), 0.02, 0.5), 0.5, vLook.x);
        diffuseColor.a = smoothstep(0.5 - blur, 0.5 + blur, diffuseColor.a);
        if (diffuseColor.a < 0.02) discard;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.68, 0.92, vLook.x);')
      .replace('#include <normal_fragment_maps>', `${ShaderChunk.normal_fragment_maps.replaceAll('vNormalMapUv', 'vaneUv')}
        normal = normalize(mix(nonPerturbedNormal, normal, vLook.w));
        // Velvet: the loose ends of the barbs catch a little extra at a flat angle.
        diffuseColor.rgb *= 1.0 + 0.22 * vLook.x * pow2(1.0 - saturate(dot(normal, normalize(vViewPosition))));`);
  };
  return material;
}

/** One feather, 1 long (+z) and 1 wide, quill at the origin, slightly cupped. The texture cuts the exact outline. */
export function featherGeometry(): THREE.BufferGeometry {
  const rows = 8, cols = 4, position: number[] = [], uv: number[] = [], index: number[] = [];
  for (let j = 0; j <= rows; j++) {
    const t = j / rows, width = Math.min(1, Math.max(vaneWidth(t), vaneWidth(Math.max(0, t - 0.06))) + 0.05);
    for (let i = 0; i <= cols; i++) {
      const u = (i / cols - 0.5) * width;
      position.push(u, -u * u * 0.16 - t * t * 0.035, t);
      uv.push(u + 0.5, t);
      if (i < cols && j < rows) {
        const a = j * (cols + 1) + i, b = a + cols + 1;
        index.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}
