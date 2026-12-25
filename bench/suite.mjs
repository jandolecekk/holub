// npm run bench -- [rounds] [seconds] [route] [name=folder ...] [--key=value for bench/run.mjs or key=value for the page ...]
// Plays the start of the real game, over the bridge or over the town, and prints one row per version. Without names it flies this checkout.
// With names it flies several checkouts in turn, so a busy moment hits all alike: now=. before=../older-checkout
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2), here = new URL('../', import.meta.url).pathname;
const [rounds = 1, seconds = 30, route = 'bridge'] = args.filter((a) => !a.includes('='));
const named = args.filter((a) => /^[^-=]+=/.test(a)).map((a) => [a.split('=')[0], resolve(here, a.slice(a.indexOf('=') + 1))]), folders = named.filter(([, dir]) => existsSync(`${dir}/bench/run.mjs`));
const extra = args.filter((a) => a.includes('=') && !folders.some(([name]) => a.startsWith(`${name}=`))), list = folders.length ? folders : [['now', here]];
const at = (l, q) => [...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * q))], mid = (l) => at(l, 0.5), all = {};
if (!process.env.BUILT) for (const [, dir] of list) spawnSync('npx', ['vite', 'build', '--config', 'bench/vite.config.ts', '--logLevel', 'error'], { cwd: dir, stdio: 'inherit' });

const plan = Array.from({ length: Number(rounds) }, (_, r) => (r % 2 ? [...list].reverse() : list).map((version) => [...version, r])).flat(), again = [];
let tries = 0;
for (const queue of [plan, again]) for (const [name, dir, r] of queue) {
  const file = `suite-${route}-${name}-${r}`, done = spawnSync('node', ['bench/run.mjs', file, `seconds=${seconds}`, `route=${route}`, 'quality=high', '--no-build', ...extra], { cwd: dir, encoding: 'utf8' });
  if (done.status !== 0) { console.log(`${file} failed: ${done.stderr.slice(-400)}`); continue; }
  const x = JSON.parse(readFileSync(`${dir}/.cache/bench/results/${file}.json`)), f = x.frames.filter((v) => !v.title), title = x.frames.filter((v) => v.title), cost = f.map((v) => v.interval), swaps = f.flatMap((v) => v.swaps);
  // While loading every processor is busy, so only the flight counts.
  const late = x.line.slice(-seconds).filter((l) => l.late > 150).length;
  if (late > 5) { console.log(`${file}: the test server was late in ${late} s, ${tries < 3 ? 'flying again' : 'left out'}`); if (tries++ < 3) again.push([name, dir, r]); continue; }
  const row = { median: mid(cost), p95: at(cost, 0.95), p99: at(cost, 0.99), worst: Math.max(...cost), over20: cost.filter((v) => v > 20).length, title20: title.filter((v) => v.interval > 20).length, js: mid(f.map((v) => v.js)), js95: at(f.map((v) => v.js), 0.95), swaps: swaps.length, hard: swaps.filter((s) => !s.faded).length, blurred: f.filter((v) => v.nearBlur).length, load_s: x.ready / 1000, load_MB: x.bytesLoaded / 1e6, all_MB: x.server.bytes / 1e6, tiles_MB: x.peak / 1e6, process_MB: x.rss / 1e6, idle_pct: x.loadBefore * 100 };
  (all[name] ??= []).push(row);
  console.log(`${file}: over 20 ms ${row.over20}, worst ${row.worst.toFixed(0)}, hard swaps ${row.hard}, processor idle ${row.idle_pct.toFixed(0)} % before, ${(x.loadAfter * 100).toFixed(0)} % after`);
}
if (!Object.keys(all).length) { console.log('No reliable flight'); process.exit(1); }
const keys = Object.keys(Object.values(all)[0][0]);
console.log(`\nMedians, ${seconds} s, ${route}\n${'version'.padEnd(16)}${keys.map((k) => k.padStart(11)).join('')}`);
for (const [name, rows] of Object.entries(all)) console.log(`${name} x${rows.length}`.padEnd(16) + keys.map((k) => mid(rows.map((r) => r[k])).toFixed(1).padStart(11)).join(''));
