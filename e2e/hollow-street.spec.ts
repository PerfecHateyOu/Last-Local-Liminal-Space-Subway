import { expect, runner, test } from './game';

test('opt-in Bedford excerpt compares two dates and retries without creating a campaign save', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('gtrain-settings', JSON.stringify({ fullscreenOnBoard: false, screenEffects: 'reduced' }));
  });
  await page.goto('/');
  await expect(page.getByTestId('hollow-start')).toHaveCount(0);
  await page.goto('/?slice=hollow');
  await page.getByTestId('hollow-start').click();
  const game = runner(page);
  await page.getByTestId('cutscene-skip').click();
  const note = page.getByTestId('field-note');
  await expect(note).toContainText('Bedford');
  const choose = async (text: string) => {
    const bar = page.getByTestId('choice-bar');
    await expect(bar).toContainText(text);
    const buttons = await bar.getByRole('button').allTextContents();
    const index = buttons.findIndex(label => label.includes(text));
    expect(index).toBeGreaterThanOrEqual(0);
    await page.keyboard.press('Digit' + (index + 1));
  };
  await choose('Check the call log');
  await expect(note).toContainText('6:52 AM');
  await choose('Pocket the phone');
  await game(`G.arrive(); advance(3.5);`);
  await choose('Step off');
  await game(`G.skipCutscene();`);
  await choose('Read the timestamp');
  await choose('Compare');
  await expect(note).toContainText('Three Sundays ago', { ignoreCase: true });
  await choose('Keep the receipt');
  await game(`advance(4); G.arrive(); advance(3.5);`);
  await choose('Stay on');
  await choose('two dates');
  await expect(note).toContainText('coffee');
  await choose('Retry from Myrtle');
  await expect(note).toHaveCount(0);
  expect(await game(`return [G.isPractice, G.segIdx, G.hollow.compared, window.__EVP.hasRecorder,
    localStorage.getItem('gtrain-campaign-checkpoint')];`)).toEqual([true, 5, true, true, null]);
});
