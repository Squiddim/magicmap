import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src/web',
  // relative asset and data paths: works at / (local server) and /magicmap/ (GitHub Pages)
  base: './',
  build: { outDir: '../../dist/web', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  server: { proxy: { '/data': 'http://localhost:8080', '/healthz': 'http://localhost:8080' } },
});
