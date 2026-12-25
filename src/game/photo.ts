import * as THREE from 'three';
import type { City } from '../city/load.ts';
import type { Flight } from '../pigeon/flight.ts';
import type { TargetKind } from './events.ts';
import type { ScoredHit } from './round.ts';

const WIDTH = 960, HEIGHT = 640, ASPECT = WIDTH / HEIGHT, HALF_VIEW = Math.tan(THREE.MathUtils.degToRad(21));
/** Let the target react before the picture is taken. */
const DELAY = 0.35;
const DISTANCE: Record<TargetKind, number> = { tourist: 5, car: 9, tram: 15, terrace: 9, statue: 8, wedding: 9 };

/** A reporter who stands in the right place for the best hit. Costs one extra frame per picture. */
export class Reporter {
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 12000);
  private readonly print = Object.assign(document.createElement('canvas'), { width: WIDTH, height: HEIGHT });
  private readonly renderer: THREE.WebGLRenderer; private readonly scene: THREE.Scene; private readonly city: City;
  private best = 0; private order: { hit: ScoredHit; wait: number } | null = null;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, city: City) { this.renderer = renderer; this.scene = scene; this.city = city; }

  reset() { this.best = 0; this.order = null; }

  assign(hit: ScoredHit) {
    if (hit.points <= this.best) return;
    this.best = hit.points;
    this.order = { hit, wait: DELAY };
  }

  /** Call before the normal frame is drawn, which then covers the picture on screen. */
  update(flight: Flight, dt: number) {
    if (!this.order) return;
    this.order.wait -= dt;
    if (this.order.wait <= 0) this.shootHit(flight);
  }

  /** The finished picture in newsprint grey. */
  develop(flight: Flight): HTMLCanvasElement {
    if (this.order) this.shootHit(flight);
    if (!this.best) this.shootPortrait(flight);
    const context = this.print.getContext('2d')!, image = context.getImageData(0, 0, WIDTH, HEIGHT), { data } = image;
    const levels = new Uint32Array(256);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
      levels[data[i]]++;
    }
    const dark = percentile(levels, 0.02), light = Math.max(dark + 40, percentile(levels, 0.98));
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const x = p % WIDTH, y = (p / WIDTH) | 0;
      const dots = Math.sin((x + y) * 0.9) * Math.sin((x - y) * 0.9) * 0.11;
      const v = Math.min(1, Math.max(0, (data[i] - dark) / (light - dark) + dots));
      data[i] = 30 + v * 182; data[i + 1] = 28 + v * 181; data[i + 2] = 31 + v * 168; data[i + 3] = 255;
    }
    context.putImageData(image, 0, 0);
    return this.print;
  }

  private shootHit(flight: Flight) {
    const { hit } = this.order!, away = Math.atan2(hit.x - flight.x, hit.z - flight.z);
    this.order = null;
    // Opposite the pigeon, so the culprit is in the background. If a wall is in the way, walk around.
    let distance = DISTANCE[hit.kind], angle = away;
    search: for (const near of [1, 0.6]) for (const turn of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.4, -2.4, Math.PI]) {
      if (!this.clear(hit, away + turn, DISTANCE[hit.kind] * near)) continue;
      distance = DISTANCE[hit.kind] * near; angle = away + turn;
      break search;
    }
    const x = hit.x + Math.sin(angle) * distance, z = hit.z + Math.cos(angle) * distance;
    this.camera.position.set(x, Math.max(hit.y + distance * 0.22, this.city.heights.surface(x, z, hit.y + 2) + 1.2), z);
    this.shoot(new THREE.Vector3(hit.x, hit.y + distance * 0.12, hit.z));
  }

  private shootPortrait(f: Flight) {
    const angle = f.yaw + 0.5;
    this.camera.position.set(f.x + Math.sin(angle) * 1.5, f.y + 0.25, f.z - Math.cos(angle) * 1.5);
    this.shoot(new THREE.Vector3(f.x, f.y + 0.05, f.z));
  }

  private clear(hit: ScoredHit, angle: number, distance: number): boolean {
    for (let step = 0.3; step <= 1.01; step += 0.175) {
      const reach = step * distance, y = hit.y + 0.6 + reach * 0.22;
      if (this.city.heights.surface(hit.x + Math.sin(angle) * reach, hit.z + Math.cos(angle) * reach, y) > y) return false;
    }
    return true;
  }

  private shoot(target: THREE.Vector3) {
    const { camera, renderer } = this, { width, height } = renderer.domElement;
    const cropWidth = Math.min(width, height * ASPECT), cropHeight = cropWidth / ASPECT;
    camera.aspect = width / height;
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan((HALF_VIEW * height) / cropHeight));
    camera.updateProjectionMatrix();
    camera.lookAt(target);
    // Aiming marks, speech bubbles and inset pictures belong to the player's screen: userData.playerOnly keeps them out.
    const hidden: THREE.Object3D[] = [];
    this.scene.traverseVisible((object) => { if (object.userData.playerOnly || object instanceof THREE.Sprite) hidden.push(object); });
    for (const object of hidden) object.visible = false;
    renderer.render(this.scene, camera);
    for (const object of hidden) object.visible = true;
    this.print.getContext('2d')!
      .drawImage(renderer.domElement, (width - cropWidth) / 2, (height - cropHeight) / 2, cropWidth, cropHeight, 0, 0, WIDTH, HEIGHT);
  }
}

function percentile(levels: Uint32Array, share: number): number {
  const wanted = WIDTH * HEIGHT * share;
  for (let level = 0, seen = 0; level < 256; level++) if ((seen += levels[level]) >= wanted) return level;
  return 255;
}
