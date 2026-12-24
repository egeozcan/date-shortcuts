import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  // The demo runs on the sources next to it.
  server: { fs: { allow: ['..'] } },
  build: { outDir: '../demo-dist', emptyOutDir: true, target: 'es2022' },
})
