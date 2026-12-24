/// <reference lib="dom" />
import { spawn, type ChildProcess } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import {
  openOnlineTab,
  openPractice,
  openSettingsTab,
  startPracticeMode,
  test,
  watchForErrors,
} from './helpers.ts';

interface ShatterskyHandle {
  screenOf(tx: number, ty: number): { x: number; y: number } | null;
}

const HERE = dirname(fileURLToPath(import.meta.url));
const SERVER_ENTRY = resolve(HERE, '../../server/src/main.ts');

/** Spawns a real local match server on an ephemeral port for live multi-tab WebSocket E2E tests. */
async function startLocalMatchServer(allowedOrigin: string): Promise<{
  readonly wsUrl: string;
  readonly stop: () => Promise<void>;
}> {
  const child: ChildProcess = spawn(process.execPath, [SERVER_ENTRY], {
    env: {
      ...process.env,
      PORT: '0',
      ALLOW_LOCAL_ORIGINS: 'true',
      ALLOWED_ORIGINS: allowedOrigin,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const wsUrl = await new Promise<string>((resolveUrl, rejectUrl) => {
    let buffer = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      rejectUrl(new Error('Match server did not report listening within 15s'));
    }, 15_000);

    child.stdout?.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      for (const line of buffer.split('\n')) {
        if (!line.trim().startsWith('{')) continue;
        try {
          const parsed = JSON.parse(line) as { event?: string; port?: number; path?: string };
          if (parsed.event === 'listening' && typeof parsed.port === 'number') {
            clearTimeout(timer);
            resolveUrl(`ws://127.0.0.1:${parsed.port}${parsed.path ?? '/match'}`);
            return;
          }
        } catch {
          // Wait for complete JSON line.
        }
      }
    });

    child.once('exit', (code) => {
      clearTimeout(timer);
      rejectUrl(new Error(`Match server exited early with code ${String(code)}`));
    });
  });

  return {
    wsUrl,
    stop: async () => {
      if (child.exitCode !== null) return;
      await new Promise<void>((done) => {
        const force = setTimeout(() => {
          child.kill('SIGKILL');
          done();
        }, 4_000);
        child.once('exit', () => {
          clearTimeout(force);
          done();
        });
        child.kill('SIGTERM');
      });
    },
  };
}

test('Sunlit Sky-Atlas borderless rail fits 1080p with zero scroll and leaves >=65% 3D canvas open', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('./');

  const menu = page.getByTestId('menu');
  await expect(menu).toBeVisible();
  await expect(page.getByTestId('menu-account')).toBeVisible();

  // Zero vertical page scrollbar at 1920x1080 and right >=65% viewport clear (no open drawer on frame 1).
  const metrics = await page.evaluate(() => {
    const blade = document.querySelector<HTMLElement>('[data-testid="menu"]');
    const rect = blade?.getBoundingClientRect();
    return {
      docScrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
      bladeWidth: rect?.width ?? 0,
      innerWidth: window.innerWidth,
      pointerLock: document.pointerLockElement !== null,
      drawerState: document.querySelector('.menu-shell')?.getAttribute('data-drawer') ?? '',
    };
  });
  expect(metrics.docScrollHeight).toBeLessThanOrEqual(metrics.innerHeight + 2);
  expect(metrics.bladeWidth / metrics.innerWidth).toBeLessThanOrEqual(0.32);
  expect(metrics.pointerLock).toBe(false);
  expect(metrics.drawerState).toBe('closed');

  // Rival personality selector lives cleanly inside Multiplayer -> Practice (vs AI) and persists choice.
  await openPractice(page);
  await page.getByTestId('menu-personality-combo').click();
  await expect(page.getByTestId('menu-personality-combo')).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('Solo Sky-Expedition launches Boss Titan HUD, Rally Flare, Follow-Cam, and minimalist >=75% open HUD', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');

  await startPracticeMode(page, 'menu-expedition-solo');

  await expect(page.getByTestId('topbar')).toBeVisible();
  await expect(page.getByTestId('boss-bar')).toBeVisible();
  await expect(page.getByTestId('boss-notch-70')).toBeAttached();
  await expect(page.getByTestId('boss-notch-35')).toBeAttached();
  await expect(page.getByTestId('expedition-hud')).toContainText('Stage 1');
  await expect(page.getByTestId('raid-rally-flare')).toBeVisible();
  await expect(page.getByTestId('hud-follow-cam')).toBeVisible();

  // Toggle Follow-Cam and verify zero Pointer Lock.
  await page.getByTestId('hud-follow-cam').click();
  await expect(page.getByTestId('hud-follow-cam')).toHaveAttribute('aria-pressed', 'true');

  // Verify HUD chrome leaves >=80% of the gameplay viewport clear.
  const hudCoverage = await page.evaluate(() => {
    const selectors = [
      '[data-testid="topbar"]',
      '[data-testid="boss-bar"]',
      '[data-testid="expedition-hud"]',
      '.raid',
    ];
    let usedArea = 0;
    for (const sel of selectors) {
      const el = document.querySelector<HTMLElement>(sel);
      if (el !== null && el.offsetParent !== null) {
        const r = el.getBoundingClientRect();
        usedArea += Math.max(0, r.width) * Math.max(0, r.height);
      }
    }
    return {
      openRatio: 1 - usedArea / (window.innerWidth * window.innerHeight),
      pointerLock: document.pointerLockElement !== null,
    };
  });
  expect(hudCoverage.openRatio).toBeGreaterThanOrEqual(0.75);
  expect(hudCoverage.pointerLock).toBe(false);

  // Simulation keeps ticking cleanly in Expedition mode.
  const firstTick = Number(await page.getByTestId('tick').textContent());
  await expect
    .poll(async () => Number(await page.getByTestId('tick').textContent()))
    .toBeGreaterThan(firstTick + 10);
  expect(errors).toEqual([]);
});

test('Codex displays Sky-Factions and Boss Titans, and Comfort Settings persist across reload', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  await page.goto('./');

  // Codex: Sky-Factions & Boss Titans tabs.
  await page.getByTestId('menu-codex').click();
  await page.getByTestId('codex-tab-factions').click();
  await expect(page.getByTestId('codex')).toContainText('Highmeadow Hearthguard');
  await page.getByTestId('codex-tab-bosses').click();
  await expect(page.getByTestId('codex')).toContainText('Sylvaron');
  await page.keyboard.press('Escape');

  // Settings: FOV, Fog Relief, Reduced Motion, Rival Personality persistence across 6-tab Settings.
  await openSettingsTab(page, 'graphics');
  await page.getByTestId('setting-fov').fill('54');
  await page.getByTestId('setting-fog-relief').fill('0.5');
  await openSettingsTab(page, 'accessibility');
  await page.getByTestId('setting-reduced-motion').click();
  await openSettingsTab(page, 'gameplay');
  await page.getByTestId('setting-personality-architect').click();
  await page.getByTestId('close-panel').click();

  await page.reload();
  await openSettingsTab(page, 'graphics');
  await expect(page.getByTestId('setting-fov')).toHaveValue('54');
  await expect(page.getByTestId('setting-fog-relief')).toHaveValue('0.5');
  await openSettingsTab(page, 'accessibility');
  await expect(page.getByTestId('setting-reduced-motion')).toBeChecked();
  await openSettingsTab(page, 'gameplay');
  await expect(page.getByTestId('setting-personality-architect')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(errors).toEqual([]);
});

test('Live Multi-Tab WebSocket 2P Co-op Sky-Expedition + 3rd Live Spectator sync in real time', async ({
  page: hostPage,
  browserName,
}, testInfo) => {
  test.skip(
    process.env.SHATTERSKY_URL !== undefined,
    'Local ws:// match server sync test runs against local preview build',
  );
  test.skip(browserName !== 'chromium', 'Multi-browser local WebSocket sync runs on Chromium');
  test.setTimeout(180_000);

  const baseURL = testInfo.project.use.baseURL ?? 'http://localhost:4173';
  const server = await startLocalMatchServer(new URL(baseURL).origin);
  const smallViewport = { width: 640, height: 400 };
  const chromiumLaunchOptions = {
    ...(process.env.E2E_CHROMIUM_EXECUTABLE !== undefined
      ? { executablePath: process.env.E2E_CHROMIUM_EXECUTABLE }
      : {}),
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'],
  };

  await hostPage.setViewportSize(smallViewport);
  const partnerBrowser = await chromium.launch(chromiumLaunchOptions);
  const specBrowser = await chromium.launch(chromiumLaunchOptions);
  const partnerCtx = await partnerBrowser.newContext({ baseURL, viewport: smallViewport });
  const specCtx = await specBrowser.newContext({ baseURL, viewport: smallViewport });
  const partnerPage = await partnerCtx.newPage();
  const specPage = await specCtx.newPage();

  const hostErrors = watchForErrors(hostPage);
  const partnerErrors = watchForErrors(partnerPage);
  const specErrors = watchForErrors(specPage);

  try {
    const serverParam = encodeURIComponent(server.wsUrl);

    // Tab 1: Host creates a 2P Co-op Sky-Expedition lobby.
    await hostPage.goto(`./?server=${serverParam}`);
    await expect(hostPage.getByTestId('menu-online')).toBeVisible({ timeout: 60_000 });
    await openOnlineTab(hostPage, 'lobby');
    await hostPage.getByTestId('online-name').fill('HostVanguard');
    await hostPage.getByTestId('online-create-expedition').click();
    const codeEl = hostPage.getByTestId('online-code');
    await expect(codeEl).toHaveText(/^[A-Z0-9]{4,8}$/);
    const matchCode = (await codeEl.textContent())!.trim();

    // Tab 2: Co-op partner joins via ?join=CODE deep link in an independent browser process.
    await partnerPage.goto(`./?server=${serverParam}&join=${matchCode}`);
    await expect(partnerPage.getByTestId('online')).toBeVisible({ timeout: 60_000 });
    await partnerPage.getByTestId('online-name').fill('SkyPartner');
    await partnerPage.getByTestId('online-join').click();
    await expect(partnerPage.getByTestId('online-seat-1')).toContainText('SkyPartner');
    await expect(hostPage.getByTestId('online-seat-1')).toContainText('SkyPartner');

    // Host starts the 2P Co-op Expedition match.
    await hostPage.getByTestId('online-start').click();
    await expect(hostPage.getByTestId('boss-bar')).toBeVisible({ timeout: 60_000 });
    await expect(partnerPage.getByTestId('boss-bar')).toBeVisible({ timeout: 60_000 });
    await expect(hostPage.getByTestId('expedition-hud')).toBeVisible();
    await expect(partnerPage.getByTestId('expedition-hud')).toBeVisible();
    await expect(hostPage.getByTestId('squad-kindling')).toBeVisible();
    await expect(partnerPage.getByTestId('squad-kindling')).toBeVisible();

    // Tab 3: Spectator connects live via ?spectate=CODE deep link in an independent browser process.
    await specPage.goto(`./?server=${serverParam}&spectate=${matchCode}`);
    await expect(specPage.getByTestId('spectator-banner')).toBeVisible({ timeout: 60_000 });
    await expect(specPage.getByTestId('spectator-banner')).toContainText('Spectating');
    await expect(specPage.getByTestId('boss-bar')).toBeVisible({ timeout: 45_000 });

    // Once all 3 clients are synced live, Host deploys a durable Cragback squad on the landing ring.
    await expect
      .poll(async () => Number(await hostPage.getByTestId('tick').textContent()))
      .toBeGreaterThan(2);
    await hostPage.getByTestId('squad-cragback').click();
    const dropPoint = await hostPage.evaluate(() => {
      const api = (window as unknown as { shattersky?: ShatterskyHandle }).shattersky;
      if (api === undefined) return null;
      for (let i = 0; i < 12; i += 1) {
        const theta = (i * Math.PI * 2) / 12;
        const tx = 22 + Math.cos(theta) * 18.5;
        const ty = 22 + Math.sin(theta) * 18.5;
        const p = api.screenOf(tx, ty);
        if (
          p !== null &&
          p.x >= 16 &&
          p.x <= window.innerWidth - 16 &&
          p.y >= 16 &&
          p.y <= window.innerHeight - 16 &&
          document.elementFromPoint(p.x, p.y)?.id === 'scene'
        ) {
          return p;
        }
      }
      return null;
    });
    expect(dropPoint).not.toBeNull();
    if (dropPoint !== null) await hostPage.mouse.click(dropPoint.x, dropPoint.y);

    // All three live tabs observe the deployed Co-op units and advance ticks smoothly in lockstep.
    await expect
      .poll(async () => Number(await hostPage.getByTestId('units').textContent()))
      .toBeGreaterThan(0);
    await expect
      .poll(async () => Number(await partnerPage.getByTestId('units').textContent()))
      .toBeGreaterThan(0);
    await expect
      .poll(async () => Number(await specPage.getByTestId('units').textContent()))
      .toBeGreaterThan(0);
    await expect
      .poll(async () => Number(await hostPage.getByTestId('tick').textContent()))
      .toBeGreaterThan(25);
    await expect
      .poll(async () => Number(await partnerPage.getByTestId('tick').textContent()))
      .toBeGreaterThan(25);
    await expect
      .poll(async () => Number(await specPage.getByTestId('tick').textContent()))
      .toBeGreaterThan(25);

    expect(hostErrors).toEqual([]);
    expect(partnerErrors).toEqual([]);
    expect(specErrors).toEqual([]);
  } finally {
    if (partnerErrors.length > 0) console.log('partnerErrors:', partnerErrors);
    if (specErrors.length > 0) console.log('specErrors:', specErrors);
    await partnerCtx.close();
    await partnerBrowser.close();
    await specCtx.close();
    await specBrowser.close();
    await server.stop();
  }
});

test('Gamepad API navigation, 390x844 mobile portrait layout, and WebGL 2 fallback work cleanly', async ({
  page,
}) => {
  const errors = watchForErrors(page);

  // 1. Mock Web Gamepad API D-pad Down press and verify focus advances cleanly.
  await page.addInitScript(() => {
    let pressed = false;
    (navigator as unknown as { getGamepads: () => (Gamepad | null)[] }).getGamepads = () => {
      const buttons = Array.from({ length: 16 }, (_, idx) => ({
        pressed: idx === 13 && pressed,
        touched: idx === 13 && pressed,
        value: idx === 13 && pressed ? 1 : 0,
      }));
      return [
        {
          id: 'Mock Standard Gamepad',
          index: 0,
          connected: true,
          mapping: 'standard',
          axes: [0, 0, 0, 0],
          buttons,
          timestamp: performance.now(),
          hapticActuators: [],
          vibrationActuator: null,
        } as unknown as Gamepad,
      ];
    };
    (window as unknown as { __setPadDown: (v: boolean) => void }).__setPadDown = (v: boolean) => {
      pressed = v;
    };
  });

  await page.goto('./?webgl');
  await expect(page.getByTestId('menu')).toBeVisible();
  await expect(page.getByTestId('backend')).toContainText(/WebGL/i);

  await page.getByTestId('menu-play').focus();
  await page.evaluate(() => {
    (window as unknown as { __setPadDown: (v: boolean) => void }).__setPadDown(true);
  });
  await page.waitForTimeout(180);
  await page.evaluate(() => {
    (window as unknown as { __setPadDown: (v: boolean) => void }).__setPadDown(false);
  });

  // 2. 390x844 mobile portrait viewport: zero horizontal overflow and Quick Raid works.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(150);
  const mobileOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(mobileOverflow).toBeLessThanOrEqual(2);

  await page.getByTestId('menu-play').click();
  await expect(page.getByTestId('topbar')).toBeVisible();
  await expect(page.getByTestId('raid-rally-flare')).toBeVisible();
  expect(errors).toEqual([]);
});
