// node bench/run.mjs [name] [route=bridge or town] [seconds=30] [quality=high] [parts=1] [--shot] [--now: do not wait for a calm machine] [--mbit=50] [--delay=40] [--trace] [--no-build]
// Plays the real game (or, with --still and --cost, the pages of that name) in a separate headless Chrome with an empty temporary profile and prints one row per run.
import { execFile, execFileSync, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir, cpus } from 'node:os';
import { join } from 'node:path';
import { serve } from './server.mjs';
import { summary } from './summary.mjs';

const args = process.argv.slice(2), flag = (name, fallback) => { const hit = args.find((a) => a.startsWith(`--${name}`)); return hit ? (hit.split('=')[1] ?? true) : fallback; };
const [name = 'run'] = args.filter((a) => !a.startsWith('--') && !a.includes('=')), page = args.filter((a) => !a.startsWith('--') && a.includes('='));
const born = Date.now(), step = (what) => { if (flag('steps')) console.log(((Date.now() - born) / 1000).toFixed(1), what); };
// To stop a run from outside: kill the number in this file, never by name. Other checkouts may be measuring too.
mkdirSync(new URL('../.cache/bench/', import.meta.url), { recursive: true }); writeFileSync(new URL('../.cache/bench/run.pid', import.meta.url), String(process.pid));
const root = new URL('../', import.meta.url).pathname, out = join(root, '.cache/bench/results'), CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
mkdirSync(out, { recursive: true });
if (!flag('no-build')) execFileSync('npx', ['vite', 'build', '--config', 'bench/vite.config.ts', '--logLevel', 'warn'], { cwd: root, stdio: 'inherit' });
const also = (process.env.TILE_CACHE ?? '').split(':').filter(Boolean).map((d) => new URL(`file://${d}/`));
/** Share of the processor that is idle, measured over a second. Waits a minute for a calm machine, or PATIENCE minutes. */
async function idle(ms = 1000) {
  const read = () => cpus().reduce(([i, t], { times }) => [i + times.idle, t + Object.values(times).reduce((a, b) => a + b, 0)], [0, 0]), [a, b] = read();
  await new Promise((r) => setTimeout(r, ms));
  const [c, d] = read();
  return (c - a) / (d - b);
}
async function quiet() { let now = await idle(); for (let i = 0; i < Number(process.env.PATIENCE ?? 1) * 20 && now < 0.7; i++) now = await idle(3000); return now; }
const server = await serve({ mbit: Number(flag('mbit', 50)), delay: Number(flag('delay', 40)), also });
const profile = mkdtempSync(join(tmpdir(), 'bench-')), load = flag('now') || flag('still') || flag('cost') ? await idle() : await quiet();
step('server is up, machine calm');
const chrome = spawn(CHROME, [`--user-data-dir=${profile}`, '--headless=new', '--remote-debugging-port=0', '--ignore-certificate-errors', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-sync', '--use-angle=metal', '--enable-gpu', '--enable-precise-memory-info', '--window-size=1254,1170', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
let stopped = false;
const stop = () => { if (stopped) return; stopped = true; chrome.kill(); server.close(); };
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stop(); process.exit(1); });
try {
  const address = await new Promise((resolve, reject) => { let text = ''; chrome.stderr.on('data', (d) => { text += d; const m = text.match(/DevTools listening on (ws:\S+)/); if (m) resolve(m[1]); }); chrome.on('exit', () => reject(new Error(`Chrome ended: ${text}`))); setTimeout(() => reject(new Error(`Chrome did not start: ${text}`)), 45000); });
  step('chrome is up');
  const socket = new WebSocket(address), answers = new Map(), events = [];
  let id = 0, traced = null;
  await new Promise((r) => { socket.onopen = r; });
  socket.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { const a = answers.get(m.id); answers.delete(m.id); m.error ? a.reject(new Error(m.error.message)) : a.resolve(m.result); } else if (m.method === 'Tracing.dataCollected') events.push(...m.params.value); else if (m.method === 'Tracing.tracingComplete') traced?.(); else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) console.log('  page says:', m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300)); else if (m.method === 'Runtime.exceptionThrown') console.error(m.params.exceptionDetails.exception?.description); };
  const call = (method, params = {}, sessionId) => new Promise((resolve, reject) => { answers.set(++id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params, sessionId })); });
  const { targetId } = await call('Target.createTarget', { url: 'about:blank' }), { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
  await call('Runtime.enable', {}, sessionId);
  await call('Emulation.setDeviceMetricsOverride', { width: 1254, height: 1170, deviceScaleFactor: 2, mobile: false }, sessionId);
  if (flag('trace')) await call('Tracing.start', { traceConfig: { includedCategories: ['toplevel', 'gpu', 'gpu.angle', 'devtools.timeline', 'v8', 'blink.user_timing', 'disabled-by-default-devtools.timeline'], recordMode: 'recordAsMuchAsPossible' }, transferMode: 'ReportEvents' });
  // --profile: what the main thread did, for the whole run.
  if (flag('profile')) { await call('Profiler.enable', {}, sessionId); await call('Profiler.setSamplingInterval', { interval: 500 }, sessionId); await call('Profiler.start', {}, sessionId); }
  await call('Page.navigate', { url: `${server.url}bench/${flag('cost') ? 'cost' : flag('still') ? 'still' : 'ride'}.html?${page.join('&')}` }, sessionId);
  let result = null, most = 0;
  const until = Date.now() + Number(flag('limit', 180)) * 1000;
  while (!result && Date.now() < until) {
    await new Promise((r) => setTimeout(r, 2500));
    // Memory of all processes of this Chrome, in bytes.
    const list = (await promisify(execFile)('ps', ['-axo', 'pid=,ppid=,rss='])).stdout.trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
    most = Math.max(most, list.filter(([p, pp]) => p === chrome.pid || pp === chrome.pid).reduce((s, [, , rss]) => s + rss * 1024, 0));
    result = JSON.parse((await call('Runtime.evaluate', { expression: 'window.benchResult ? JSON.stringify(window.benchResult) : "null"' }, sessionId)).result.value);
  }
  if (flag('shot')) writeFileSync(join(out, `${name}.png`), Buffer.from((await call('Page.captureScreenshot', { format: 'png' }, sessionId)).data, 'base64'));
  if (flag('profile')) writeFileSync(join(out, `${name}.cpuprofile`), JSON.stringify((await call('Profiler.stop', {}, sessionId)).profile));
  if (flag('trace')) { const done = new Promise((r) => { traced = r; }); await call('Tracing.end'); await done; writeFileSync(join(out, `${name}.trace.json`), JSON.stringify({ traceEvents: events })); }
  if (flag('debug')) console.log([...server.open].slice(0, 12).map((o) => `${o.path} ${(performance.now() - o.since).toFixed(0)} ms ${o.stage} ${o.done}`).join('\n'), server.open.size);
  if (!result) {
    const ask = `JSON.stringify({ marks: performance.getEntriesByType('mark').map((m) => m.name + ' ' + Math.round(m.startTime)), stats: window.benchCity?.photo.stats, wasm: performance.getEntriesByType('resource').filter((r) => /draco|worker/.test(r.name)).map((r) => r.name.split('/').pop() + ' ' + Math.round(r.startTime) + '..' + Math.round(r.responseEnd)), waiting: (({ loader: l }) => ({ files: l?.files?.size, shapes: l?.shapes?.waiting.size, pictures: l?.pictures?.waiting.size, draco: l?.draco?.workerPool.map((w) => w._taskLoad + ':' + Object.keys(w._callbacks).length), bytes: l?.bytes, requests: l?.requests }))(window.benchCity?.photo ?? {}), lost: document.getElementById('view').getContext('webgl2')?.isContextLost() })`;
    console.log('  stuck:', (await call('Runtime.evaluate', { expression: ask }, sessionId)).result.value);
    console.log('  server:', [...server.open].slice(0, 5).map((o) => `${o.path} ${Math.round((performance.now() - o.since) / 1000)} s ${o.stage} ${o.done}`), server.open.size, server.count);
  }
  if (!result || result.error) throw new Error(result?.error ?? 'No result in time');
  Object.assign(result, { name, page, mbit: flag('mbit', 50), delay: flag('delay', 40), loadBefore: load, loadAfter: await idle(), rss: most, server: server.count, line: server.log });
  writeFileSync(join(out, `${name}.json`), JSON.stringify(result));
  const late = server.log.filter((l) => l.late > 150).length;
  if (late > 2) console.log(`UNRELIABLE for swaps and loading: the test server itself was late in ${late} seconds`);
  if (result.still) console.log(name, 'done', result.still ? `${result.shown} tiles, ${result.missing} missing, ${(result.memory / 1e6).toFixed(0)} MB` : '');
  else if (result.cost) { console.log(`plain frame ${result.base.toFixed(1)} ms, ${result.draws} tiles, idle before ${(load * 100).toFixed(0)} %, ${result.rounds} rounds. Extra ms: js median | all median (quartiles) p90`); for (const x of result.rows) console.log(`  ${x.name.padEnd(38)} ${x.js.toFixed(2).padStart(6)} | ${x.median.toFixed(2).padStart(6)} (${x.low.toFixed(1)} to ${x.high.toFixed(1)}) ${x.p90.toFixed(1)} | whole frame when calm ${x.calm.toFixed(1)}`); }
  else console.log(summary(result));
  if (result.parts) { const { place, base, calm, js, rows } = result.parts; console.log(`Still view at ${place}: ${base.toFixed(1)} ms, ${calm.toFixed(1)} when calm, ${js.toFixed(1)} on the main thread. What leaving a part out saves, ms: all, median (quartiles) | main thread`); for (const r of rows) console.log(`  ${r.name.padEnd(34)} ${r.median.toFixed(2).padStart(6)} (${r.low.toFixed(1)} to ${r.high.toFixed(1)}) | ${r.js.toFixed(2)}`); }
  step('done');
} finally { stop(); await new Promise((r) => setTimeout(r, 700)); rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); step('clean'); }
process.exit();
