/**
 * The same simulation, in each browser's own JavaScript engine.
 *
 * Node and Chrome share one engine, Firefox has another and Safari a third.
 * Each must play every raid exactly as the others do. This test runs the
 * pinned reference raid and a soak in the browser and compares the results
 * with the same run made here in Node.
 */
import { DEMO_REFERENCE } from '@shattersky/sim';
import { expect, test } from '@playwright/test';
import { runSoak, type SoakOptions, type SoakReport } from '../src/soak/soak.ts';

const OPTIONS: SoakOptions = {
  firstSeed: 9000,
  raids: Number(process.env.ENGINE_RAIDS ?? 40),
};

let inNode: SoakReport | null = null;

test('plays every raid exactly as Node does', async ({ page, browserName }) => {
  inNode ??= runSoak(OPTIONS);
  expect(inNode.failures, 'the soak in Node').toEqual([]);

  await page.goto('./');
  await expect(page.locator('#status')).toHaveText('Ready');

  const reference = await page.evaluate(() => window.shatterskyReference?.());
  expect(reference, `the reference raid in ${browserName}`).toBe(DEMO_REFERENCE.checksum);

  const inBrowser = await page.evaluate((options) => window.shatterskySoak?.(options), OPTIONS);
  expect(inBrowser?.failures, `the soak in ${browserName}`).toEqual([]);
  expect(inBrowser?.digest, `the soak digest in ${browserName}`).toBe(inNode.digest);
  expect(inBrowser).toEqual(inNode);
});
