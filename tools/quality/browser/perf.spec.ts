/**
 * The performance harness.
 *
 * It plays a scripted scene in the real game and measures every frame: how
 * long it took, how many draw calls it made and how many triangles they held.
 * Then it holds the numbers against the budgets in "Performance and visual
 * targets" of docs/design/technical-plan.md.
 *
 *   pnpm perf                 on this machine, against the client built here
 *   SHATTERSKY_GPU=1 pnpm perf    on a real graphics card, in the installed Chrome
 *
 * Draw calls and triangles are the same on any machine, so their budgets are
 * always enforced. Frame time only means something on a real graphics card.
 * A machine that draws in software reports it and does not judge it.
 */
import { appendFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { ON_REAL_GPU, graphicsOf, openGame, qualityOr, reportPath } from './game.ts';
import type { FrameSample } from './probe.ts';

/**
 * The budgets are the design's for the High preset, so that is what the game
 * is asked to draw. SHATTERSKY_QUALITY measures another preset instead.
 */
const QUALITY = qualityOr('high');

/**
 * The fewest frames a measurement may rest on. A machine that draws in
 * software can take a second over one frame, so it is given longer.
 */
const FEWEST_FRAMES = 20;
/** How much longer than the scene's own time a slow machine may take to draw them. */
const SLOW_MACHINE_EXTRA_MS = 180_000;

/** The limits, from the design's budget table. */
const BUDGETS = {
  drawCalls: 500,
  triangles: 1_500_000,
  /** 60 frames a second is 16.6 ms a frame. */
  frameMs: 16.6,
  /** A frame this long has missed its turn on a 60 Hz screen. */
  droppedFrameMs: 25,
  /** How many frames in a hundred may be dropped. */
  droppedPercent: 1,
} as const;

interface Scene {
  readonly name: string;
  readonly about: string;
  readonly path: string;
  /** Time to let the scene load and settle before measuring. */
  readonly warmUpMs: number;
  readonly measureMs: number;
}

/**
 * The scenes measured. The design asks for a four-raid finale. Add it here
 * when the simulation and the client can play one.
 */
const SCENES: readonly Scene[] = [
  {
    name: 'proving-ground',
    about: 'One island under raid, playing itself',
    path: './?seed=1',
    warmUpMs: 4000,
    measureMs: Number(process.env.PERF_MEASURE_MS ?? 12_000),
  },
];

interface Spread {
  readonly median: number;
  readonly p95: number;
  readonly max: number;
}

function spread(values: readonly number[]): Spread {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (share: number): number =>
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0;
  return { median: at(0.5), p95: at(0.95), max: sorted[sorted.length - 1] ?? 0 };
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

test.describe.configure({ mode: 'serial' });

for (const scene of SCENES) {
  test(`${scene.name} stays inside the budgets`, async ({ page }, testInfo) => {
    test.setTimeout(scene.warmUpMs + scene.measureMs + SLOW_MACHINE_EXTRA_MS + 120_000);
    await openGame(page, scene.path, QUALITY);
    await expect(page.getByTestId('backend')).toHaveText(/^(WebGPU|WebGL 2)$/);
    const graphics = await graphicsOf(page);

    // Memory the page's JavaScript holds, after the browser has tidied up.
    const session = await page.context().newCDPSession(page);
    await session.send('Performance.enable');
    const heapMb = async (): Promise<number> => {
      await session.send('HeapProfiler.collectGarbage');
      const { metrics } = await session.send('Performance.getMetrics');
      const used = metrics.find((metric) => metric.name === 'JSHeapUsedSize')?.value ?? 0;
      return used / (1024 * 1024);
    };

    await page.waitForTimeout(scene.warmUpMs);
    const heapBefore = await heapMb();
    await page.evaluate(() => window.__shatterskyProbe?.reset());
    await page.waitForTimeout(scene.measureMs);
    const frames: FrameSample[] = await page.evaluate(() => window.__shatterskyProbe?.take() ?? []);
    // A slow machine is given more time, until there are enough frames to go on.
    const giveUp = Date.now() + SLOW_MACHINE_EXTRA_MS;
    while (frames.length < FEWEST_FRAMES && Date.now() < giveUp) {
      await page.waitForTimeout(1000);
      frames.push(...(await page.evaluate(() => window.__shatterskyProbe?.take() ?? [])));
    }
    const heapAfter = await heapMb();

    expect(frames.length, 'frames measured').toBeGreaterThanOrEqual(FEWEST_FRAMES);
    const gaps = frames.slice(1).map((frame, i) => frame.t - (frames[i]?.t ?? frame.t));
    const frameMs = spread(gaps);
    const dropped = gaps.filter((gap) => gap > BUDGETS.droppedFrameMs).length;
    const result = {
      scene: scene.name,
      about: scene.about,
      quality: QUALITY,
      graphics,
      judgedFrameTime: !graphics.software,
      viewport: page.viewportSize(),
      frames: frames.length,
      framesPerSecond: round(1000 / (gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length)),
      frameMs: { median: round(frameMs.median), p95: round(frameMs.p95), max: round(frameMs.max) },
      droppedPercent: round((dropped * 100) / gaps.length),
      scriptMs: spread(frames.map((frame) => round(frame.script))),
      drawCalls: spread(frames.map((frame) => frame.draws)),
      triangles: spread(frames.map((frame) => frame.triangles)),
      heapMb: { before: round(heapBefore), after: round(heapAfter) },
    };

    writeFileSync(reportPath(`perf-${scene.name}.json`), `${JSON.stringify(result, null, 2)}\n`);
    await testInfo.attach(`perf-${scene.name}.json`, {
      body: JSON.stringify(result, null, 2),
      contentType: 'application/json',
    });

    const lines = [
      `### Performance: ${scene.name}`,
      '',
      `${scene.about}. Drawn at the ${QUALITY} preset with ${graphics.backend} on ${graphics.renderer}.`,
      '',
      '| Measure | Result | Budget |',
      '| --- | --- | --- |',
      `| Draw calls in the busiest frame | ${result.drawCalls.max} | under ${BUDGETS.drawCalls} |`,
      `| Triangles in the busiest frame | ${result.triangles.max} | under ${BUDGETS.triangles} |`,
      graphics.software
        ? `| Frame time, middle value | ${result.frameMs.median} ms | not judged: this machine draws in software |`
        : `| Frame time, middle value | ${result.frameMs.median} ms | ${BUDGETS.frameMs} ms |`,
      `| Frames dropped | ${result.droppedPercent}% | ${graphics.software ? 'not judged' : `at most ${BUDGETS.droppedPercent}%`} |`,
      `| Game code per frame, middle value | ${result.scriptMs.median} ms | |`,
      `| Memory held by the page's code | ${result.heapMb.before} MB, then ${result.heapMb.after} MB | |`,
      '',
    ];
    console.log(lines.join('\n'));
    if (process.env.GITHUB_STEP_SUMMARY !== undefined) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
    }

    expect
      .soft(result.drawCalls.max, 'draw calls in the busiest frame')
      .toBeLessThan(BUDGETS.drawCalls);
    expect
      .soft(result.triangles.max, 'triangles in the busiest frame')
      .toBeLessThan(BUDGETS.triangles);
    if (!graphics.software) {
      // A screen redraws 60 times a second or more, so a frame that is ready
      // in time shows as 16.7 ms or less. Half a millisecond allows for the
      // browser's own timing.
      expect
        .soft(result.frameMs.median, 'frame time, middle value, in ms')
        .toBeLessThanOrEqual(BUDGETS.frameMs + 0.5);
      expect
        .soft(result.droppedPercent, 'frames dropped, in percent')
        .toBeLessThanOrEqual(BUDGETS.droppedPercent);
    } else if (ON_REAL_GPU) {
      expect(graphics.software, 'SHATTERSKY_GPU=1 was set, but the browser drew in software').toBe(
        false,
      );
    }
  });
}
