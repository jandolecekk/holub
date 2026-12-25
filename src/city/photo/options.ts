import type * as THREE from 'three';

/** Switches for the streaming research in docs/research/streaming.md. As they stand here, the game behaves as before. */
export const streaming = {
  /** How photos reach the graphics card: 'srgb' as before, 'linear' as plain bytes decoded in the shader, 'bc1' packed in a worker. */
  photos: 'srgb' as 'srgb' | 'linear' | 'bc1',
  /** Send a new tile completely one frame before it is shown, at most this many tiles and shadow shapes per frame. 0 is off. */
  perFrame: 0,
  /** Seconds the view is planned ahead of the flight. */
  ahead: 1.6,
  /** Measure distance to the whole way ahead, keep detail on a slow machine without a hard edge, and coarsen later than refine. */
  steady: false,
  /** Metres around the pigeon and the way ahead that are loaded in every direction, not only in view. 0 is off. */
  around: 0,
  /** Seconds a swap takes, dot by dot. 0 swaps at once. */
  fade: 0,
  /** Megabytes of tiles kept. */
  memory: 750,
  /** Known early, tiles of the loading screen can be sent before the first frame. */
  renderer: null as THREE.WebGLRenderer | null,
};
