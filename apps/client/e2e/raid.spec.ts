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
