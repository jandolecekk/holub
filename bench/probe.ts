/** Times the graphics calls that move data or build shaders. Time on the main thread only; the GPU process shows up in the frame time. */
export interface Tally { ms: number; calls: number; bytes: number }
export function probe(gl: WebGL2RenderingContext) {
  const groups: Record<string, string[]> = {
    texture: ['texImage2D', 'texSubImage2D', 'texSubImage3D', 'texStorage2D', 'texStorage3D', 'compressedTexSubImage2D', 'compressedTexSubImage3D', 'generateMipmap'],
    buffer: ['bufferData', 'bufferSubData'], shader: ['compileShader', 'linkProgram', 'getProgramParameter', 'getProgramInfoLog', 'getShaderInfoLog', 'getActiveUniform', 'getUniformLocation'],
    remove: ['deleteTexture', 'deleteBuffer', 'deleteProgram', 'deleteVertexArray'],
  };
  const tally: Record<string, Tally> = {};
  for (const [group, names] of Object.entries(groups)) {
    const t = (tally[group] = { ms: 0, calls: 0, bytes: 0 });
    for (const name of names) {
      const raw = (gl as never)[name] as (...a: unknown[]) => unknown;
      (gl as never as Record<string, unknown>)[name] = (...a: unknown[]) => {
        const from = performance.now(), result = raw.apply(gl, a);
        t.ms += performance.now() - from; t.calls++;
        for (const x of a) { if (ArrayBuffer.isView(x)) t.bytes += x.byteLength; else if (x instanceof ImageBitmap) t.bytes += x.width * x.height * 4; }
        return result;
      };
    }
  }
  return { tally, take() { const out: Record<string, Tally> = {}; for (const k in tally) { out[k] = { ...tally[k] }; Object.assign(tally[k], { ms: 0, calls: 0, bytes: 0 }); } return out; } };
}
