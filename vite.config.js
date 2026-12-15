// @ts-check
/**
 * Vite (lane F, stage 1; FROZEN after stage 1). The site lives in client/ and builds to client/dist
 * (the Worker serves it: worker/wrangler.toml). Ports come from the environment so lanes run side
 * by side (global-rules.md "Working in parallel"): VITE_PORT for this server, WORKER_PORT for the
 * `wrangler dev` it proxies /api and /ws to.
 */
import { defineConfig } from 'vite';

const vitePort = Number(process.env.VITE_PORT || 5173);
const workerPort = Number(process.env.WORKER_PORT || 8787);

export default defineConfig({
  root: 'client',
  base: '/',
  publicDir: false,
  server: {
    port: vitePort,
    strictPort: true,
    open: false,
    fs: { allow: ['..'] },
    proxy: {
      '/api': { target: `http://127.0.0.1:${workerPort}`, changeOrigin: true },
      '/ws': { target: `ws://127.0.0.1:${workerPort}`, ws: true },
    },
  },
  preview: { port: vitePort, strictPort: true },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
  },
});
