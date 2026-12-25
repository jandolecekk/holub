import * as THREE from 'three';
import { SUN, horizonGlsl } from './atmosphere.ts';
import skyUrl from './sky.jpg';

const flat = Math.hypot(SUN.x, SUN.z), f = (v: number) => v.toFixed(5);

const fetchPicture = async () => createImageBitmap(await (await fetch(skyUrl)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
let coming: ReturnType<typeof fetchPicture> | null = null;
/** Starts the download early; createSky() takes it from there. */
export function fetchSky(): void { coming ??= fetchPicture(); coming.catch(() => {}); }

/** Real evening clouds, turned so that their sun stands where ours does, on top of the haze colour at the horizon. */
export async function createSky(): Promise<THREE.Mesh> {
  fetchSky();
  const picture = new THREE.Texture(await coming as never);
  picture.flipY = false; picture.wrapS = THREE.RepeatWrapping; picture.minFilter = THREE.LinearMipmapLinearFilter; picture.needsUpdate = true;
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { uSky: { value: picture } },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      varying vec3 vDir; uniform sampler2D uSky;
      ${horizonGlsl}
      /** The picture holds the square root of c / (1 + c), for directions above the horizon. */
      vec3 skyColor(vec3 d) {
        float turn = atan(dot(d.xz, vec2(${f(-SUN.z / flat)}, ${f(SUN.x / flat)})), dot(d.xz, vec2(${f(SUN.x / flat)}, ${f(SUN.z / flat)})));
        vec3 e = min(textureLod(uSky, vec2(turn * 0.15915494 + 0.5, 1.0 - asin(clamp(d.y, 0.0, 1.0)) * 0.63661977), 0.0).rgb, vec3(0.985));
        e *= e;
        return e / (1.0 - e);
      }
      void main() {
        vec3 d = normalize(vDir), low = horizonColor(towardsSun(d)), c = mix(low, skyColor(d), smoothstep(0.0, 0.06, d.y));
        float near = max(dot(d, SUN), 0.0);
        c += vec3(1.0, 0.50, 0.18) * (pow(near, 14.0) * 0.45 + pow(near, 220.0) * 1.5) + vec3(40.0, 26.0, 13.0) * smoothstep(0.99996, 0.999985, near);
        gl_FragColor = vec4(min(c, vec3(60.0)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(8000, 48, 32), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10; // last, so it is only painted where nothing covers it
  return mesh;
}
