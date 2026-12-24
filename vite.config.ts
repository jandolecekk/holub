import { defineConfig } from 'vite';

// Relative base so the build works under github.io/<repo>/.
export default defineConfig({ base: './', build: { target: 'es2022', chunkSizeWarningLimit: 900 } });
