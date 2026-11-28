import { expect } from '@playwright/test';
import { test, watchForErrors } from './helpers.ts';

interface ModelSummary {
  structures: string[];
  wall: boolean;
  troops: string[];
  scenery: string[];
}

test('draws the art pipeline’s models in place of the stand-ins', async ({ page }) => {
  const errors = watchForErrors(page);
  // A model that fails to load is not an error: its stand-in is drawn and a warning says so.
  const warnings: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'warning' && message.text().includes('model')) {
      warnings.push(message.text());
    }
  });

  // The look lab draws the renderer alone, with one of everything on the island.
  await page.goto('./lab.html?quality=low&bare');
  const handle = await page.waitForFunction('window.__stageModels', null, { timeout: 60_000 });
  const models = (await handle.jsonValue()) as ModelSummary;

  expect(models.structures).toEqual(
    expect.arrayContaining([
      'aetherCistern',
      'aetherWell',
      'boltTurret',
      'invocationForge',
      'launchPlate',
      'quarry',
      'shardReliquary',
      'snapmine',
      'starheart',
      'stoneVault',
      'warHall',
      'watchspire',
    ]),
  );
  expect(models.wall).toBe(true);
  expect(models.troops).toEqual(
    expect.arrayContaining(['cragback', 'glintshot', 'kindling', 'orrinVale']),
  );
  for (const kind of ['tree', 'bush', 'mound']) {
    expect(models.scenery.filter((name) => name.startsWith(`${kind}_`)).length).toBeGreaterThan(0);
  }
  expect(warnings).toEqual([]);
  expect(errors).toEqual([]);
});
