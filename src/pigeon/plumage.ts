import * as THREE from 'three';
import type { Plumage } from './variants.ts';
import { coatTextures, vaneTextures, vaneWidth } from './textures.ts';

/** Thin feathers let the low sun through. Added to the normal light loop, so shadows and sun colour still apply. */
const TRANSLUCENT = `#include <lights_physical_pars_fragment>
  void RE_Direct_Feather(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
    RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
    float through = saturate(-dot(geometryNormal, directLight.direction));
    reflectedLight.directDiffuse += through * directLight.color * material.diffuseColor * vec3(1.0, 0.86, 0.7) * RECIPROCAL_PI * 0.38;
  }
  #undef RE_Direct
  #define RE_Direct RE_Direct_Feather`;

/** Body, neck and head: vertex colours over a coat of contour feathers, with `sheen` marking the glossy neck. */
export function plumageMaterial(plumage: Plumage): THREE.MeshStandardMaterial {
  const coat = coatTextures();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, map: coat.map, normalMap: coat.normalMap, normalScale: new THREE.Vector2(0.32, 0.32) });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGloss = { value: plumage.gloss };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 sheen; varying vec2 vSheen;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSheen = sheen;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGloss; varying vec2 vSheen; float gloss;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\ngloss = uGloss * vSheen.x * smoothstep(0.7, 1.0, sampledDiffuseColor.r);\nroughnessFactor = mix(roughnessFactor, 0.46, vSheen.x);')
      // Structural colour: a thin film over dark feathers. The hue slides with the viewing angle, green above and purple below.
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float look = saturate(dot(normal, normalize(vViewPosition)));
        float phase = vSheen.y * 0.62 + (1.0 - look) * 0.75 + sampledDiffuseColor.g * 0.12;
        vec3 film = mix(vec3(0.07, 0.27, 0.19), vec3(0.23, 0.11, 0.24), smoothstep(0.25, 0.72, phase));
        film = mix(film, vec3(0.10, 0.30, 0.34), smoothstep(0.95, 1.25, phase));
        diffuseColor.rgb = mix(diffuseColor.rgb, film, gloss * 0.6);`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = gloss * 0.3;');
  };
  return material;
}

/** Instanced feathers. `band` holds start and end of the dark bar, how dark the tip gets and a random number. */
export function featherMaterial(plumage: Plumage): THREE.MeshStandardMaterial {
  const vane = vaneTextures();
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.74, side: THREE.DoubleSide, map: vane.map, normalMap: vane.normalMap, normalScale: new THREE.Vector2(0.5, 0.5), alphaTest: 0.4,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBar = { value: new THREE.Color(plumage.bar) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 band; varying vec4 vBand; varying vec2 vVane;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBand = band; vVane = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uBar; varying vec4 vBand; varying vec2 vVane;')
      .replace('#include <lights_physical_pars_fragment>', TRANSLUCENT)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // The bar follows the barbs, so its edge is a soft, slightly ragged chevron.
        float along = vVane.y - abs(vVane.x - 0.5) * 0.10 + (sampledDiffuseColor.r - 0.85) * 0.22 + (vBand.w - 0.5) * 0.05;
        float bar = smoothstep(vBand.x - 0.05, vBand.x + 0.05, along) * (1.0 - smoothstep(vBand.y - 0.05, vBand.y + 0.05, along));
        float grain = sampledDiffuseColor.r;
        diffuseColor.rgb = mix(diffuseColor.rgb, uBar * grain, bar * 0.94);
        diffuseColor.rgb *= 1.0 - vBand.z * smoothstep(0.15, 0.95, along);
        // The outer web of a feather is darker than the hidden inner one, and wings are pale underneath.
        if (!gl_FrontFacing) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.50, 0.51, 0.54) * grain, 0.62 * (1.0 - bar * 0.7) * (1.0 - vBand.z * 0.6));`);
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
