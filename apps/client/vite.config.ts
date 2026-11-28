import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/** The commit being built: the build server's, or the one checked out here. */
function commitOf(): string {
  const fromBuildServer = process.env.GITHUB_SHA;
  if (fromBuildServer !== undefined && fromBuildServer !== '') return fromBuildServer;
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

/**
 * Stamps the build with its version and commit, so anyone can tell which
 * build a page is: a `version.json` beside the page, and a
 * `<meta name="shattersky-build">` inside it. The check after each publish
 * reads the stamp to make sure the play link serves the new build.
 */
function buildStamp(): Plugin {
  const manifest = JSON.parse(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
  ) as { version: string };
  const commit = commitOf();
  const stamp = { version: manifest.version, commit, builtAt: new Date().toISOString() };
  return {
    name: 'shattersky-build-stamp',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { name: 'shattersky-build', content: `${stamp.version}+${commit.slice(0, 12)}` },
        injectTo: 'head',
      },
    ],
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: `${JSON.stringify(stamp, null, 2)}\n`,
      });
    },
  };
}

export default defineConfig({
  // Relative paths, so the build works at any address, including the
  // /Shattersky/ folder it gets on GitHub Pages.
  base: './',
  plugins: [buildStamp()],
  build: {
    target: 'esnext',
    // three.js alone is larger than Vite's default warning size.
    chunkSizeWarningLimit: 1500,
  },
  server: { port: 5173 },
  preview: { port: 4173 },
});
