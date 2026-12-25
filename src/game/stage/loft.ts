import * as THREE from 'three';
import { PigeonModel } from '../../pigeon/model.ts';
import { VARIANTS } from '../../pigeon/variants.ts';
import type { Bird, BirdId } from '../career-types.ts';

const SHADOW = new THREE.MeshBasicMaterial({ color: 0x130e16 });

/** Keeps one model per kind of pigeon. A model takes about 0.2 s to make, so they are made when nothing moves. */
export class Loft {
  current: PigeonModel;
  private readonly scene: THREE.Scene; private readonly birds: readonly Bird[];
  private readonly models = new Map<string, PigeonModel>();
  private readonly painted = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();

  constructor(scene: THREE.Scene, birds: readonly Bird[], first: BirdId) {
    this.scene = scene; this.birds = birds;
    this.current = this.model(first);
    this.current.object.visible = true;
  }

  /** The player's own bird from now on. */
  use(id: BirdId) {
    const next = this.model(id);
    if (next === this.current) return;
    this.current.object.visible = false;
    this.current = next;
    next.object.visible = true;
    this.shade(next, false);
  }

  /** A model to sit beside the player's. Birds that share a look share the model too. */
  model(id: BirdId): PigeonModel {
    const { variant } = this.birds.find((bird) => bird.id === id)!;
    let model = this.models.get(variant);
    if (!model) {
      model = new PigeonModel(VARIANTS.find((one) => one.id === variant) ?? VARIANTS[0]);
      model.object.visible = false;
      this.models.set(variant, model);
      this.scene.add(model.object);
    }
    return model;
  }

  /** Makes the next missing model. False when all are there. */
  prepare(): boolean {
    const missing = this.birds.find((bird) => !this.models.has(bird.variant));
    if (missing) this.model(missing.id);
    return missing !== undefined;
  }

  /** Locked birds are only a dark outline. */
  shade(model: PigeonModel, dark: boolean) {
    model.object.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      if (!this.painted.has(part)) this.painted.set(part, part.material);
      part.material = dark ? SHADOW : this.painted.get(part)!;
    });
  }
}
