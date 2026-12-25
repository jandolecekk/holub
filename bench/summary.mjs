import { readFileSync } from 'node:fs';

export const at = (list, q) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * q))];
const spread = (list) => `median ${at(list, 0.5).toFixed(1)}  p95 ${at(list, 0.95).toFixed(1)}  p99 ${at(list, 0.99).toFixed(1)}  worst ${Math.max(...list).toFixed(1)}`, mb = (v) => (v / 1e6).toFixed(0);
/** One flight in a few lines. The title is counted apart from the flight. */
export function summary(r) {
  const f = r.frames.filter((x) => !x.title), title = r.frames.filter((x) => x.title), over = (list) => list.filter((x) => x.interval > 20).length, swaps = f.flatMap((x) => x.swaps), hard = swaps.filter((s) => !s.faded);
  return [
    `${r.name}  [${r.page.join(' ')}] ${f.length} frames, ${r.size.join(' x ')}, ${r.visible}, processor idle ${(r.loadBefore * 100).toFixed(0)} % before, ${(r.loadAfter * 100).toFixed(0)} % after, ${r.mbit} Mbit/s + ${r.delay} ms`,
    `  between frames ms: ${spread(f.map((x) => x.interval))}  over 20 ms: ${over(f)}  (title: ${title.length} frames, over 20 ms: ${over(title)})`,
    `  main thread ms: ${spread(f.map((x) => x.js))}`,
    `    drawing calls ${spread(f.map((x) => x.drawing - x.update))}`, `    street life   ${spread(f.map((x) => x.living))}`, `    city tiles    ${spread(f.map((x) => x.update))}`,
    `  swaps within 120 m: ${swaps.length}, hard ${hard.length}; frames with blur near the pigeon ${f.filter((x) => x.nearBlur).length}, in the title ${title.filter((x) => x.nearBlur).length}`,
    `  loading ${(r.ready / 1000).toFixed(1)} s (${r.loads.filter(([, share], i) => share === 0.6 || share === 1 || i === 0).map(([t, share]) => `${share} at ${(t / 1000).toFixed(1)}`).join(', ')}), ${mb(r.bytesLoaded)} MB of tiles before the title; whole run ${mb(r.server.bytes)} MB sent, ${r.server.fetched} from the real service`,
    `  tiles ${mb(r.peak)} MB, all processes ${mb(r.rss)} MB, heap ${mb(r.heap ?? 0)} MB; draws median ${at(f.map((x) => x.draws), 0.5)}, triangles of tiles ${(at(f.map((x) => x.triangles), 0.5) / 1e6).toFixed(2)} M, pixel ratio ${[...new Set(f.map((x) => x.ratio))].join(', ')}`,
  ].join('\n');
}
if (import.meta.url === `file://${process.argv[1]}`) for (const file of process.argv.slice(2)) console.log(summary(JSON.parse(readFileSync(file, 'utf8'))));
