// node bench/suite.mjs [rounds] [seconds] [clock] [variant ...]: flies the variants in turn, so a busy moment hits all alike, and prints the medians of the rounds.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const STEADY = ['perFrame=3', 'steady=true', 'ahead=3.5', 'around=140'];
export const VARIANTS = {
  before: [], linear: ['photos=linear'], bc1: ['photos=bc1'], 'before+full': ['full=1'],
  'linear+steady+fade': ['photos=linear', 'perFrame=3', 'steady=true', 'ahead=3.5', 'fade=0.25', 'full=1'],
  best: ['photos=bc1', ...STEADY, 'fade=0.25', 'full=view', 'memory=450'],
  'linear+steady': ['photos=linear', ...STEADY, 'full=1'],
  'bc1+steady': ['photos=bc1', ...STEADY, 'full=1'], 'bc1+steady+fade': ['photos=bc1', ...STEADY, 'fade=0.25', 'full=1'],
};
const [rounds = 1, seconds = 12, clock = 'pixels', ...names] = process.argv.slice(2), root = new URL('../', import.meta.url), list = names.length ? names : Object.keys(VARIANTS), extra = (process.env.BENCH ?? '').split(' ').filter(Boolean);
const at = (l, q) => [...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * q))], mid = (l) => at(l, 0.5), all = {};
if (!process.env.BUILT) spawnSync('npx', ['vite', 'build', '--config', 'bench/vite.config.ts', '--logLevel', 'warn'], { cwd: root, stdio: 'inherit' });
const tag = process.env.TAG ?? 's';
const redo = [], plan = Array.from({ length: Number(rounds) }, (_, r) => (r % 2 ? [...list].reverse() : list).map((name) => [name, r])).flat();
let tries = 0;
for (const queue of [plan, redo]) for (const [name, r] of queue) {
  const file = `${tag}-${clock}-${name}-${r}`, done = spawnSync('node', ['bench/run.mjs', file, `seconds=${seconds}`, `clock=${clock}`, ...VARIANTS[name], '--no-build', '--shot', ...extra], { cwd: root, encoding: 'utf8' });
  if (done.status !== 0) { console.log(`${file} failed: ${done.stderr.slice(-400)}`); continue; }
  const x = JSON.parse(readFileSync(new URL(`.cache/bench/results/${file}.json`, root))), f = x.frames, cost = f.map((v) => (clock === 'raf' ? v.interval : v.work + v.blocked)), swaps = f.flatMap((v) => v.swaps);
  const late = x.line.filter((l) => l.late > 150).length;
  if (late > 2) { console.log(`${file}: test server late in ${late} s, ${tries < 3 ? 'flying again' : 'left out'}`); if (tries++ < 3) redo.push([name, r]); continue; }
  (all[name] ??= []).push({ median: mid(cost), p95: at(cost, 0.95), p99: at(cost, 0.99), worst: Math.max(...cost), over20: (cost.filter((v) => v > 20).length / cost.length) * 100, js: mid(f.map((v) => v.js)), jsWorst: Math.max(...f.map((v) => v.js)), swaps: swaps.length, hard: swaps.filter((s) => !s.faded).length, blurred: f.filter((v) => v.nearBlur).length, load: x.ready / 1000, loadMB: x.bytesLoaded / 1e6, allMB: x.server.bytes / 1e6, tilesMB: x.peak / 1e6, processMB: x.rss / 1e6, idle: x.loadBefore * 100, fetched: x.server.fetched });
}
if (!Object.keys(all).length) { console.log('No reliable run'); process.exit(1); }
const keys = Object.keys(Object.values(all)[0][0]);
console.log(`${rounds} rounds, ${seconds} s, ${clock}\n${'variant'.padEnd(20)}${keys.map((k) => k.padStart(10)).join('')}`);
for (const [name, rows] of Object.entries(all)) console.log(name.padEnd(20 - 4) + `x${rows.length}  `.padStart(4) + keys.map((k) => mid(rows.map((r) => r[k])).toFixed(1).padStart(10)).join(''));
