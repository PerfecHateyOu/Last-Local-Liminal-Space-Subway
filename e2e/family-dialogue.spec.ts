import type { Locator } from '@playwright/test';
import { expect, test } from './game';

const state = `return { phase: G.phase, active: G.cutsceneActive, gt: G.GT, san: G.san, sus: G.sus };`;

async function expectTouchTarget(button: Locator) {
  await expect(button).toBeVisible();
  const box = (await button.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(box.y + box.height).toBeLessThanOrEqual(844);
}

test('the family talks from boarding to departure and returns control to the player', async ({ page, game }) => {
  const overlay = page.getByTestId('cutscene-overlay');
  const dialogue = page.getByTestId('cutscene-dialogue');
  const speaker = page.getByTestId('cutscene-speaker');
  const line = page.getByTestId('cutscene-line');
  const next = page.getByRole('button', { name: 'Continue', exact: true });
  const hud = page.getByTestId('hud-route-panel');
  const continueAfter = async (text: string) => {
    await expect(line).toContainText(text);
    await next.click();
  };
  await expect(overlay).toBeVisible();
  // Run the timed boarding beats on the game clock so software WebGL speed
  // cannot determine whether the dialogue assertions see the first prompt.
  await game(`advance(8);`);
  await expect(line).toContainText(/Thirteen stops.*Court Square.*Grandma/, { timeout: 45_000 });
  await expect(speaker).toHaveText('Dad');
  await expect(hud).toBeHidden();

  await page.keyboard.press('Enter');
  await expect(speaker).toHaveText('Mom');
  const windowReply = dialogue.getByRole('button', { name: /somebody in the window/ });
  await expect(windowReply).toBeVisible();
  await page.keyboard.press('Space');
  await expect(windowReply).toBeVisible(); // Continue cannot answer for the player.
  await page.keyboard.press('3');
  await expect(speaker).toHaveText('You');
  await expect(line).toContainText('somebody in the window');

  await page.keyboard.press('Space');
  await continueAfter('look at me a second');
  await expect(line).toContainText(/stay close/i);
  await dialogue.locator('[aria-keyshortcuts="3"]').click();
  await expect(speaker).toHaveText('You');
  await continueAfter('What if I get off');
  await continueAfter('getting off together');
  await continueAfter('corner brownies');
  await continueAfter('wraps mine in foil');
  await continueAfter('his reflection keeps looking');
  await expect(line).toHaveText('What are you looking at, honey?');
  await page.keyboard.press('2');
  await expect(speaker).toHaveText('You');
  await continueAfter('reflection moved');
  await expect(await game(state)).toEqual({ phase: 'intro', active: true, gt: 0, san: 100, sus: 0 });
  await continueAfter('Mom looks at you a little longer');
  await continueAfter('Your hands are cold.');
  await game(`advance(2.5);`);

  await expect(line).toContainText(/Fulton St/, { timeout: 20_000 });
  await expect(speaker).toHaveText('Dad');
  await page.keyboard.press('Enter');
  await expect(overlay).toHaveCount(0);
  await expect(hud).toBeVisible();
  const after = await game(`
    return { phase: G.phase, active: G.cutsceneActive, segIdx: G.segIdx, doorTarget: G.doorTarget,
      san: G.san, sus: G.sus, feed: G.paFeed.map((entry) => entry.text) };`);
  expect(after).toMatchObject({ phase: 'ride', active: false, segIdx: 0, doorTarget: 0, san: 97, sus: 16 });
  expect(after.feed).toEqual(expect.arrayContaining([
    expect.stringContaining('Last Local'),
    expect.stringContaining('Stand clear of the closing doors'),
  ]));
  await page.keyboard.press('KeyL');
  await expect(page.getByRole('dialog', { name: 'MTA Transit Line Switching' })).toBeVisible();
});

test.describe('on a 390 × 844 phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('reply targets fit and skipping after an odd reply takes the calm path', async ({ page, game }) => {
    await game(`advance(8);`);
    const dialogue = page.getByTestId('cutscene-dialogue');
    await page.getByRole('button', { name: 'Continue', exact: true }).tap();
    await expect(page.getByTestId('cutscene-speaker')).toHaveText('Mom');
    const replies = dialogue.getByRole('button', { name: /Grandma|tired|somebody/ });
    await expect(replies).toHaveCount(3);
    for (const reply of await replies.all()) await expectTouchTarget(reply);

    await replies.last().tap();
    await expect(page.getByTestId('cutscene-speaker')).toHaveText('You');
    const skip = page.getByRole('button', { name: 'Skip cutscene' });
    await expectTouchTarget(skip);
    await skip.tap();

    await expect(page.getByTestId('cutscene-overlay')).toHaveCount(0);
    await expect(page.getByTestId('hud-route-panel')).toBeVisible();
    expect(await game(state)).toMatchObject({ phase: 'ride', active: false, san: 98, sus: 0 });
  });
});
