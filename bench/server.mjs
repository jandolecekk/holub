// Serves the built bench over HTTP/2 the way a static host would, with one shared speed limit and a delay per request.
// Tiles of the public service go through here too and are kept in .cache/bench/service, so every run downloads the same files.
import { createSecureServer } from 'node:http2';
import { execFileSync } from 'node:child_process';
import { mkdirSync, existsSync, readFileSync } from 'node:fs';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';

const root = new URL('../', import.meta.url), home = new URL('.cache/bench/', root), kept = new URL('service/', home);
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', wasm: 'application/wasm' };

export async function serve({ mbit = 50, delay = 40, also = [], data = 'public/data' } = {}) {
  mkdirSync(kept, { recursive: true });
  const key = new URL('key.pem', home), cert = new URL('cert.pem', home);
  if (!existsSync(cert)) execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-subj', '/CN=localhost', '-keyout', key.pathname, '-out', cert.pathname], { stdio: 'ignore' });
  const city = JSON.parse(await readFile(new URL('public/data/city.json', root))), upstream = city.photo;
  const count = { requests: 0, bytes: 0, service: 0, fetched: 0, aborted: 0, failed: 0 };
  const open = new Set();
  let free = 0; // when the line is free again
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const send = async (stream, body, now) => {
    await wait(delay);
    for (let i = 0; i < body.length && !stream.destroyed; i += 16384) {
      const part = body.subarray(i, i + 16384), at = performance.now();
      free = Math.max(free, at) + (part.length * 8) / (mbit * 1000);
      if (free - at > 4) await wait(free - at);
      now.done = i;
      if (stream.destroyed) return;
      count.bytes += part.length;
      if (!stream.write(part)) await new Promise((r) => { stream.once('drain', r); stream.once('close', r); });
    }
    stream.end();
  };
  const service = async (path) => {
    const name = path.replaceAll('/', '_');
    for (const dir of [kept, ...also]) { try { return await readFile(new URL(name, dir)); } catch { /* not there */ } }
    const answer = await fetch(`${upstream}/${path}`, { signal: AbortSignal.timeout(30000) });
    if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
    const body = Buffer.from(await answer.arrayBuffer()), temporary = new URL(`${name}.${process.pid}.part`, kept);
    count.fetched++;
    await writeFile(temporary, body); await rename(temporary, new URL(name, kept));
    return body;
  };
  const server = createSecureServer({ key: readFileSync(key), cert: readFileSync(cert) });
  server.on('sessionError', () => {});
  server.on('stream', async (stream, headers) => {
    stream.on('error', () => {}); stream.on('aborted', () => { count.aborted++; });
    const path = decodeURIComponent(new URL(headers[':path'], 'https://localhost').pathname).slice(1);
    count.requests++; const now = { path, since: performance.now(), stage: 'read' }; open.add(now); stream.on('close', () => open.delete(now));
    try {
      let body;
      if (path.includes('..')) throw new Error('outside');
      if (path.startsWith('service/')) { count.service++; body = await service(path.slice(8)); if (body[0] === 0x1f && body[1] === 0x8b) body = gunzipSync(body); }
      else if (path === 'data/city.json') body = Buffer.from(JSON.stringify({ ...city, photo: '/service' }));
      else if (path.startsWith('data/')) body = await readFile(new URL(path.replace('data', data), root));
      else body = await readFile(new URL(`site/${path || 'bench/index.html'}`, home));
      if (stream.destroyed) return;
      stream.respond({ ':status': 200, 'content-type': TYPES[path.split('.').pop()] ?? (path ? 'application/octet-stream' : 'text/html'), 'cache-control': 'no-store' });
      now.stage = `send ${body.length}`; await send(stream, body, now); now.stage = 'sent';
    } catch (error) { count.failed++; if (count.failed < 4) console.error(path, error.message); if (!stream.destroyed) { stream.respond({ ':status': 404 }); stream.end(); } }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `https://127.0.0.1:${server.address().port}/`, count, open, close: () => server.close() };
}
