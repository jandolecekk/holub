import * as THREE from 'three';

/** Warm edge light, so the pigeon stays readable against dark roofs with the sun behind it. */
const RIM = `
  float facing = clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0.0, 1.0);
  totalEmissiveRadiance += vec3(1.0, 0.62, 0.36) * pow(1.0 - facing, 3.0) * 0.22;`;

/** Body, neck and head. Vertex colours, plus an oil-slick neck where `sheen` is set. */
export function plumageMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float sheen; varying float vSheen; varying vec2 vScale;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSheen = sheen; vScale = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSheen; varying vec2 vScale;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 row = vec2(vScale.x * 22.0 + 0.5 * mod(floor(vScale.y * 16.0), 2.0), vScale.y * 16.0);
        vec2 inRow = fract(row) - vec2(0.5, 0.0);
        diffuseColor.rgb *= 1.0 - 0.16 * smoothstep(0.35, 0.55, length(inRow * vec2(1.0, 0.55)));
        float look = clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0.0, 1.0);
        float hue = look * 1.5 + inRow.y * 0.12 + vScale.y * 0.5;
        vec3 slick = mix(vec3(0.42, 0.08, 0.42), vec3(0.03, 0.42, 0.27), smoothstep(0.35, 1.15, hue));
        slick = mix(slick, vec3(0.10, 0.22, 0.52), smoothstep(1.25, 1.75, hue));
        diffuseColor.rgb = mix(diffuseColor.rgb, slick, vSheen);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.32, vSheen);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>${RIM}\ntotalEmissiveRadiance += slick * vSheen * 0.18;`);
  };
  return material;
}

/** Instanced feathers: `band` is where the dark bar starts and ends along the feather. */
export function featherMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 band; varying vec2 vBand; varying vec2 vVane;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBand = band; vVane = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vBand; varying vec2 vVane;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float bar = smoothstep(vBand.x - 0.03, vBand.x + 0.03, vVane.y) * (1.0 - smoothstep(vBand.y - 0.03, vBand.y + 0.03, vVane.y));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.022, 0.024, 0.034), bar);
        float across = abs(vVane.x - 0.5) * 2.0;
        diffuseColor.rgb *= 1.0 - 0.28 * smoothstep(0.7, 1.0, across) - 0.2 * (1.0 - smoothstep(0.0, 0.09, across));
        diffuseColor.rgb *= 0.95 + 0.05 * sin((vVane.y * 60.0) + across * 9.0);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>${RIM}`);
  };
  return material;
}

/** One feather, 1 long (+z) and 1 wide, quill at the origin, slightly cupped, with a round tip. */
export function featherGeometry(): THREE.BufferGeometry {
  const rows = 8, cols = 4, position: number[] = [], uv: number[] = [], index: number[] = [];
  for (let j = 0; j <= rows; j++) {
    const t = j / rows, tip = Math.sqrt(Math.max(0, 1 - Math.max(0, (t - 0.72) / 0.28) ** 2));
    const width = (0.45 + 0.55 * Math.min(1, t / 0.35)) * Math.max(tip, 0.04);
    for (let i = 0; i <= cols; i++) {
      const u = i / cols - 0.5;
      position.push(u * width, -u * u * 0.14 - t * t * 0.03, t);
      uv.push(i / cols, t);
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
