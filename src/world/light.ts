import * as THREE from 'three';
import { createSky } from './sky.ts';

/** Midsummer sunset over Prague Castle: compass bearing and height above the horizon. */
const BEARING = 288, ELEVATION = 9;
const SHADOW_REACH = 260;

export class Sunset {
  readonly direction: THREE.Vector3;
  private readonly sun = new THREE.DirectionalLight(0xffb173, 5.2);
  private readonly sky: THREE.Mesh;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    const bearing = THREE.MathUtils.degToRad(BEARING), elevation = THREE.MathUtils.degToRad(ELEVATION);
    this.direction = new THREE.Vector3(
      Math.sin(bearing) * Math.cos(elevation), Math.sin(elevation), -Math.cos(bearing) * Math.cos(elevation),
    );

    this.sky = createSky(this.direction);

    // The same sky lights the city and shows up in the river and windows.
    const pmrem = new THREE.PMREMGenerator(renderer), skyScene = new THREE.Scene();
    skyScene.add(this.sky);
    scene.environment = pmrem.fromScene(skyScene, 0, 1, 20000).texture;
    scene.environmentIntensity = 0.8;
    pmrem.dispose();

    scene.add(this.sky, this.sun, this.sun.target, new THREE.HemisphereLight(0x9fb0d8, 0x6b4a3a, 0.9));
    scene.fog = new THREE.Fog(0xc9744a, 350, 3600);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.6;
    const camera = this.sun.shadow.camera;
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
