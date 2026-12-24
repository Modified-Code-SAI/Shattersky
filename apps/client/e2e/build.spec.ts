import { expect } from '@playwright/test';
import {
  MIDDLE,
  clickOnGround,
  commandsTaken,
  dragOnGround,
  drawnAt,
  openPractice,
  openTab,
  test,
  type DrawerTab,
  watchForErrors,
} from './helpers.ts';

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await page.getByTestId('menu-build').click();
  // The builder opens its drawer at the defenses.
  await expect(page.getByTestId('tab-defense')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('piece-boltTurret')).toBeVisible();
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
  await openTab(page, 'walls');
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

  // The blueprint is still there after a reload, in Practice (vs AI) and in the builder.
  await expect(page.getByTestId('backend')).toBeAttached();
  await page.waitForLoadState('networkidle');
  await page.reload();
  await openPractice(page);
  await expect(page.getByTestId('menu-raid-own')).toBeEnabled();
  await page.getByTestId('close-panel').click();
  await page.getByTestId('menu-build').click();
  await expect(page.getByTestId('piece-boltTurret')).toContainText('1/2');
  await openTab(page, 'walls');
  await expect(page.getByTestId('piece-wall')).toContainText('16/40');

  expect(errors).toEqual([]);
});

test('selects a building, turns it and drags it somewhere else', async ({ page }) => {
  await openTab(page, 'army');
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
  await expect.poll(() => drawnAt(page, MIDDLE - 8.5, MIDDLE + 2.5)).toBe('warHall');

  // Drag it east. It stays selected where it lands, and its old ground is free again.
  await dragOnGround(page, [
    [MIDDLE - 8.5, MIDDLE + 2.5],
    [MIDDLE, MIDDLE + 8.5],
    [MIDDLE + 8.5, MIDDLE + 2.5],
  ]);
  await commandsTaken(page);
  await expect(selection).toContainText('War Hall');
  // The hall itself is drawn where it landed, and its old ground shows nothing.
  await expect.poll(() => drawnAt(page, MIDDLE + 8.5, MIDDLE + 2.5)).toBe('warHall');
  expect(await drawnAt(page, MIDDLE - 8.5, MIDDLE + 2.5)).not.toBe('warHall');
  await clickOnGround(page, MIDDLE - 8.5, MIDDLE + 2.5);
  await expect(selection).toBeHidden();
  await clickOnGround(page, MIDDLE + 8.5, MIDDLE + 2.5);
  await expect(selection).toContainText('War Hall');
});

test('removes a building with the button and with the key, but never the Starheart', async ({
  page,
}) => {
  const hall = page.getByTestId('piece-warHall');
  const selection = page.getByTestId('selection');
  const remove = page.getByTestId('remove');

  await openTab(page, 'army');
  await hall.click();
  await clickOnGround(page, MIDDLE - 8.5, MIDDLE + 2.5);
  await expect(hall).toContainText('1/1');
  await expect(page.getByTestId('structure-count')).toHaveText('2 of 18 buildings');

  // Select it and take it away with the button.
  await clickOnGround(page, MIDDLE - 8.5, MIDDLE + 2.5);
  await expect(selection).toContainText('War Hall');
  await expect(page.getByTestId('hint')).toContainText('Delete to remove it');
  await remove.click();
  await expect(hall).toContainText('0/1');
  await expect(selection).toBeHidden();
  await expect(page.getByTestId('structure-count')).toHaveText('1 of 18 buildings');
  await expect(page.getByTestId('log')).toContainText('The War Hall was removed.');

  // The ground is free again, and the Delete key does the same.
  await openTab(page, 'defense');
  const turret = page.getByTestId('piece-boltTurret');
  await turret.click();
  await clickOnGround(page, MIDDLE - 8.5, MIDDLE + 2.5);
  await expect(turret).toContainText('1/2');
  await clickOnGround(page, MIDDLE, MIDDLE + 12, 'right');
  await clickOnGround(page, MIDDLE - 8.5, MIDDLE + 2.5);
  await expect(selection).toContainText('Bolt Turret');
  await page.keyboard.press('Delete');
  await expect(turret).toContainText('0/2');
  await expect(selection).toBeHidden();

  // The Starheart can be moved, but there is always one.
  await clickOnGround(page, MIDDLE - 0.5, MIDDLE - 0.5);
  await expect(selection).toContainText('Starheart');
  await expect(remove).toBeDisabled();
  await page.keyboard.press('Delete');
  await expect(page.getByTestId('log')).toContainText('The Starheart cannot be removed.');
  await expect(selection).toContainText('Starheart');
  await expect(page.getByTestId('structure-count')).toHaveText('1 of 18 buildings');
});

test('builds with the limits of the tier that is picked', async ({ page }) => {
  const turret = page.getByTestId('piece-boltTurret');
  await expect(turret).toContainText('0/2');
  await page.getByTestId('tier-3').click();
  await expect(page.getByTestId('tier-3')).toHaveAttribute('aria-pressed', 'true');
  await expect(turret).toContainText('0/4');

  await openTab(page, 'walls');
  await page.getByTestId('piece-wall').click();
  await dragOnGround(page, [
    [MIDDLE - 6.5, MIDDLE + 6.5],
    [MIDDLE - 2.5, MIDDLE + 6.5],
  ]);
  await expect(page.getByTestId('piece-wall')).toContainText('5/100');

  // Clearing the island requires confirmation and leaves the lone Starheart.
  await page.getByTestId('build-clear').click();
  await page.getByTestId('build-clear').click();
  await expect(page.getByTestId('piece-wall')).toContainText('0/100');
  await expect(page.getByTestId('log')).toContainText('The island is clear.');
});

test('aims a Gale Horn, whose wind never turns', async ({ page }) => {
  const errors = watchForErrors(page);
  const hint = page.getByTestId('hint');
  await page.getByTestId('tier-3').click();
  const horn = page.getByTestId('piece-galeHorn');
  await expect(horn).toContainText('0/1');

  // In hand, the hint says what the arrow and the wedge on the ground are for.
  await horn.click();
  await expect(hint).toContainText('It blows raiders back the way the arrow points');
  await expect(hint).toContainText('R to turn it');
  await page.keyboard.press('KeyR');
  await clickOnGround(page, MIDDLE - 6, MIDDLE + 5);
  // The only one of this tier: it stands, and the piece is put away.
  await expect(horn).toContainText('1/1');

  // Standing, it says the same, and can still be turned.
  await clickOnGround(page, MIDDLE - 6, MIDDLE + 5);
  await expect(page.getByTestId('selection')).toContainText('Gale Horn');
  await expect(page.getByTestId('selection-front')).toContainText('never turns. Turn it to aim.');
  await page.getByTestId('rotate').click();
  await page.keyboard.press('KeyR');
  await expect(page.getByTestId('selection')).toContainText('Gale Horn');

  expect(errors).toEqual([]);
});

test('opens a pop-up on what a building is for, over its card', async ({ page }) => {
  const errors = watchForErrors(page);
  const tip = page.getByTestId('tip');
  const turret = page.getByTestId('piece-boltTurret');
  await expect(tip).toHaveCount(0);

  // Resting the pointer on a card opens what the building does, when to use it and its numbers.
  await turret.hover();
  await expect(tip).toBeVisible();
  await expect(tip).toContainText('Bolt Turret');
  await expect(tip).toContainText('Fires quick, single bolts at troops on the ground.');
  await expect(tip).toContainText('Use it:');
  await expect(tip).toContainText('Weak against:');
  await expect(tip).toContainText(/Reach \S+ tiles · ground only/);
  // It opens above the drawer's card, all of it in view.
  const box = await tip.boundingBox();
  const card = await turret.boundingBox();
  const view = page.viewportSize();
  if (box === null || card === null || view === null) throw new Error('Nothing to measure.');
  expect(box.y + box.height).toBeLessThanOrEqual(card.y);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(view.width);

  // A card of a later tier cannot be picked, but its pop-up still says what it is for.
  const caster = page.getByTestId('piece-cometcaster');
  await expect(caster).toBeDisabled();
  await caster.hover();
  await expect(tip).toHaveCount(1);
  await expect(tip).toContainText('Cometcaster');
  await expect(tip).toContainText('Unlocks at tier II.');

  // Off the cards, it closes.
  await page.mouse.move(5, 300);
  await expect(tip).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('switches an Aether Repeater between its modes', async ({ page }) => {
  const errors = watchForErrors(page);
  const weapon = page.getByTestId('selection-weapon');
  await page.getByTestId('tier-4').click();
  await openTab(page, 'laterDefense');
  const card = page.getByTestId('piece-aetherRepeater');
  await expect(card).toHaveAttribute(
    'aria-description',
    /Switch it at home between its modes: Long reach, or Sky and ground\./,
  );
  await card.click();
  await clickOnGround(page, MIDDLE - 6.5, MIDDLE + 5.5);
  await expect(card).toContainText('1/1');

  // Standing, it is in its first mode, and a click puts it in the other.
  await clickOnGround(page, MIDDLE - 6.5, MIDDLE + 5.5);
  await expect(page.getByTestId('selection')).toContainText('Aether Repeater');
  const far = page.getByTestId('mode-longReach');
  const near = page.getByTestId('mode-skyAndGround');
  await expect(far).toHaveAttribute('aria-pressed', 'true');
  await expect(weapon).toContainText('ground only');
  await near.click();
  await expect(near).toHaveAttribute('aria-pressed', 'true');
  await expect(far).toHaveAttribute('aria-pressed', 'false');
  await expect(weapon).toContainText('ground and air');
  await expect(page.getByTestId('log')).toContainText(
    'Your Aether Repeater is set to Sky and ground.',
  );

  expect(errors).toEqual([]);
});

test('says how far a defense reaches: on its card, in hand and where it stands', async ({
  page,
}) => {
  const errors = watchForErrors(page);
  const turret = page.getByTestId('piece-boltTurret');
  const weapon = page.getByTestId('selection-weapon');
  // The numbers are the balance's to change, so only the shape of the line is checked.
  const line = /Reach \S+ tiles · ground only · \d+ damage every \S+s/;

  // The card says what the weapon does to a player who rests the pointer on it.
  await expect(turret).toHaveAttribute('aria-description', line);

  // In hand, the hint says what the line drawn around it is for.
  await turret.click();
  await expect(page.getByTestId('hint')).toContainText('The line around it is how far it reaches.');
  await clickOnGround(page, MIDDLE - 8.5, MIDDLE + 2.5);
  await expect(turret).toContainText('1/2');
  await clickOnGround(page, MIDDLE, MIDDLE + 12, 'right');

  // Standing and picked out, its panel says the same as its card.
  await clickOnGround(page, MIDDLE - 8.5, MIDDLE + 2.5);
  await expect(page.getByTestId('selection')).toContainText('Bolt Turret');
  await expect(weapon).toHaveText(line);

  // The Starheart has no weapon, so its panel has no such line.
  await clickOnGround(page, MIDDLE - 0.5, MIDDLE - 0.5);
  await expect(page.getByTestId('selection')).toContainText('Starheart');
  await expect(weapon).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('keeps the drawer to one tab of pieces, opened by a click or a key', async ({ page }) => {
  /** Exactly one tab is open, and it is this one. */
  const expectOpen = async (tab: DrawerTab): Promise<void> => {
    await expect(page.getByTestId(`tab-${tab}`)).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tab', { selected: true })).toHaveCount(1);
  };
  await expectOpen('defense');
  await expect(page.getByTestId('piece-wall')).toBeHidden();

  // A click opens a tab. Its cards take the number keys from 1.
  await openTab(page, 'walls');
  await expectOpen('walls');
  await expect(page.getByTestId('piece-boltTurret')).toBeHidden();
  const wall = page.getByTestId('piece-wall');
  await expect(wall.locator('.key')).toHaveText('1');
  await page.keyboard.press('Digit1');
  await expect(wall).toHaveClass(/selected/);

  // The keys step through the tabs. The wall stays in hand, and its tab says so.
  await page.keyboard.press('BracketRight');
  await expectOpen('economy');
  await expect(page.getByTestId('piece-quarry').locator('.key')).toHaveText('1');
  await expect(page.getByTestId('tab-walls').locator('.in-hand')).toBeVisible();
  await expect(page.getByTestId('hint')).toContainText('paint a wall');
  await page.keyboard.press('BracketRight');
  await expectOpen('army');
  await page.keyboard.press('BracketRight');
  await expectOpen('defense');
  await page.keyboard.press('BracketLeft');
  await expectOpen('army');
  await page.keyboard.press('Digit1');
  await expect(page.getByTestId('piece-warHall')).toHaveClass(/selected/);

  // Another tier starts the island again, and the drawer stays where it was.
  await page.getByTestId('tier-3').click();
  await expect(page.getByTestId('tier-3')).toHaveAttribute('aria-pressed', 'true');
  await expectOpen('army');
});
