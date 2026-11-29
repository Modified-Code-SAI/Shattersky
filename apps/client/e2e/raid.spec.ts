import { expect } from '@playwright/test';
import {
  MIDDLE,
  cameraView,
  clickOnGround,
  dragOnGround,
  screenOf,
  test,
  watchForErrors,
} from './helpers.ts';

test.beforeEach(async ({ page }) => {
  await page.goto('./?auto=0');
  await expect(page.getByTestId('squad-kindling')).toContainText('×3');
});

test('sends a squad at a building with a drag from its landing spot', async ({ page }) => {
  const errors = watchForErrors(page);
  const cragback = page.getByTestId('squad-cragback');
  await cragback.click();
  // From the near side of the ring to the Starheart in the middle.
  await dragOnGround(page, [
    [MIDDLE + 13, MIDDLE + 13],
    [MIDDLE + 6, MIDDLE + 6],
    [MIDDLE + 0.5, MIDDLE + 0.5],
  ]);
  await expect(cragback).toContainText('×1');
  await expect(page.getByTestId('log')).toContainText('A Cragback squad landed.');
  expect(errors).toEqual([]);
});

test('lands a line of squads with Shift and a drag', async ({ page }) => {
  const kindling = page.getByTestId('squad-kindling');
  await kindling.click();
  await page.keyboard.down('Shift');
  await dragOnGround(page, [
    [MIDDLE + 4, MIDDLE + 19],
    [MIDDLE + 10, MIDDLE + 16.5],
    [MIDDLE + 16, MIDDLE + 11],
  ]);
  await page.keyboard.up('Shift');
  // All three squads went down in the one stroke, and the card went back.
  await expect(kindling).toContainText('×0');
  await expect(kindling).toBeDisabled();
  await expect(kindling).not.toHaveClass(/selected/);
});

/** The side of a troop's picture as it is saved, in pixels. See `pnpm portraits`. */
const PORTRAIT_SIDE = 192;

test('shows each troop on its card, with the sign of what it does', async ({ page }) => {
  const meanings = [
    ['kindling', 'Many small fighters, hand to hand'],
    ['glintshot', 'Shoots from a distance'],
    ['cragback', 'Takes the blows for the others'],
  ] as const;
  for (const [unit, meaning] of meanings) {
    const card = page.getByTestId(`squad-${unit}`);
    const picture = card.locator('img');
    await expect(picture).toBeVisible();
    // A file that did not load has no size of its own.
    await expect(picture).toHaveJSProperty('naturalWidth', PORTRAIT_SIDE);
    await expect(page.getByTestId(`sign-${unit}`)).toHaveAttribute('data-meaning', meaning);
    await expect(card).toHaveAttribute('aria-description', new RegExp(meaning));
  }
  // The key that picks a card sits on its picture, and the Paragon has a picture too.
  await expect(page.getByTestId('squad-kindling').locator('.key')).toHaveText('1');
  const hero = page.getByTestId('paragon').locator('img');
  await expect(hero).toBeVisible();
  await expect(hero).toHaveJSProperty('naturalWidth', PORTRAIT_SIDE);
});

test('picks cards with the number keys and puts them down with a right click', async ({ page }) => {
  const glintshot = page.getByTestId('squad-glintshot');
  await page.keyboard.press('Digit2');
  await expect(glintshot).toHaveClass(/selected/);
  await expect(page.getByTestId('hint')).toContainText('Click the sandy ring');

  await clickOnGround(page, MIDDLE, MIDDLE, 'right');
  await expect(glintshot).not.toHaveClass(/selected/);

  // The same key picks it up and puts it down.
  await page.keyboard.press('Digit2');
  await page.keyboard.press('Digit2');
  await expect(glintshot).not.toHaveClass(/selected/);
});

test('moves the camera with the keys, the wheel and a drag', async ({ page }) => {
  const start = await cameraView(page);

  // W A S D slides the view.
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(400);
  await page.keyboard.up('KeyD');
  await expect
    .poll(async () => {
      const panned = await cameraView(page);
      return Math.hypot(panned.focusX - start.focusX, panned.focusZ - start.focusZ);
    })
    .toBeGreaterThan(2);

  // Q and E turn it.
  await page.keyboard.down('KeyE');
  await page.waitForTimeout(300);
  await page.keyboard.up('KeyE');
  await expect.poll(async () => (await cameraView(page)).yaw).not.toBeCloseTo(start.yaw, 1);

  // The wheel zooms in.
  await page.mouse.move(640, 400);
  await page.mouse.wheel(0, -600);
  await expect
    .poll(async () => (await cameraView(page)).distance)
    .toBeLessThan(start.distance * 0.8);

  // With nothing in hand, a drag on the view turns and tilts it.
  const before = await cameraView(page);
  await page.mouse.move(500, 400);
  await page.mouse.down();
  await page.mouse.move(640, 340, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await cameraView(page)).yaw).not.toBeCloseTo(before.yaw, 1);
  await expect.poll(async () => (await cameraView(page)).tilt).not.toBeCloseTo(before.tilt, 2);

  // Home shows the whole island again.
  await page.keyboard.press('Home');
  await expect.poll(async () => (await cameraView(page)).distance).toBeCloseTo(start.distance, 0);
  await expect.poll(async () => (await cameraView(page)).focusX).toBeCloseTo(MIDDLE, 0);
});

test('keeps the view on the island however far it is pushed', async ({ page }) => {
  const fromMiddle = async (): Promise<number> => {
    const view = await cameraView(page);
    return Math.hypot(view.focusX - MIDDLE, view.focusZ - MIDDLE);
  };
  await page.keyboard.down('KeyA');
  await page.waitForTimeout(2500);
  await page.keyboard.up('KeyA');
  // It went a long way, and stopped at the rim.
  await expect.poll(fromMiddle).toBeGreaterThan(15);
  expect(await fromMiddle()).toBeLessThanOrEqual(22.01);
  // The middle of the island is still somewhere to be found.
  await page.keyboard.press('Home');
  await expect.poll(async () => (await screenOf(page, MIDDLE, MIDDLE)).x).toBeCloseTo(640, -1);
});

test('lands the Paragon and uses his powers', async ({ page }) => {
  const errors = watchForErrors(page);
  const paragon = page.getByTestId('paragon');
  const hurl = page.getByTestId('power-1');
  const titanform = page.getByTestId('power-3');
  const log = page.getByTestId('log');

  // He waits on the skyship, and his powers wait with him.
  await expect(paragon).toContainText('Ready to land');
  await expect(hurl).toBeDisabled();
  await expect(titanform).toBeDisabled();

  // His card follows the squads' cards on the number keys.
  await page.keyboard.press('Digit4');
  await expect(paragon).toHaveClass(/selected/);
  await clickOnGround(page, MIDDLE, MIDDLE + 19.5);
  await expect(log).toContainText('Orrin Vale landed.');
  await expect(paragon).toContainText(/\d+ of \d+/);
  await expect(paragon).toBeDisabled();

  // A power that is aimed: pick it, then click where it should strike.
  await expect(hurl).toBeEnabled();
  await page.keyboard.press('KeyF');
  await expect(hurl).toHaveClass(/selected/);
  await expect(page.getByTestId('hint')).toContainText('Click where the power should strike');
  await clickOnGround(page, MIDDLE - 1.5, MIDDLE + 6.5);
  await expect(log).toContainText('Orrin Vale used Boulder Hurl.');
  await expect(hurl).not.toHaveClass(/selected/);
  // It is spent for a while, and its card counts the seconds.
  await expect(hurl).toBeDisabled();
  await expect(hurl).toContainText(/\d+s/);

  // A power with nothing to aim goes off as its key is pressed, and takes its price.
  await expect(titanform).toBeEnabled();
  await page.keyboard.press('KeyR');
  await expect(log).toContainText('Orrin Vale used Titanform.');
  await expect(titanform).toBeDisabled();

  expect(errors).toEqual([]);
});

test('casts an Invocation where the player clicks', async ({ page }) => {
  const errors = watchForErrors(page);
  const starstrike = page.getByTestId('invocation-starstrike');
  const mending = page.getByTestId('invocation-mendingLight');
  await expect(starstrike).toContainText('×1');

  await page.keyboard.press('KeyZ');
  await expect(starstrike).toHaveClass(/selected/);
  // A right click puts it away unspent.
  await clickOnGround(page, MIDDLE, MIDDLE, 'right');
  await expect(starstrike).not.toHaveClass(/selected/);
  await expect(starstrike).toContainText('×1');

  // On the Bolt Turret, by the gate.
  await starstrike.click();
  await clickOnGround(page, MIDDLE - 5.5, MIDDLE + 3.5);
  await expect(page.getByTestId('log')).toContainText('Starstrike was cast.');
  await expect(starstrike).toContainText('×0');
  await expect(starstrike).toBeDisabled();
  // The other one is still there to use.
  await expect(mending).toContainText('×1');
  await expect(mending).toBeEnabled();

  expect(errors).toEqual([]);
});

test('retreats, shows how the raid went, and starts another', async ({ page }) => {
  await page.getByTestId('retreat').click();
  const result = page.getByTestId('result');
  await expect(result).toBeVisible();
  await expect(result).toContainText('Retreat');
  await expect(result).toContainText('No Sigils earned.');
  await expect(page.getByTestId('clock')).toHaveText('Raid over');

  await page.getByTestId('restart').click();
  await expect(result).toBeHidden();
  await expect(page.getByTestId('squad-kindling')).toContainText('×3');
  await expect(page.getByTestId('clock')).toHaveText(/^Assault \d:\d\d$/);
});
