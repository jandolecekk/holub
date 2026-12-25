import * as THREE from 'three';
import { SHADOW_LAYER } from '../city/photo/photo-mesh.ts';
import { SUN, installAtmosphere } from './atmosphere.ts';
import { createSky } from './sky.ts';

const SHADOW_REACH = 260;

export class Sunset {
  readonly direction = SUN;
  private readonly sun = new THREE.DirectionalLight(0xffb173, 5.2);
  private readonly sky: THREE.Mesh;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    installAtmosphere();
    renderer.toneMapping = THREE.CustomToneMapping;
    this.sky = createSky();

    // The same sky lights the city and shows up in the river and windows.
    const pmrem = new THREE.PMREMGenerator(renderer), skyScene = new THREE.Scene();
    skyScene.add(this.sky);
    scene.environment = pmrem.fromScene(skyScene, 0, 1, 20000).texture;
    scene.environmentIntensity = 0.8;
    pmrem.dispose();

    scene.add(this.sky, this.sun, this.sun.target, new THREE.HemisphereLight(0xa9acc4, 0x6b4a3a, 0.9));
    scene.fog = new THREE.Fog(0xc9744a); // switches the haze on; atmosphere.ts decides how it looks

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.6;
    const camera = this.sun.shadow.camera;
    camera.layers.enable(SHADOW_LAYER);
    camera.left = camera.bottom = -SHADOW_REACH; camera.right = camera.top = SHADOW_REACH;
    camera.near = 1; camera.far = 1600;
  }

  /** Keeps the shadowed area around the player. Snapping stops shadow edges from shimmering. */
  follow(target: THREE.Vector3, camera: THREE.Vector3) {
    const step = 8;
    this.sun.target.position.set(Math.round(target.x / step) * step, Math.round(target.y / step) * step, Math.round(target.z / step) * step);
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.direction, 800);
    this.sky.position.copy(camera);
  }
}
