import { makeLevels, type Level } from './picture.ts';

export interface PictureJob { id: number; jpeg: ArrayBuffer; packed: boolean }
export interface PictureAnswer { id: number; levels: Level[]; error?: string }

let canvas: OffscreenCanvas | null = null, pen: OffscreenCanvasRenderingContext2D | null = null;
self.onmessage = async ({ data: { id, jpeg, packed } }: MessageEvent<PictureJob>) => {
  try {
    const picture = await createImageBitmap(new Blob([jpeg], { type: 'image/jpeg' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), { width, height } = picture;
    if (!pen || canvas!.width !== width || canvas!.height !== height) { canvas = new OffscreenCanvas(width, height); pen = canvas.getContext('2d', { willReadFrequently: true, alpha: false })!; }
    pen.drawImage(picture, 0, 0); picture.close();
    const levels = makeLevels(pen.getImageData(0, 0, width, height).data, width, height, packed);
    self.postMessage({ id, levels } satisfies PictureAnswer, { transfer: levels.map((l) => l.data.buffer) });
  } catch (error) { self.postMessage({ id, levels: [], error: String(error) } satisfies PictureAnswer); }
};
