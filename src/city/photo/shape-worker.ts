import { prepareShape, type RawShape, type Shape } from './shape.ts';

self.onmessage = ({ data }: MessageEvent<RawShape & { id: number }>) => {
  const shape: Shape = prepareShape(data);
  self.postMessage({ id: data.id, shape }, { transfer: [shape.position.buffer, shape.normal.buffer, shape.index.buffer] });
};
