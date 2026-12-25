import { defineConfig } from 'vite';

// base: './' — относительные пути, чтобы сборка работала из любой подпапки GitHub Pages.
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
});
