import { defineConfig } from 'vite';

/**
 * Builds the engine check page (see engines/main.ts) the same way the game is
 * built, so the simulation code a browser runs here is the code players get.
 */
export default defineConfig({
  root: 'engines',
  base: './',
  build: {
    outDir: '../dist/engines',
    emptyOutDir: true,
    target: 'esnext',
  },
  preview: { port: 4174 },
});
