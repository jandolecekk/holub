import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { defineConfig } from 'vite';

const root = resolve(import.meta.dirname, '../..');

/** Lets the page save stills and baked files. LOOK_OUT is where they go; it is outside the repo on purpose. */
const saver = {
  name: 'look-saver',
  configureServer(server: any) {
    server.middlewares.use('/save', async (req: any, res: any) => {
      const name = decodeURIComponent(req.url.slice(1)).replace(/[^\w./-]/g, '');
      if (!process.env.LOOK_OUT || name.includes('..')) { res.statusCode = 400; res.end('no LOOK_OUT'); return; }
      const parts: Buffer[] = [];
      for await (const part of req) parts.push(part);
      const file = resolve(process.env.LOOK_OUT, name);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, Buffer.concat(parts));
      res.end(name);
    });
  },
};

export default defineConfig({
  root, plugins: [saver], cacheDir: resolve(root, 'node_modules/.vite-look'),
  // Agents edit files while a still is being taken: never reload on its own.
  server: { port: 5201, strictPort: true, hmr: false, fs: { allow: [root] } }, build: { target: 'es2022' },
});
