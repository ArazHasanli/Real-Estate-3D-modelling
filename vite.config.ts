import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so the static build works from any path, including inside an iframe.
  base: './',
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 800,
  },
});
