/**
 * What the performance and visual checks share: how they open the game and
 * what they ask of it.
 *
 * They lean on four things the game's page must keep, listed under "What the
 * checks need from the game" in docs/testing.md: the `?seed=` address option,
 * the `backend` test id, a frame loop driven by the browser's frame timer, and
 * the saved setting that chooses the picture quality.
 */
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { installProbe } from './probe.ts';

/** Where the checks leave their reports and pictures. Not committed. */
export const REPORTS = join(import.meta.dirname, '..', 'reports');

export function reportPath(...parts: string[]): string {
  const path = join(REPORTS, ...parts);
  mkdirSync(dirname(path), { recursive: true });
  return path;
}

/** True when the checks run on a real graphics card: set SHATTERSKY_GPU=1. */
export const ON_REAL_GPU = process.env.SHATTERSKY_GPU === '1';

export interface Graphics {
  /** `WebGPU` or `WebGL 2`, as the game reports it. */
  readonly backend: string;
  /** The graphics card or software renderer, as the browser names it. */
  readonly renderer: string;
  /** True when the browser draws in software, with no graphics card. */
  readonly software: boolean;
}

/** A picture quality the game can be told to keep. */
export type Quality = 'ultra' | 'high' | 'medium' | 'low';

const QUALITIES: readonly Quality[] = ['ultra', 'high', 'medium', 'low'];

/**
 * The quality asked for with SHATTERSKY_QUALITY, or the one given when nothing
 * was asked for.
 */
export function qualityOr(fallback: Quality): Quality {
  const asked = process.env.SHATTERSKY_QUALITY;
  if (asked === undefined || asked === '') return fallback;
  const found = QUALITIES.find((name) => name === asked);
  if (found === undefined) {
    throw new Error(`SHATTERSKY_QUALITY is "${asked}". It must be one of ${QUALITIES.join(', ')}.`);
  }
  return found;
}

/** Where the game keeps the player's settings in the browser. */
const SETTINGS_KEY = 'shattersky.settings.v1';

/**
 * Opens the game with the probe in place and waits for its 3D view to start.
 *
 * The game is told which picture quality to keep. Left to itself it follows
 * the machine's speed, and steps the quality down on a slow one, so two runs
 * would not draw the same thing.
 */
export async function openGame(page: Page, path: string, quality: Quality): Promise<void> {
  await page.addInitScript(installProbe);
  await page.addInitScript(
    ({ key, value }) => {
      try {
        const saved = JSON.parse(window.localStorage.getItem(key) ?? '{}') as object;
        window.localStorage.setItem(key, JSON.stringify({ ...saved, quality: value }));
      } catch {
        // A browser that refuses storage leaves the game on its own choice.
      }
    },
    { key: SETTINGS_KEY, value: quality },
  );
  await page.goto(path);
  await expect
    .poll(() => page.evaluate(() => window.__shatterskyProbe?.firstFrameAsked === true), {
      message: 'the game should start its frame loop',
      timeout: 60_000,
    })
    .toBe(true);
}

/** Asks the browser what it draws with. */
export async function graphicsOf(page: Page): Promise<Graphics> {
  const backend = (await page.getByTestId('backend').textContent()) ?? 'unknown';
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const names = gl?.getExtension('WEBGL_debug_renderer_info');
    if (gl === null || names === null || names === undefined) return 'unknown';
    return String(gl.getParameter(names.UNMASKED_RENDERER_WEBGL));
  });
  return {
    backend,
    renderer,
    software: /swiftshader|llvmpipe|software|basic render/i.test(renderer),
  };
}
