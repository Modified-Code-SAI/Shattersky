import { expect } from '@playwright/test';
import {
  MIDDLE,
  clickOnGround,
  commandsTaken,
  dragOnGround,
  test,
  watchForErrors,
} from './helpers.ts';

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('menu-build').click();
  await expect(page.getByTestId('piece-wall')).toBeVisible();
  await expect(page.getByTestId('structure-count')).toHaveText('1 of 18 buildings');
});

test('places a building, paints a wall, and raids the result', async ({ page }) => {
  const errors = watchForErrors(page);

  // A turret, west of the Starheart.
  const turret = page.getByTestId('piece-boltTurret');
  await turret.click();
  await expect(turret).toHaveClass(/selected/);
  await clickOnGround(page, MIDDLE - 7.3, MIDDLE - 3.3);
  await expect(turret).toContainText('1/2');
  await expect(page.getByTestId('structure-count')).toHaveText('2 of 18 buildings');

  // The Starheart is in the way here, so nothing is placed and the log says why.
  await clickOnGround(page, MIDDLE - 0.5, MIDDLE - 0.5);
  await expect(turret).toContainText('1/2');
  await expect(page.getByTestId('log')).not.toBeEmpty();
  await clickOnGround(page, MIDDLE, MIDDLE + 12, 'right');
  await expect(turret).not.toHaveClass(/selected/);

  // A wall, painted with one drag around a corner.
  const wall = page.getByTestId('piece-wall');
  await wall.click();
  await dragOnGround(page, [
    [MIDDLE - 7.5, MIDDLE + 5.5],
    [MIDDLE + 4.5, MIDDLE + 5.5],
    [MIDDLE + 4.5, MIDDLE + 8.5],
  ]);
  await expect(wall).toContainText('16/40');
  // Walls do not use up the building limit.
  await expect(page.getByTestId('structure-count')).toHaveText('2 of 18 buildings');
  await page.keyboard.press('Escape');
  await expect(wall).not.toHaveClass(/selected/);

  // Save it, then raid it.
  await page.getByTestId('build-save').click();
  await expect(page.getByTestId('log')).toContainText('Blueprint saved.');
  await page.getByTestId('build-raid').click();
  await expect(page.getByTestId('squad-kindling')).toContainText('×3');
  // The Starheart and the turret count. The wall does not.
  await expect(page.getByTestId('destroyed')).toHaveText('0 of 2 destroyed');

  // The blueprint is still there after a reload, on the menu and in the builder.
  await page.reload();
  await expect(page.getByTestId('menu-raid-own')).toBeEnabled();
  await page.getByTestId('menu-build').click();
  await expect(page.getByTestId('piece-wall')).toContainText('16/40');
  await expect(page.getByTestId('piece-boltTurret')).toContainText('1/2');

  expect(errors).toEqual([]);
});

test('selects a building, turns it and drags it somewhere else', async ({ page }) => {
  await page.getByTestId('piece-warHall').click();
  await clickOnGround(page, MIDDLE - 8.5, MIDDLE + 2.5);
  await expect(page.getByTestId('piece-warHall')).toContainText('1/1');
  // That was the only War Hall this tier allows, so the hand is empty again.
  await expect(page.getByTestId('piece-warHall')).not.toHaveClass(/selected/);

  await clickOnGround(page, MIDDLE - 8.5, MIDDLE + 2.5);
  const selection = page.getByTestId('selection');
  await expect(selection).toContainText('War Hall');
  await page.getByTestId('rotate').click();
  await commandsTaken(page);
  await expect(selection).toContainText('War Hall');

  // Drag it east. It stays selected where it lands, and its old ground is free again.
  await dragOnGround(page, [
    [MIDDLE - 8.5, MIDDLE + 2.5],
    [MIDDLE, MIDDLE + 8.5],
    [MIDDLE + 8.5, MIDDLE + 2.5],
  ]);
  await commandsTaken(page);
  await expect(selection).toContainText('War Hall');
  await clickOnGround(page, MIDDLE - 8.5, MIDDLE + 2.5);
  await expect(selection).toBeHidden();
  await clickOnGround(page, MIDDLE + 8.5, MIDDLE + 2.5);
  await expect(selection).toContainText('War Hall');
});

test('builds with the limits of the tier that is picked', async ({ page }) => {
  const turret = page.getByTestId('piece-boltTurret');
  await expect(turret).toContainText('0/2');
  await page.getByTestId('tier-3').click();
  await expect(page.getByTestId('tier-3')).toHaveAttribute('aria-pressed', 'true');
  await expect(turret).toContainText('0/4');

  await page.getByTestId('piece-wall').click();
  await dragOnGround(page, [
    [MIDDLE - 6.5, MIDDLE + 6.5],
    [MIDDLE - 2.5, MIDDLE + 6.5],
  ]);
  await expect(page.getByTestId('piece-wall')).toContainText('5/100');

  // Clearing the island leaves the lone Starheart.
  await page.getByTestId('build-clear').click();
  await expect(page.getByTestId('piece-wall')).toContainText('0/100');
  await expect(page.getByTestId('log')).toContainText('The island is clear.');
});
