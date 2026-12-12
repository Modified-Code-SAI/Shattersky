/**
 * Draws the pictures of the troops and the Paragon for the squad cards, and
 * saves them in `src/ui/portraits/`, one file to each id in the game data.
 * The buildings' pictures, for the cards in the build drawer, go in
 * `src/ui/buildings/`.
 *
 * Run `pnpm portraits` after the art pipeline adds or changes a model. It serves the portrait studio (portraits.html), opens it in a
 * browser out of sight, asks it for every model in the model list and writes
 * what comes back. The browser draws in software, so the pictures come out
 * the same on a machine with no graphics card.
 *
 * `pnpm portraits kindling tuskram` draws those alone.
 */
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser } from '@playwright/test';
import { createServer } from 'vite';

const OUT = fileURLToPath(new URL('../src/ui/portraits/', import.meta.url));
const BUILDINGS_OUT = fileURLToPath(new URL('../src/ui/buildings/', import.meta.url));
const WEBP = 'data:image/webp;base64,';

/** Picks Playwright's bundled Chromium when present, else falls back to an installed Chromium/Chrome. */
function findChromiumExecutable(): string | undefined {
  if (process.env.PLAYWRIGHT_EXECUTABLE_PATH !== undefined) {
    return process.env.PLAYWRIGHT_EXECUTABLE_PATH;
  }
  const bundled = chromium.executablePath();
  if (existsSync(bundled)) return undefined;
  const browsersDir = process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (browsersDir !== undefined && existsSync(browsersDir)) {
    for (const entry of readdirSync(browsersDir).sort().reverse()) {
      if (entry.startsWith('chromium_headless_shell-')) {
        const candidate = join(
          browsersDir,
          entry,
          'chrome-headless-shell-linux64',
          'chrome-headless-shell',
        );
        if (existsSync(candidate)) return candidate;
      }
      if (entry.startsWith('chromium-')) {
        const candidate = join(browsersDir, entry, 'chrome-linux64', 'chrome');
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  for (const systemPath of [
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ]) {
    if (existsSync(systemPath)) return systemPath;
  }
  return undefined;
}

async function main(): Promise<void> {
  const asked = process.argv.slice(2);
  const server = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    logLevel: 'error',
    server: { port: 5183, strictPort: false },
  });
  await server.listen();
  const address = server.resolvedUrls?.local[0];
  let browser: Browser | undefined;
  try {
    const executablePath = findChromiumExecutable();
    browser = await chromium.launch({
      ...(executablePath === undefined ? {} : { executablePath }),
      args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
    });
    if (address === undefined) throw new Error('The studio page could not be served.');
    const page = await browser.newPage();
    page.on('pageerror', (error) => console.error(String(error)));
    await page.goto(`${address}portraits.html?bare`);
    // The studio page puts its tools on `window.portraitStudio`: see src/portraits/studio.ts.
    await page.waitForFunction('window.portraitStudio !== undefined', null, { timeout: 120_000 });
    const ids = await page.evaluate<readonly string[]>('window.portraitStudio.ids');
    const buildings = await page.evaluate<readonly string[]>('window.portraitStudio.buildings');
    const unknown = asked.filter((id) => !ids.includes(id));
    if (unknown.length > 0) throw new Error(`The model list has no ${unknown.join(', ')}.`);
    await mkdir(OUT, { recursive: true });
    await mkdir(BUILDINGS_OUT, { recursive: true });
    for (const id of asked.length > 0 ? asked : ids) {
      const drawn = await page.evaluate<string>(
        `window.portraitStudio.draw(${JSON.stringify(id)})`,
      );
      if (!drawn.startsWith(WEBP)) throw new Error(`The browser drew no WebP picture of ${id}.`);
      const bytes = Buffer.from(drawn.slice(WEBP.length), 'base64');
      await writeFile(`${buildings.includes(id) ? BUILDINGS_OUT : OUT}${id}.webp`, bytes);
      console.log(`${id}.webp  ${(bytes.length / 1024).toFixed(1)} KB`);
    }
  } finally {
    await browser?.close();
    await server.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
