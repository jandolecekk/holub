import * as THREE from 'three';

/**
 * Starts building the shaders of everything in the scene. The browser does that beside this thread, so call it early.
 * The scene is drawn into a buffer in full light range and gets its film curve at the end. Shaders are different ones
 * for that, and compile() only knows it when such a buffer is set.
 */
export async function buildShaders(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): Promise<void> {
  const { toneMapping } = renderer, buffer = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  renderer.setRenderTarget(buffer); renderer.toneMapping = THREE.NoToneMapping;
  const built = renderer.compileAsync(scene, camera);
  renderer.setRenderTarget(null); renderer.toneMapping = toneMapping;
  // Whatever is not ready by then is waited for when it is first drawn. Better a hitch than a loading screen without end.
  await Promise.race([built, new Promise((resolve) => setTimeout(resolve, 6000))]);
  buffer.dispose();
}

/**
 * Gets everything in the scene ready behind the loading screen, so nothing freezes when it is first seen in flight.
 * `skip` looks after itself, as the streamed city does.
 */
export async function warmUp(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, skip: THREE.Object3D): Promise<void> {
  await buildShaders(renderer, scene, camera);
  // Then one picture with everything in it, also what is hidden or behind the camera: shapes, photos and shadows.
  const undo: (() => void)[] = [], visit = (object: THREE.Object3D) => {
    if (object === skip) return;
    const { visible, frustumCulled } = object;
    // Lights would change the shaders of everything else.
    if (!(object as THREE.Light).isLight) object.visible = true;
    object.frustumCulled = false;
    undo.push(() => { object.visible = visible; object.frustumCulled = frustumCulled; });
    object.children.forEach(visit);
  };
  visit(scene);
  renderer.render(scene, camera);
  for (const back of undo) back();
}
