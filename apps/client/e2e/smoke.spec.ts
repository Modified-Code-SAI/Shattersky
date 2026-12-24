/**
 * Smoke tests: the things that must hold for any build, whatever the game
 * looks like by then. They read nothing but the page itself, its network
 * requests and its build stamp, so they keep working as the game grows.
 *
 * Set SHATTERSKY_URL to run them against a published copy, such as the play
 * link. The check after each publish does that, with EXPECT_COMMIT set to the
 * commit that was published.
 */
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, type Request } from '@playwright/test';
import { test } from './helpers.ts';

const published = process.env.SHATTERSKY_URL !== undefined;
const expectedCommit = process.env.EXPECT_COMMIT;
/** Set to `WebGPU` or `WebGL 2` on a machine where one of them is certain. */
const expectedBackend = process.env.EXPECT_BACKEND;

const MB = 1024 * 1024;
/** "First download: under 60 MB to reach the main menu", from the design's budgets. */
const FIRST_DOWNLOAD_BUDGET = 60 * MB;

/** How long the page must ask for nothing before it counts as having loaded. */
const QUIET_MS = 750;
/** How long to wait for that before saying what is still on its way. */
const SETTLE_LIMIT_MS = 30_000;

interface Watch {
  /** Errors the page reported, and requests that failed or came back with an error. */
  readonly problems: string[];
  /** Requests that have come back whole. */
  readonly finished: Request[];
  /** Requests still on their way. */
  readonly pending: Set<Request>;
  /** Milliseconds since the page last asked for something or had something arrive. */
  quietFor(): number;
}

function watch(page: Page): Watch {
  const problems: string[] = [];
  const finished: Request[] = [];
  const pending = new Set<Request>();
  let last = Date.now();
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console error: ${message.text()}`);
  });
  page.on('request', (request) => {
    pending.add(request);
    last = Date.now();
  });
  page.on('requestfinished', (request) => {
    pending.delete(request);
    finished.push(request);
    last = Date.now();
  });
  page.on('requestfailed', (request) => {
    pending.delete(request);
    last = Date.now();
    problems.push(`request failed: ${request.url()} (${request.failure()?.errorText ?? '?'})`);
  });
  page.on('response', (response) => {
    const url = response.url();
    if (response.status() >= 400) problems.push(`${response.status()} for ${url}`);
    // A server that answers a missing file with the page itself would hide
    // the mistake. A model or a script must never come back as a web page.
    const type = response.headers()['content-type'] ?? '';
    const path = new URL(url).pathname;
    if (type.includes('text/html') && /\.[a-z0-9]+$/i.test(path) && !path.endsWith('.html')) {
      problems.push(`${url} came back as a web page, so the file is missing`);
    }
  });
  return { problems, finished, pending, quietFor: () => Date.now() - last };
}

/**
 * Waits until everything the page asked for has arrived, and it has asked for
 * nothing more for a moment.
 *
 * The page's own icon is left out of the wait. A browser fetches it on its
 * own account, and Firefox does not always say when it has arrived. It is
 * still counted and still checked when it does arrive.
 */
async function settled(page: Page, seen: Watch): Promise<void> {
  const icons = new Set(
    await page.evaluate<string[]>(
      'Array.from(document.querySelectorAll(\'link[rel~="icon"]\'), (link) => link.href)',
    ),
  );
  const onTheirWay = (): string[] =>
    [...seen.pending].map((request) => request.url()).filter((url) => !icons.has(url));
  const limit = Date.now() + SETTLE_LIMIT_MS;
  while (onTheirWay().length > 0 || seen.quietFor() < QUIET_MS) {
    if (Date.now() > limit) {
      const waiting = onTheirWay();
      throw new Error(
        `The page was still loading after ${SETTLE_LIMIT_MS / 1000} seconds. ` +
          (waiting.length > 0
            ? `Still on their way:\n${waiting.join('\n')}`
            : 'Nothing was on its way, but it kept asking for more.'),
      );
    }
    await page.waitForTimeout(100);
  }
}

/** What each page has said so far, kept so that a failure can show it. */
const said = new WeakMap<Page, string[]>();

test.beforeEach(({ page }) => {
  const lines: string[] = [];
  said.set(page, lines);
  page.on('pageerror', (error) => lines.push(`page error: ${error.message}`));
  page.on('console', (message) => {
    const type = message.type();
    if (type === 'error' || type === 'warning') lines.push(`${type}: ${message.text()}`);
  });
});

/** Waits until the 3D view has started and the simulation has checked itself. */
async function ready(page: Page): Promise<void> {
  try {
    await expect(page.getByTestId('backend')).toHaveText(/^(WebGPU|WebGL 2)$/);
  } catch (error) {
    // "Not found" says nothing about why. The browser's own words do.
    const webgl2 = await page
      .evaluate<boolean>("document.createElement('canvas').getContext('webgl2') !== null")
      .catch(() => null);
    const lines = said.get(page) ?? [];
    throw new Error(
      `The 3D view did not start. Asked for a WebGL 2 view of its own, this browser ` +
        `${webgl2 === true ? 'made one' : webgl2 === false ? 'could not make one' : 'did not answer'}. ` +
        `The page said:\n${lines.length > 0 ? lines.join('\n') : '(nothing)'}`,
      { cause: error },
    );
  }
  await expect(page.getByTestId('selfcheck')).toHaveText('passed');
}

test('loads everything it asks for, with no errors', async ({ page }, testInfo) => {
  const seen = watch(page);
  await page.goto('./?seed=1');
  await ready(page);
  await settled(page, seen);
  expect(seen.problems).toEqual([]);

  // Written into the run's log, so a slow run can be traced to a browser that
  // drew in software when it was meant to use the graphics card.
  const backend = (await page.getByTestId('backend').textContent()) ?? 'unknown';
  const card = await page.evaluate<string>(
    "(() => { const gl = document.createElement('canvas').getContext('webgl2'); " +
      "const names = gl && gl.getExtension('WEBGL_debug_renderer_info'); " +
      "return gl && names ? String(gl.getParameter(names.UNMASKED_RENDERER_WEBGL)) : 'unknown'; })()",
  );
  console.log(`${testInfo.project.name} draws with ${backend} on ${card}`);
});

test('draws with the renderer this machine is meant to have', async ({ page }) => {
  test.skip(expectedBackend === undefined, 'Only where EXPECT_BACKEND says what to expect.');
  await page.goto('./?seed=1');
  await ready(page);
  await expect(page.getByTestId('backend')).toHaveText(expectedBackend ?? '');
});

test('carries a build stamp that says which build it is', async ({ page, request }) => {
  await page.goto('./?seed=1');
  const stamp = await page.locator('meta[name="shattersky-build"]').getAttribute('content');
  expect(stamp).toMatch(/^\d+\.\d+\.\d+\+([0-9a-f]{12}|unknown)$/);

  // Asked for afresh each time, so an old copy held along the way is not what comes back.
  const response = await request.get(`./version.json?fresh=${Date.now()}`);
  expect(response.status()).toBe(200);
  const version = (await response.json()) as { version: string; commit: string; builtAt: string };
  expect(version.version).toMatch(/^\d+\.\d+\.\d+$/);
  expect(Number.isNaN(Date.parse(version.builtAt))).toBe(false);
  expect(stamp).toBe(`${version.version}+${version.commit.slice(0, 12)}`);

  // After a publish: the play link must be serving the commit just published.
  if (expectedCommit !== undefined) expect(version.commit).toBe(expectedCommit);
});

test('downloads less than the first-download budget', async ({ page }, testInfo) => {
  const seen = watch(page);
  await page.goto('./?seed=1');
  await ready(page);
  await settled(page, seen);

  let bytes = 0;
  for (const request of seen.finished) {
    const sizes = await request.sizes().catch(() => null);
    bytes += sizes?.responseBodySize ?? 0;
  }
  testInfo.annotations.push({
    type: 'first download',
    description: `${(bytes / MB).toFixed(2)} MB in ${seen.finished.length} requests`,
  });
  expect(bytes).toBeGreaterThan(0);
  expect(bytes).toBeLessThan(FIRST_DOWNLOAD_BUDGET);
});

test('keeps the 3D view the size of the window', async ({ page }) => {
  await page.goto('./?seed=1');
  await ready(page);
  const size = async (): Promise<{ width: number; height: number }> => {
    const box = await page.locator('#scene').boundingBox();
    return { width: Math.round(box?.width ?? 0), height: Math.round(box?.height ?? 0) };
  };
  expect(await size()).toEqual({ width: 1280, height: 800 });
  await page.setViewportSize({ width: 900, height: 600 });
  await expect.poll(size).toEqual({ width: 900, height: 600 });
  // Still running after the change of size.
  const tick = Number(await page.getByTestId('tick').textContent());
  await expect
    .poll(async () => Number(await page.getByTestId('tick').textContent()))
    .toBeGreaterThan(tick);
});

test('works from inside a folder, as on GitHub Pages', async ({ page, baseURL }) => {
  test.skip(published, 'A published copy is already served from a folder.');
  const dist = join(import.meta.dirname, '..', 'dist');
  const folder = '/Shattersky/';
  const outside: string[] = [];

  // Serve the build as if it lived in /Shattersky/, and nothing anywhere else.
  // An address that starts from the top of the site would then find nothing,
  // exactly as it would on GitHub Pages.
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    // WebKit intercepts in-memory blob: URLs (such as embedded GLB textures)
    // through page.route; let non-HTTP(S) schemes resolve normally.
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      await route.continue();
      return;
    }
    const path = decodeURIComponent(url.pathname);
    if (!path.startsWith(folder)) {
      outside.push(path);
      await route.fulfill({ status: 404, body: 'Not in the game folder' });
      return;
    }
    const relative = path.slice(folder.length);
    const file = join(
      dist,
      relative === '' || relative.endsWith('/') ? `${relative}index.html` : relative,
    );
    if (file.startsWith(dist) && existsSync(file) && statSync(file).isFile()) {
      await route.fulfill({ path: file });
    } else {
      await route.fulfill({ status: 404, body: 'No such file' });
    }
  });

  const seen = watch(page);
  await page.goto(new URL(`${folder}?seed=1`, baseURL).href);
  await page.waitForLoadState('load');
  // Checked first, so that a wrong address is named instead of a bare timeout.
  expect(outside, 'files asked for from outside the game folder').toEqual([]);
  await ready(page);
  await settled(page, seen);
  expect(outside, 'files asked for from outside the game folder').toEqual([]);
  expect(seen.problems).toEqual([]);
});
