import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths, so the build works at any address, including the
  // /Shattersky/ folder it gets on GitHub Pages.
  base: './',
  build: {
    target: 'esnext',
    // three.js alone is larger than Vite's default warning size.
    chunkSizeWarningLimit: 1500,
  },
  server: { port: 5173 },
  preview: { port: 4173 },
});
