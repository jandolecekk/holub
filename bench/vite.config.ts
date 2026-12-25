import { readFileSync, writeFileSync } from 'node:fs';
import { defineConfig } from 'vite';

// The real page of the game with a passenger: bench/ride.ts goes in front of the game itself, and settings are there before anything reads them.
const root = new URL('../', import.meta.url);
writeFileSync(new URL('bench/ride.html', root), readFileSync(new URL('index.html', root), 'utf8').replace('<script type="module" src="/src/main.ts">', '<script>{ const quality = new URLSearchParams(location.search).get("quality"); if (quality) localStorage.setItem("holub", JSON.stringify({ version: 3, options: { quality } })); else localStorage.removeItem("holub"); }</script>\n    <script type="module" src="/bench/ride.ts"></script>\n    <script type="module" src="/src/main.ts">'));

export default defineConfig({
  base: '/', publicDir: false,
  // Only then the game offers its parts on `window`.
  define: { 'import.meta.env.DEV': 'true' },
  build: { target: 'es2022', outDir: '.cache/bench/site', emptyOutDir: true, minify: false, chunkSizeWarningLimit: 2000, rollupOptions: { input: ['ride', 'cost', 'still'].map((name) => `bench/${name}.html`) } },
});
