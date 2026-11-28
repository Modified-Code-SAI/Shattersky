import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const page = (name: string): string => fileURLToPath(new URL(name, import.meta.url));

export default defineConfig({
  // Relative paths, so the build works at any address, including the
  // /Shattersky/ folder it gets on GitHub Pages.
  base: './',
  build: {
    target: 'esnext',
    // three.js alone is larger than Vite's default warning size.
    chunkSizeWarningLimit: 1500,
    // Two pages: the game, and the look lab for judging the renderer alone.
    rollupOptions: { input: { main: page('index.html'), lab: page('lab.html') } },
  },
  server: { port: 5173 },
  preview: { port: 4173 },
});
