import * as THREE from 'three';

/** A painted evening sky: warm around the sun, violet away from it, with thin lit clouds. */
export function createSky(sun: THREE.Vector3): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uSun: { value: sun } },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform vec3 uSun; varying vec3 vDir;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; } return v; }
      void main() {
        vec3 d = normalize(vDir);
        float up = max(d.y, 0.0), facing = dot(d, uSun);
        float side = dot(normalize(d.xz + 1e-5), normalize(uSun.xz)) * 0.5 + 0.5;
        vec3 horizon = mix(vec3(0.46, 0.27, 0.34), vec3(1.25, 0.46, 0.13), pow(side, 2.0));
        vec3 middle = mix(vec3(0.27, 0.23, 0.42), vec3(0.88, 0.42, 0.29), pow(side, 2.5));
        vec3 color = mix(horizon, middle, smoothstep(0.0, 0.22, up));
        color = mix(color, vec3(0.10, 0.17, 0.38), smoothstep(0.12, 0.75, up));
        // Below the horizon: evening haze where the map ends.
        color = mix(color, horizon * vec3(0.62, 0.60, 0.72), smoothstep(0.0, 0.3, -d.y));
        vec2 p = d.xz / (up + 0.13);
        float cloud = smoothstep(0.48, 0.78, fbm(p * vec2(0.9, 1.7) + 3.0)) * smoothstep(0.02, 0.14, up);
        vec3 cloudColor = mix(vec3(0.42, 0.27, 0.38), vec3(1.7, 0.66, 0.30), pow(side, 1.5));
        color = mix(color, cloudColor, cloud * 0.7);
        float near = max(facing, 0.0);
        color += vec3(1.0, 0.42, 0.12) * (pow(near, 14.0) * 0.45 + pow(near, 180.0) * 1.3);
        color += vec3(14.0, 8.0, 3.6) * smoothstep(0.99968, 0.99985, facing);
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(8000, 48, 32), material);
  mesh.frustumCulled = false; mesh.renderOrder = -1;
  return mesh;
}
