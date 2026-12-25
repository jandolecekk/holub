import { packBc1 } from './bc1.ts';

/** Unpacks a JPEG and packs it for the graphics card, away from the thread that draws. */
let canvas: OffscreenCanvas | null = null, pen: OffscreenCanvasRenderingContext2D | null = null;
self.onmessage = async ({ data: { id, jpeg } }: MessageEvent<{ id: number; jpeg: ArrayBuffer }>) => {
  try {
    const picture = await createImageBitmap(new Blob([jpeg], { type: 'image/jpeg' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), { width, height } = picture;
    if (!pen || canvas!.width !== width || canvas!.height !== height) { canvas = new OffscreenCanvas(width, height); pen = canvas.getContext('2d', { willReadFrequently: true, alpha: false }); }
    pen!.drawImage(picture, 0, 0); picture.close();
    const from = performance.now(), blocks = packBc1(pen!.getImageData(0, 0, width, height).data, width, height);
    self.postMessage({ id, width, height, blocks, took: performance.now() - from }, { transfer: [blocks.buffer] });
  } catch (error) { self.postMessage({ id, error: String(error) }); }
};
