import * as THREE from 'three';
import type { Flight, Surroundings } from './flight.ts';

export class ChaseCamera {
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.1, 12000);
  private readonly aim = new THREE.Vector3();
  private started = false;

  update(f: Flight, world: Surroundings, dt: number) {
    const back = f.perched ? 3 : 3.6 + f.speed * 0.045, pitch = f.pitch * 0.65;
    const sin = Math.sin(f.yaw), cos = Math.cos(f.yaw), level = Math.cos(pitch) * back;
    const wanted = new THREE.Vector3(f.x - sin * level, f.y + 1.05 - Math.sin(pitch) * back, f.z + cos * level);
    const aim = new THREE.Vector3(f.x + sin * 5, f.y + 0.45 + Math.sin(pitch) * 5, f.z - cos * 5);
    const { position } = this.camera, follow = this.started ? 1 - Math.exp(-9 * dt) : 1;
    position.lerp(wanted, follow);
    this.aim.lerp(aim, this.started ? 1 - Math.exp(-12 * dt) : 1);
    position.y = Math.max(position.y, world.surface(position.x, position.z, position.y) + 0.5);
    this.camera.lookAt(this.aim);
    this.camera.rotateZ(-f.roll * 0.18);
    const fov = 60 + THREE.MathUtils.clamp((f.speed - 14) / 28, 0, 1) * 22;
    this.camera.fov += (fov - this.camera.fov) * (1 - Math.exp(-4 * dt));
    this.camera.updateProjectionMatrix();
    this.started = true;
  }

  reset() { this.started = false; }
}
