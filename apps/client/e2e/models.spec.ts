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

test('opens the reference corner on its company, with the controls behind a button', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  // The address is the one the owner is given, with nothing added.
  await page.goto('./lab.html?corner');
  await page.waitForFunction('window.__stageStats && window.__stageStats.frames >= 3', null, {
    timeout: 60_000,
  });

  // The picture has the screen to itself until the controls are asked for.
  const panel = page.locator('#panel');
  await expect(panel).toBeHidden();
  const hint = page.locator('#hint');
  await expect(hint).toBeVisible();
  // A browser that draws without its graphics card says so, and no other does:
  // the corner is judged on the real picture.
  const software = await page.evaluate('window.__stage.software');
  if (software === true) await expect(hint).toContainText('without its graphics card');
  else await expect(hint).toHaveText('Drag to look around. Scroll to zoom.');
  await page.getByRole('button', { name: 'Options' }).click();
  await expect(panel).toBeVisible();
  await expect(page.locator('#view')).toHaveValue('reference');

  // The sharpness buttons show the level the picture is drawn at, and they and
  // the keys 1 to 4 change it on the spot.
  const sharpness = page.getByRole('group', { name: 'Sharpness' });
  const drawnAt = (): Promise<unknown> => page.evaluate('window.__stage.sharpness');
  const pressed = sharpness.getByRole('button', { pressed: true });
  await expect(pressed).toHaveCount(1);
  expect(await pressed.getAttribute('data-sharpness')).toBe(await drawnAt());
  await sharpness.getByRole('button', { name: 'Before' }).click();
  expect(await drawnAt()).toBe('soft');
  await expect(pressed).toHaveText('1 Before');
  await page.keyboard.press('3');
  expect(await drawnAt()).toBe('crisp');
  await expect(pressed).toHaveText('3 Crisp');
  // And the line under them says how the picture is being drawn.
  await expect(page.getByTestId('facts')).toContainText(/quality · \d+ × \d+ pixels/);

  // The three first troops in their squads, and the Paragon.
  // How many of each troop the stage is drawing, by the names it gives its troop meshes.
  // A kind drawing none is left out: some are made before any troop of theirs
  // comes, so that the graphics card has their programs ready.
  const company = await page.evaluate(`(() => {
    const counts = {};
    window.__stage.scene.traverse((object) => {
      if (!object.name.startsWith('troops:') || object.geometry.instanceCount === 0) return;
      counts[object.name.slice('troops:'.length)] = object.geometry.instanceCount;
    });
    return counts;
  })()`);
  expect(company).toEqual({ kindling: 5, glintshot: 3, cragback: 1, orrinVale: 1 });
  expect(errors).toEqual([]);
});
