import { resolve } from 'node:path';
import { defineConfig, mergeConfig } from 'vite';
import look from '../look/vite.config.ts';

/** The same server as for the look prototypes, with its /save, next to it. */
export default mergeConfig(look, defineConfig({ cacheDir: resolve(import.meta.dirname, '../../node_modules/.vite-brno'), server: { port: 5202 } }));
