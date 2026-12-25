import * as THREE from 'three';
import type { HeightField } from '../city/height-field.ts';
import { SHADOW_LAYER } from '../city/photo/photo-mesh.ts';
import { on } from '../game/events.ts';
import { getQuality } from '../game/settings.ts';
import { SUN, installAtmosphere, shade } from './atmosphere.ts';
import { Finish } from './finish.ts';
import { makeShadeMap } from './shade-map.ts';
import { createSky } from './sky.ts';

/** Sharp shadows reach `reach` metres around the player; further on the shade map of the whole town takes over. */
const LEVELS = {
  low: { shadow: 1024, reach: 90, contact: false, glow: false },
  medium: { shadow: 2048, reach: 140, contact: true, glow: true },
  high: { shadow: 4096, reach: 190, contact: true, glow: true },
} as const;

/** The evening: sun, sky, shadows and the finish of the picture. */
export class Sunset {
  readonly direction: THREE.Vector3 = SUN;
  readonly finish = new Finish();
  private readonly sun = new THREE.DirectionalLight(new THREE.Color(1, 0.481, 0.185), 8.6);
  private readonly sky: THREE.Mesh;

  /** Loads the sky. The renderer has to be made with `outputBufferType: HalfFloatType`. */
  static async create(scene: THREE.Scene, renderer: THREE.WebGLRenderer, heights: HeightField) {
    installAtmosphere();
    makeShadeMap(heights);
    return new Sunset(scene, renderer, await createSky());
  }

  private constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, sky: THREE.Mesh) {
    renderer.toneMapping = THREE.CustomToneMapping;
    this.sky = sky;

    // The same sky shows up in the river, in car paint and windows.
    const pmrem = new THREE.PMREMGenerator(renderer), skyScene = new THREE.Scene();
    skyScene.add(this.sky);
    scene.environment = pmrem.fromScene(skyScene, 0, 1, 20000).texture;
    scene.environmentIntensity = 0.9;
    pmrem.dispose();

    scene.add(this.sky, this.sun, this.sun.target);
    scene.fog = new THREE.Fog(0xd8a070); // switches the haze on; atmosphere.ts decides how it looks

    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0005; this.sun.shadow.normalBias = 0.4;
    const camera = this.sun.shadow.camera;
    camera.layers.enable(SHADOW_LAYER);
    camera.near = 1; camera.far = 1600;

    this.sky.onBeforeRender = (_renderer, _scene, camera) => this.finish.through(camera);
    renderer.setEffects([this.finish]);
    this.apply();
    on('quality', () => this.apply());
  }

  /** May run in the middle of a flight. Nothing is compiled again, only sizes and passes change. */
  private apply() {
    const level = LEVELS[getQuality()], { shadow } = this.sun, camera = shadow.camera;
    if (shadow.mapSize.x !== level.shadow) { shadow.mapSize.set(level.shadow, level.shadow); shadow.map?.dispose(); shadow.map = null; }
    camera.left = camera.bottom = -level.reach; camera.right = camera.top = level.reach; camera.updateProjectionMatrix();
    shade.uFarShade.value = level.reach * 0.92;
    this.finish.contact = level.contact; this.finish.glow = level.glow;
  }

  /** Keeps the sharp shadows around the player. Snapping to dots of the shadow map stops edges from crawling. */
  follow(target: THREE.Vector3, camera: THREE.Vector3) {
    const { shadow } = this.sun, dot = ((shadow.camera.right - shadow.camera.left) / shadow.mapSize.x) * 8;
    // Snap in the plane of the shadow map, not in the world: only then every dot stays on its spot.
    const side = SIDE.dot(target), up = UP.dot(target), along = SUN.dot(target);
    this.sun.target.position.copy(SIDE).multiplyScalar(Math.round(side / dot) * dot).addScaledVector(UP, Math.round(up / dot) * dot).addScaledVector(SUN, Math.round(along / 8) * 8);
    this.sun.position.copy(this.sun.target.position).addScaledVector(SUN, 800);
    this.sky.position.copy(camera);
  }
}

const SIDE = new THREE.Vector3(0, 1, 0).cross(SUN).normalize(), UP = SUN.clone().cross(SIDE).normalize();
