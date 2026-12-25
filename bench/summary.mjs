import { readFileSync } from 'node:fs';

const at = (list, q) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * q))];
const spread = (list) => `median ${at(list, 0.5).toFixed(1)}  p95 ${at(list, 0.95).toFixed(1)}  p99 ${at(list, 0.99).toFixed(1)}  worst ${Math.max(...list).toFixed(1)}`;
export function summary(r) {
  const f = r.frames, cost = r.clock === 'raf' ? f.map((x) => x.interval) : f.map((x) => x.work + x.blocked), lines = [];
  const swaps = f.flatMap((x) => x.swaps), hard = swaps.filter((s) => !s.faded), big = hard.filter((s) => s.share > 0.005), mb = (v) => (v / 1e6).toFixed(0);
  lines.push(`${r.name}  [${r.page.join(' ')}] ${r.clock}, ${f.length} frames, ${r.size.join('x')}, ${r.visible}, processor idle before ${(r.loadBefore * 100).toFixed(0)} %, after ${(r.loadAfter * 100).toFixed(0)} %, ${r.mbit} Mbit/s + ${r.delay} ms, ${r.gpu}`);
  lines.push(`  ${r.clock === 'raf' ? 'between frames' : 'frame + blocked'} ms: ${spread(cost)}  over 20 ms: ${cost.filter((v) => v > 20).length}`);
  lines.push(`  js ms: ${spread(f.map((x) => x.js))}   of it city update: ${spread(f.map((x) => x.update))}`);
  if (r.clock !== 'raf') lines.push(`  waiting for gpu ms: ${spread(f.map((x) => x.work - x.js))}   blocked between: ${spread(f.map((x) => x.blocked))}`);
  for (const k of Object.keys(f[0].gl)) lines.push(`  gl ${k}: total ${f.reduce((s, x) => s + x.gl[k].ms, 0).toFixed(0)} ms, worst frame ${Math.max(...f.map((x) => x.gl[k].ms)).toFixed(1)} ms, ${mb(f.reduce((s, x) => s + x.gl[k].bytes, 0))} MB, most in a frame ${(Math.max(...f.map((x) => x.gl[k].bytes)) / 1e6).toFixed(1)} MB, calls ${f.reduce((s, x) => s + x.gl[k].calls, 0)}`);
  lines.push(`  swaps within 120 m: ${swaps.length}, hard ${hard.length}, hard over 0.5 % of near view ${big.length}, over 2+ levels ${hard.filter((s) => Math.abs(s.to - s.from) > 1).length}, to coarser ${hard.filter((s) => s.to < s.from).length}; frames with near blur ${f.filter((x) => x.nearBlur).length}`);
  lines.push(`  loading ${(r.ready / 1000).toFixed(1)} s, ${mb(r.bytesLoaded)} MB of tiles; whole run ${mb(r.server.bytes)} MB sent, ${r.server.requests} requests, ${r.server.fetched} from the real service; tile memory ${mb(r.peak)} MB, processes ${mb(r.rss)} MB, heap ${mb(r.heap ?? 0)} MB; draws median ${at(f.map((x) => x.draws), 0.5)}, triangles median ${(at(f.map((x) => x.triangles), 0.5) / 1e6).toFixed(2)} M`);
  return lines.join('\n');
}
if (import.meta.url === `file://${process.argv[1]}`) for (const file of process.argv.slice(2)) console.log(summary(JSON.parse(readFileSync(file, 'utf8'))));
