import { test as base, expect, type Page } from '@playwright/test';

/**
 * The tests' own `test`. It can make every page behave the way the build
 * server does when it is busy, while the mouse and keys arrive as fast as ever.
 *
 * Set SHATTERSKY_FRAME_MS to a number and every page draws one frame in that
 * many milliseconds. `SHATTERSKY_FRAME_MS=400 pnpm test:e2e` shows up a test,
 * or a control, that only works at a high frame rate.
 *
 * Set SHATTERSKY_FRAME_LATE_MS to a number and every frame is told a time that
 * many milliseconds old, as a browser that has fallen behind does. Key presses
 * still carry their true times, so a key can go down and come up, as the
 * frames tell it, between two of them drawn one after the other.
 * `SHATTERSKY_FRAME_LATE_MS=3000 pnpm test:e2e` shows up a control that trusts
 * the time between two frames.
 */
export const test = base.extend<{
  slowFrames: undefined;
  pageSaid: undefined;
  scriptedRivals: undefined;
}>({
  // These tests count on what the rivals do and when, so every page starts
  // with the rivals that follow a script: the `practice` level. A player's
  // own first visit has rivals that think. A test of those picks a level on
  // the main menu, which is kept, since this only fills in settings that are
  // not there yet. The guide of a first match is put away as well: its panel
  // sits over a corner of the island, where a test may want to click. The
  // guide's own test switches it on in Settings.
  scriptedRivals: [
    async ({ page }, use) => {
      await page.addInitScript(`{
        try {
          const key = 'shattersky.settings.v1';
          if (window.localStorage.getItem(key) === null) {
            window.localStorage.setItem(key, JSON.stringify({ rivals: 'practice', guide: false }));
          }
        } catch {
          // A page with no storage, such as a blank one, has no settings to fill in.
        }
      }`);
      await use(undefined);
    },
    { auto: true },
  ],
  // When a test fails, what the page itself said goes into the log beside it:
  // its errors and warnings, with the moment each came, and whether the game
  // had started. "The button was not found" says nothing about why.
  pageSaid: [
    async ({ page }, use, testInfo) => {
      const began = Date.now();
      const seconds = (): string => `${((Date.now() - began) / 1000).toFixed(1)}s`;
      const lines: string[] = [];
      page.on('pageerror', (error) => {
        lines.push(`${seconds()} page error: ${error.stack ?? error.message}`);
      });
      page.on('console', (message) => {
        const type = message.type();
        if (type === 'error' || type === 'warning') {
          lines.push(`${seconds()} ${type}: ${message.text()}`);
        }
      });
      page.on('crash', () => lines.push(`${seconds()} the page crashed`));

      await use(undefined);

      if (testInfo.status === testInfo.expectedStatus) return;
      const report = [...lines];
      try {
        // A game that never started is either stuck or only slow. Waiting a
        // little longer here tells the two apart.
        const backend = page.getByTestId('backend');
        if ((await backend.count()) === 0) {
          const started = await backend
            .waitFor({ state: 'attached', timeout: 40_000 })
            .then(() => true)
            .catch(() => false);
          report.push(
            started
              ? `${seconds()} the game did start in the end, too late for the test`
              : `${seconds()} the game had still not started`,
          );
        }
        const shown = (await page.locator('body').innerText()).replace(/\s+/g, ' ').trim();
        report.push(`The page showed: ${shown.slice(0, 400) || '(nothing)'}`);
      } catch {
        report.push('The page could not be asked anything more.');
      }
      const text = report.join('\n');
      console.log(`What the page said in "${testInfo.title}" (${testInfo.project.name}):\n${text}`);
      await testInfo.attach('what the page said', { body: text, contentType: 'text/plain' });
    },
    { auto: true },
  ],
  slowFrames: [
    async ({ page }, use) => {
      const gap = Number(process.env.SHATTERSKY_FRAME_MS ?? '0');
      const late = Number(process.env.SHATTERSKY_FRAME_LATE_MS ?? '0');
      if (gap > 0 || late > 0) {
        await page.addInitScript(`{
          const frame = window.requestAnimationFrame.bind(window);
          const gap = ${gap > 0 ? gap : 0};
          const late = ${late > 0 ? late : 0};
          const ask = (callback) => frame((time) => callback(time - late));
          window.requestAnimationFrame = (callback) =>
            gap > 0 ? window.setTimeout(() => ask(callback), gap) : ask(callback);
        }`);
      }
      await use(undefined);
    },
    { auto: true },
  ],
});

/** Collects anything the page reports as an error. */
export function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

export interface CameraView {
  focusX: number;
  focusZ: number;
  yaw: number;
  distance: number;
  tilt: number;
}

/*
 * The game offers scripts a few questions on `window.shattersky`: see
 * `TestHooks` in `src/game/game.ts`. They are asked here as text, because
 * these tests are checked without the browser's own types.
 */

/** Where a spot on the ground is in the window. `x` and `z` are in tiles. */
export async function screenOf(
  page: Page,
  x: number,
  z: number,
): Promise<{ x: number; y: number }> {
  const spot = await page.evaluate<{ x: number; y: number } | null>(
    `window.shattersky.screenOf(${x}, ${z})`,
  );
  if (spot === null) throw new Error(`The spot ${x}, ${z} is not on screen.`);
  return spot;
}

/**
 * The kind of structure the picture shows at a spot on the ground, in tiles,
 * or null. This is what was drawn, which the simulation's state cannot tell.
 */
export function drawnAt(page: Page, x: number, z: number): Promise<string | null> {
  return page.evaluate<string | null>(`window.shattersky.drawnAt(${x}, ${z})`);
}

export function cameraView(page: Page): Promise<CameraView> {
  return page.evaluate<CameraView>('window.shattersky.cameraView()');
}

/** The size of one `rem`, which follows the "Interface size" setting. */
export async function remSize(page: Page): Promise<number> {
  const size = await page.evaluate<string>('getComputedStyle(document.documentElement).fontSize');
  return Number.parseFloat(size);
}

/**
 * Waits until the simulation has taken every command sent so far. A command
 * goes in with the next tick, a twentieth of a second later at best, and a
 * script is quick enough to click on the world as it was before.
 */
export async function commandsTaken(page: Page): Promise<void> {
  const tick = page.getByTestId('tick');
  const sent = Number(await tick.textContent());
  await expect.poll(async () => Number(await tick.textContent())).toBeGreaterThan(sent);
}

/**
 * Runs the match on by so many ticks at once, twenty to a second. A test has
 * no patience for a truce or a build time, and waiting for them by the clock
 * would tie it to the speed of the machine.
 */
export async function skipTicks(page: Page, ticks: number): Promise<void> {
  const tick = page.getByTestId('tick');
  const before = Number(await tick.textContent());
  await page.evaluate(`window.shattersky.skip(${ticks})`);
  // The page shows the new moment with its next frame.
  await expect
    .poll(async () => Number(await tick.textContent()))
    .toBeGreaterThanOrEqual(before + ticks);
}

/**
 * Holds the match clock: from here on the match moves only with `skipTicks`,
 * and by the one tick that takes a click's command. A test that counts ticks
 * calls this before the match starts. Otherwise the wall clock runs beside its
 * own count, and a busy build server adds seconds between two of its steps:
 * enough to finish a building the test still expects to see being built.
 */
export async function holdClock(page: Page): Promise<void> {
  await page.waitForFunction('window.shattersky !== undefined');
  await page.evaluate('window.shattersky.holdClock()');
}

/** The middle of every island, in tiles. */
export const MIDDLE = 22;

/** The tabs of the build drawer. The drawer shows the pieces of one tab at a time. */
export type DrawerTab = 'defense' | 'laterDefense' | 'walls' | 'economy' | 'army';

/** Opens a tab of the build drawer, as a click on it does. */
export async function openTab(page: Page, tab: DrawerTab): Promise<void> {
  const button = page.getByTestId(`tab-${tab}`);
  await button.click();
  await expect(button).toHaveAttribute('aria-selected', 'true');
}

export type SettingsTabId =
  'gameplay' | 'controls' | 'graphics' | 'audio' | 'accessibility' | 'interface';

/** Opens Settings (from Main Menu if closed) and switches to the requested tab. */
export async function openSettingsTab(page: Page, tab: SettingsTabId): Promise<void> {
  const settings = page.getByTestId('settings');
  const menuBtn = page.getByTestId('menu-settings');
  await expect(settings.or(menuBtn)).toBeVisible();
  if (!(await settings.isVisible())) {
    await menuBtn.click();
    await expect(settings).toBeVisible();
  }
  const btn = page.getByTestId(`settings-tab-${tab}`);
  await btn.click();
  await expect(btn).toHaveAttribute('aria-selected', 'true');
}

export type ArmoryTabId = 'paragons' | 'forge' | 'vault';

/** Opens the unified Armory modal (if closed) and switches to the requested tab. */
export async function openArmoryTab(page: Page, tab: ArmoryTabId): Promise<void> {
  const tabBtn = page.getByTestId(`armory-tab-${tab}`);
  const menuBtn = page.getByTestId('menu-armory');
  await expect(tabBtn.or(menuBtn)).toBeVisible({ timeout: 60_000 });
  if (!(await tabBtn.isVisible())) {
    await menuBtn.click();
    await expect(tabBtn).toBeVisible({ timeout: 60_000 });
  }
  await tabBtn.click();
  await expect(tabBtn).toHaveAttribute('aria-selected', 'true');
}

export type OnlineTabId = 'quick' | 'lobby' | 'practice' | 'community';

/** Opens Multiplayer (if closed) and switches to the requested tab. */
export async function openOnlineTab(page: Page, tab: OnlineTabId): Promise<void> {
  const online = page.getByTestId('online');
  const menuBtn = page.getByTestId('menu-online');
  await expect(online.or(menuBtn)).toBeVisible();
  if (!(await online.isVisible())) {
    await menuBtn.click();
    await expect(online).toBeVisible();
  }
  const btn =
    tab === 'community'
      ? page.getByTestId('menu-community')
      : page.getByTestId(`online-tab-${tab}`);
  await btn.click();
  if (tab !== 'community') {
    await expect(btn).toHaveAttribute('aria-selected', 'true');
  }
}

/** Opens Multiplayer -> Practice (vs AI) pane from the Main Menu. */
export async function openPractice(page: Page): Promise<void> {
  await openOnlineTab(page, 'practice');
  await expect(page.getByTestId('online-practice-pane')).toBeVisible();
}

export type PracticeModeTestId =
  | 'menu-skirmish'
  | 'menu-free-for-all'
  | 'menu-team'
  | 'menu-quick-raid'
  | 'menu-expedition-solo'
  | 'menu-daily-trial'
  | 'menu-raid-own';

/** Launches a bot/solo Practice mode cleanly from the Main Menu. */
export async function startPracticeMode(page: Page, modeTestId: PracticeModeTestId): Promise<void> {
  await openPractice(page);
  await page.getByTestId(modeTestId).click();
}

/** Opens Quick Guide (if closed) and switches to the requested tab. */
export async function openHelpTab(page: Page, tab: 'basics' | 'icons' | 'controls'): Promise<void> {
  const help = page.getByTestId('help');
  const menuBtn = page.getByTestId('menu-help');
  await expect(help.or(menuBtn)).toBeVisible();
  if (!(await help.isVisible())) {
    await menuBtn.click();
    await expect(help).toBeVisible();
  }
  const btn = page.getByTestId(`help-tab-${tab}`);
  await btn.click();
  await expect(btn).toHaveAttribute('aria-selected', 'true');
}

/** Presses the mouse at one spot on the ground, moves through the others, and lets go. */
export async function dragOnGround(
  page: Page,
  spots: readonly (readonly [number, number])[],
): Promise<void> {
  const [first, ...rest] = spots;
  if (first === undefined) return;
  const start = await screenOf(page, first[0], first[1]);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (const [x, z] of rest) {
    const next = await screenOf(page, x, z);
    await page.mouse.move(next.x, next.y, { steps: 8 });
  }
  await page.mouse.up();
}

export async function clickOnGround(
  page: Page,
  x: number,
  z: number,
  button: 'left' | 'right' = 'left',
): Promise<void> {
  const spot = await screenOf(page, x, z);
  await page.mouse.click(spot.x, spot.y, { button });
}
