import type * as THREE from 'three';

/** Reads single points of an aerial image that covers `width` x `depth` metres around the origin. */
export function aerialReader(ortho: THREE.Texture, width: number, depth: number) {
  const image = ortho.image as HTMLImageElement, canvas = document.createElement('canvas');
  // Two metres per pixel: enough for a roof or a tree crown, and it averages out the noise.
  canvas.width = Math.min(image.width, Math.round(width / 2)); canvas.height = Math.round((canvas.width * depth) / width);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  /** Red, green and blue from 0 to 255, or null outside the image. */
  return (x: number, z: number): [number, number, number] | null => {
    const c = Math.floor((x / width + 0.5) * canvas.width), r = Math.floor((z / depth + 0.5) * canvas.height);
    if (c < 0 || r < 0 || c >= canvas.width || r >= canvas.height) return null;
    const at = (r * canvas.width + c) * 4;
    return [data[at], data[at + 1], data[at + 2]];
  };
}
