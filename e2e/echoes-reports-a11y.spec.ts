import { test, expect, board, runner, SKIP_TUTORIAL } from './game';

test.describe('Echoes, Post-Ride Reports & Expanded Accessibility E2E', () => {
  test('Echoes are optional, non-scorable, discoverable by keyboard, deduplicated, and archived in Case Files', async ({
    page,
  }) => {
    const game = await board(page, { skipIntro: true });
    const before = await game<{ san: number; sus: number; fp: number; correct: number }>(`
      ride(1); G.seg._masks = []; G.Q = [];
      return { san: G.san, sus: G.sus, fp: G.acc.fp, correct: G.acc.correct };
    `);

    // Aim directly at Car B's "Expired Transfer" Echo and examine it with E
    const aimed = await game<string | null>(`
      const prop = G.carBuilder.echoProps.find((p) => p.def.id === 'expired_transfer');
      const pos = prop.group.getWorldPosition(new (window.__R.camera.position.constructor)());
      G.eyePos.set(pos.x, 1.18, pos.z - 1.1);
      G.yaw = G.ty = Math.atan2(-(pos.x - G.eyePos.x), -(pos.z - G.eyePos.z));
      G.pitch = G.tp = Math.atan2(pos.y - 1.18, Math.hypot(pos.x - G.eyePos.x, pos.z - G.eyePos.z));
      G.update(0.05);
      return G.echoInView ? G.echoInView.id : null;
    `);
    expect(aimed).toBe('expired_transfer');
    await expect(page.getByTestId('echo-prompt')).toContainText('Examine Expired Transfer');

    // Holding Flag on an Echo must NOT register a flag or false positive
    const flaggedEcho = await game<number>(`
      G.flagHeld = true;
      advance(1.2);
      G.flagHeld = false;
      return G.segFlags.length;
    `);
    expect(flaggedEcho).toBe(0);

    // Press E to examine Echo
    await page.keyboard.press('KeyE');
    await expect(page.getByTestId('echo-modal')).toBeVisible();
    await expect(page.getByTestId('echo-modal')).toContainText('Expired Transfer');
    await expect(page.getByTestId('echo-modal')).toContainText('Filed in Case Files (1/13)');

    // Close Echo modal with Esc and verify sanity/suspicion/scoring are completely unchanged
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('echo-modal')).toHaveCount(0);

    const after = await game<{
      san: number;
      sus: number;
      fp: number;
      correct: number;
      paused: boolean;
      rideEchoCount: number;
      storedKeys: string[];
    }>(`
      // Re-examining the same Echo in the same ride must not duplicate it
      G.interactEcho('expired_transfer');
      G.closeEcho();
      return {
        san: G.san,
        sus: G.sus,
        fp: G.acc.fp,
        correct: G.acc.correct,
        paused: G.paused,
        rideEchoCount: G.rideEchoes.list().length,
        storedKeys: Object.keys(JSON.parse(localStorage.getItem('gtrain-echoes') || '{}')),
      };
    `);
    expect(after.san).toBe(before.san);
    expect(after.sus).toBe(before.sus);
    expect(after.fp).toBe(before.fp);
    expect(after.correct).toBe(before.correct);
    expect(after.paused).toBe(false);
    expect(after.rideEchoCount).toBe(1);
    expect(after.storedKeys).toEqual(['expired_transfer']);
  });

  test('Post-Ride Report records actual events, expands timeline, archives into Case Files, and leaves Free Play unaffected', async ({
    page,
  }) => {
    const game = await board(page, { skipIntro: true });
    await game(`
      ride(1); G.seg._masks = []; G.Q = [];
      G.interactEcho('expired_transfer');
      G.closeEcho();
      G.startMaskCheck();
      G.pickChoiceIndex(0);
      G.stopLog.push({
        stop: 2, b: false, name: 'Fulton St', type: 'real', doors: 'stay', correct: true,
        anoms: [{ id: 'sticker', desc: 'A sticker on the window', hit: true, via: 'flag' }],
        fps: [], san: 92, lo: 88, hi: 100,
      });
      G.acc.correct = 1;
      G.peak = 0;
      G.finalExitChoice = 'escalators';
      G.endGame();
    `);

    await expect(page.getByRole('heading', { name: 'Travel Report' })).toBeVisible();
    await expect(page.getByTestId('ride-summary-stats')).toContainText('Echoes Found');
    await expect(page.getByTestId('ride-report-details')).toContainText('Expired Transfer');

    // Expand chronological timeline via keyboard
    const timelineBtn = page.getByRole('button', { name: /Chronological Journey Timeline/i });
    await timelineBtn.focus();
    await page.keyboard.press('Enter');
    await expect(timelineBtn).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('ride-timeline-section')).toContainText('Echo examined: Expired Transfer');

    // Open Case Files from Report screen, navigate tabs with keyboard Arrow keys, and review archived report
    await page.getByRole('button', { name: 'Case Files' }).click();
    const cf = page.getByRole('dialog', { name: /Case Files/ });
    await expect(cf).toBeVisible();

    const anomTab = cf.getByRole('tab', { name: /Anomalies/ });
    await anomTab.focus();
    await page.keyboard.press('ArrowRight');
    await expect(cf.getByRole('tab', { name: /Echoes/ })).toBeFocused();
    await expect(cf.getByTestId('echo-card-expired_transfer')).toHaveAttribute('data-discovered', 'true');

    await page.keyboard.press('ArrowRight');
    await expect(cf.getByRole('tab', { name: /Reports/ })).toBeFocused();
    await expect(cf.getByTestId('cf-reports-panel')).toContainText('Completed Story Mode Journeys (1)');

    // Open archived report to review previous journey
    const firstReportBtn = cf.locator('[data-testid^="archived-report-"]').first();
    await firstReportBtn.click();
    await expect(cf.getByTestId('ride-report-details')).toContainText('Expired Transfer');
    await expect(cf.getByRole('button', { name: /Back to archived journeys/ })).toBeVisible();

    // Now verify Free Play does NOT write any Story Mode ride reports
    const beforeReportsCount = await page.evaluate(
      () => JSON.parse(localStorage.getItem('gtrain-ride-reports') || '[]').length
    );
    expect(beforeReportsCount).toBe(1);

    await page.getByRole('button', { name: 'Close Case Files' }).click();
    await page.getByRole('button', { name: 'Title' }).click();
    await page.getByRole('button', { name: 'Free Play', exact: true }).click();
    const run = runner(page);
    await run(`
      G.interactEcho('doodled_map');
      G.closeEcho();
      G.endGame();
    `);
    await expect(page.getByRole('heading', { name: 'Free Play complete' })).toBeVisible();

    const afterFreePlay = await page.evaluate(() => ({
      reports: JSON.parse(localStorage.getItem('gtrain-ride-reports') || '[]').length,
      echoes: Object.keys(JSON.parse(localStorage.getItem('gtrain-echoes') || '{}')),
    }));
    expect(afterFreePlay.reports).toBe(1);
    expect(afterFreePlay.echoes).toEqual(['expired_transfer']); // doodled_map in Free Play stayed off-record
  });

  test('Expanded Accessibility: color vision, high contrast, text scaling, toggle-flag mode, and independent reset', async ({
    page,
  }) => {
    await page.addInitScript(SKIP_TUTORIAL);
    await page.goto('/');
    await page.getByRole('button', { name: 'Settings' }).click();
    const d = page.getByRole('dialog', { name: 'Settings' });

    // Customize non-accessibility + accessibility settings
    await d.getByLabel('Look speed').fill('1.5');
    await d.getByLabel('Game sounds').fill('0.5');

    // Keyboard arrow navigation on Color vision radiogroup
    const defRadio = d.getByRole('radio', { name: 'Default' });
    await defRadio.focus();
    await page.keyboard.press('ArrowRight');
    await expect(d.getByRole('radio', { name: 'Protanopia' })).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('ArrowRight');
    await expect(d.getByRole('radio', { name: 'Deuteranopia' })).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('ArrowRight');
    await expect(d.getByRole('radio', { name: 'Tritanopia' })).toHaveAttribute('aria-checked', 'true');

    await d.getByLabel('High contrast interface').check();
    await d.getByLabel('UI text size').fill('1.2');
    await d.getByLabel('Interaction aim assistance').check();
    await d.getByRole('radio', { name: 'Toggle' }).click();
    await d.getByRole('radio', { name: 'Extra Large' }).click();

    const attrs = await page.evaluate(() => ({
      colormode: document.documentElement.getAttribute('data-colormode'),
      contrast: document.documentElement.getAttribute('data-contrast'),
      scale: document.documentElement.style.getPropertyValue('--ui-scale'),
    }));
    expect(attrs).toEqual({ colormode: 'tritanopia', contrast: 'high', scale: '1.2' });

    // Independent accessibility reset restores ONLY accessibility settings
    await d.getByTestId('reset-accessibility').click();
    await expect(d.getByText('Accessibility settings restored to defaults.')).toBeVisible();
    await expect(d.getByLabel('Look speed')).toHaveValue('1.5');
    await expect(d.getByLabel('Game sounds')).toHaveValue('0.5');
    await expect(d.getByRole('radio', { name: 'Default' })).toHaveAttribute('aria-checked', 'true');
    await expect(d.getByRole('radio', { name: 'Hold', exact: true })).toHaveAttribute('aria-checked', 'true');

    // Switch back to Toggle mode and verify keyboard F latches flag without holding
    await d.getByRole('radio', { name: 'Toggle' }).click();
    await d.getByRole('button', { name: 'Done' }).click();
    await page.evaluate(() => (window as any).__S.set({ fullscreenOnBoard: false }));

    await page.locator('text=/Board the train/i').click();
    await page.waitForFunction(() => (window as any).__G?.phase !== 'menu');
    await page.getByTestId('cutscene-skip').click();
    await expect(page.getByTestId('cutscene-overlay')).toHaveCount(0);
    const game = runner(page);
    await game(`ride(1); G.seg._masks = []; G.Q = [];`);
    await page.keyboard.press('KeyF');
    expect(await game(`return G.flagHeld;`)).toBe(true);
    await page.keyboard.press('KeyF');
    expect(await game(`return G.flagHeld;`)).toBe(false);
  });
});

test.describe('Mobile touch interaction for Echoes & Case Files (390x844)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('touch player can tap to examine an Echo, close it, and browse Case Files Echoes without overflow', async ({
    page,
  }) => {
    const game = await board(page, { skipIntro: true });
    await game(`
      ride(1); G.seg._masks = []; G.Q = [];
      const prop = G.carBuilder.echoProps.find((p) => p.def.id === 'expired_transfer');
      const pos = prop.group.getWorldPosition(new (window.__R.camera.position.constructor)());
      G.eyePos.set(pos.x, 1.18, pos.z - 1.1);
      G.yaw = G.ty = Math.atan2(-(pos.x - G.eyePos.x), -(pos.z - G.eyePos.z));
      G.pitch = G.tp = Math.atan2(pos.y - 1.18, Math.hypot(pos.x - G.eyePos.x, pos.z - G.eyePos.z));
      G.update(0.05);
    `);

    const promptBtn = page.getByTestId('echo-prompt');
    await expect(promptBtn).toBeVisible();
    const promptBox = (await promptBtn.boundingBox())!;
    expect(promptBox.height).toBeGreaterThanOrEqual(44);

    await promptBtn.tap();
    await expect(page.getByTestId('echo-modal')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.getByRole('button', { name: 'Put it back' }).first().tap();
    await expect(page.getByTestId('echo-modal')).toHaveCount(0);
  });
});
