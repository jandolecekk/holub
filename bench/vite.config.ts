import { defineConfig } from 'vite';

export default defineConfig({
  base: '/', publicDir: false,
  build: { target: 'es2022', outDir: '.cache/bench/site', emptyOutDir: true, chunkSizeWarningLimit: 2000, rollupOptions: { input: ['bench/index.html', 'bench/cost.html', 'bench/still.html'] } },
});
