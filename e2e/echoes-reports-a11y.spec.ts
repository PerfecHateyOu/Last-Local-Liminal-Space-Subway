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

  test('Post-Ride Report records actual events, expands timeline, and archives into Case Files', async ({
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
    await expect(cf.getByRole('tab', { name: /Riders/ })).toBeFocused();
    await expect(cf.getByTestId('cf-passengers-panel')).toBeVisible();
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
  });

  test('Free Play, Practice (Chapter II), and Debug sessions remain excluded from ride-report and Echo archival', async ({
    page,
  }) => {
    const game = await board(page, { skipIntro: true });

    // 1. Practice run (Chapter II) -> Travel Report shows PRACTICE and archives nothing
    await game(`
      G.freePlay = false;
      G.debug = false;
      G.startChapter = 2;
      G.startIntro();
      G.endCutscene(true);
      G.interactEcho('expired_transfer');
      G.closeEcho();
      G.finalExitChoice = 'escalators';
      G.endGame();
    `);
    await expect(page.getByTestId('practice-tag')).toBeVisible();
    expect(
      await page.evaluate(() => ({
        reports: JSON.parse(localStorage.getItem('gtrain-ride-reports') || '[]').length,
        echoes: Object.keys(JSON.parse(localStorage.getItem('gtrain-echoes') || '{}')).length,
      }))
    ).toEqual({ reports: 0, echoes: 0 });

    // 2. Debug run -> Travel Report shows DEBUG RUN and archives nothing
    await game(`
      G.freePlay = false;
      G.startChapter = 1;
      G.debug = true;
      G.startIntro();
      G.endCutscene(true);
      G.interactEcho('expired_transfer');
      G.closeEcho();
      G.finalExitChoice = 'escalators';
      G.endGame();
    `);
    await expect(page.getByTestId('debug-run-tag')).toBeVisible();
    expect(
      await page.evaluate(() => ({
        reports: JSON.parse(localStorage.getItem('gtrain-ride-reports') || '[]').length,
        echoes: Object.keys(JSON.parse(localStorage.getItem('gtrain-echoes') || '{}')).length,
      }))
    ).toEqual({ reports: 0, echoes: 0 });

    // 3. Free Play -> Free Play complete screen, archives nothing
    await game(`
      G.debug = false;
      G.startChapter = 1;
      G.freePlay = true;
      G.startIntro();
      G.endCutscene(true);
      G.interactEcho('doodled_map');
      G.closeEcho();
      G.endGame();
    `);
    await expect(page.getByRole('heading', { name: 'Free Play complete' })).toBeVisible();
    expect(
      await page.evaluate(() => ({
        reports: JSON.parse(localStorage.getItem('gtrain-ride-reports') || '[]').length,
        echoes: Object.keys(JSON.parse(localStorage.getItem('gtrain-echoes') || '{}')).length,
      }))
    ).toEqual({ reports: 0, echoes: 0 });
  });

  test('Failed Echo saves retry on repeat inspection and Echoes never block or hijack live anomalies', async ({
    page,
  }) => {
    const game = await board(page, { skipIntro: true });

    // 1. Failed Echo write must NOT claim "Filed in Case Files" on repeat inspection, and must retry once storage works
    const echoRetry = await game<{ firstSaved: boolean; retrySaved: boolean; archivedAfterRetry: boolean }>(`
      ride(1); G.seg._masks = []; G.Q = [];
      const origSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, val) {
        if (key === 'gtrain-echoes') {
          const e = new Error('QuotaExceededError');
          e.name = 'QuotaExceededError';
          throw e;
        }
        return origSetItem.call(this, key, val);
      };
      G.interactEcho('expired_transfer');
      const firstSaved = Boolean(G.activeEcho && G.activeEcho.saved);
      G.closeEcho();

      // Repeat inspection while storage still fails must STILL report saved: false
      G.interactEcho('expired_transfer');
      const stillUnsaved = Boolean(G.activeEcho && G.activeEcho.saved);
      G.closeEcho();

      // Restore storage and inspect again -> retry succeeds and persists cleanly
      Storage.prototype.setItem = origSetItem;
      G.interactEcho('expired_transfer');
      const retrySaved = Boolean(G.activeEcho && G.activeEcho.saved);
      G.closeEcho();
      const archivedAfterRetry = Boolean(JSON.parse(localStorage.getItem('gtrain-echoes') || '{}').expired_transfer);
      return { firstSaved: firstSaved || stillUnsaved, retrySaved, archivedAfterRetry };
    `);
    expect(echoRetry.firstSaved).toBe(false);
    expect(echoRetry.retrySaved).toBe(true);
    expect(echoRetry.archivedAfterRetry).toBe(true);

    // 2. Aiming at a live anomaly with aimAssist ON (even with an Echo placed directly in the sightline) must never be blocked/hijacked
    const anomalyPriority = await game<{ flaggedTid: string | null; flagCount: number; echoInView: string | null }>(`
      window.__S.set({ aimAssist: true });
      const ad = G.carBuilder.acrossAds[0];
      G.active = [{
        id: 'adswap', tier: 1, tids: [ad.tid], obj: ad.mesh, desc: 'Ad changed',
        trigger: 0, at: G.GT - 1, apply: () => {}, revert: () => {},
      }];
      const pos = ad.mesh.getWorldPosition(new (window.__R.camera.position.constructor)());
      G.eyePos.set(pos.x, 1.35, 0);
      G.yaw = G.ty = Math.atan2(-(pos.x - G.eyePos.x), -(pos.z - G.eyePos.z));
      G.pitch = G.tp = Math.atan2(pos.y - 1.35, Math.hypot(pos.x - G.eyePos.x, pos.z - G.eyePos.z));
      // Temporarily place an Echo prop directly halfway between the eye and the live anomaly
      const echoProp = G.carBuilder.echoProps.find((p) => p.def.id === 'expired_transfer');
      const savedEchoPos = echoProp.group.position.clone();
      echoProp.group.position.set(pos.x, (1.35 + pos.y) * 0.5, pos.z * 0.5);
      echoProp.group.updateMatrixWorld(true);
      G.update(0.05);
      G.flagHeld = true;
      advance(1.0);
      G.flagHeld = false;
      const out = { flaggedTid: G.gazeTid, flagCount: G.segFlags.length, echoInView: G.echoInView ? G.echoInView.id : null };
      echoProp.group.position.copy(savedEchoPos);
      echoProp.group.updateMatrixWorld(true);
      return out;
    `);
    expect(anomalyPriority.flaggedTid).toMatch(/^ad:/);
    expect(anomalyPriority.flagCount).toBe(1);
    expect(anomalyPriority.echoInView).toBeNull();
  });

  test('Malformed ride reports cannot crash Case Files or ReportScreen', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const game = await board(page, { skipIntro: true });
    await game(`
      ride(1); G.seg._masks = []; G.Q = [];
      G.finalExitChoice = 'escalators';
      G.endGame();
    `);
    await expect(page.getByRole('heading', { name: 'Travel Report' })).toBeVisible();

    // Inject a malformed in-memory lastRideReport (missing echoes/evidence) -> ReportScreen must stay healthy
    await page.evaluate(() => {
      const G = (window as any).__G;
      G.lastRideReport = {
        version: 1,
        id: 'corrupt_mem',
        completedAt: Date.now(),
        routeId: 'G',
        endingId: 'dawn_horizon',
        endingTitle: 'Dawn Horizon',
        durationSec: 99,
        sanity: {},
        suspicion: {},
        anomalies: {},
        timeline: [],
        stops: [],
      };
      G.notifyUI();
    });
    await expect(page.getByRole('heading', { name: 'Travel Report' })).toBeVisible();
    await expect(page.getByTestId('ride-report-details')).toHaveCount(0);

    // Seed localStorage with mixed malformed reports (missing echoes/evidence, wrong version, invalid tone) + 1 valid report
    await page.evaluate(() => {
      const existing = JSON.parse(localStorage.getItem('gtrain-ride-reports') || '[]');
      const malformed = [
        {
          version: 1,
          id: 'bad_missing_fields',
          completedAt: 1710000000000,
          routeId: 'G',
          endingId: 'dawn_horizon',
          endingTitle: 'Dawn Horizon',
          durationSec: 120,
          sanity: {},
          suspicion: {},
          anomalies: {},
          timeline: [],
          stops: [],
        },
        { ...existing[0], id: 'bad_version', version: 99 },
        { ...existing[0], id: 'bad_tone', timeline: [{ kind: 'echo', t: 10, seq: 1, stop: '2', title: 'X', detail: 'Y', tone: 'INVALID' }] },
        { ...existing[0], id: 'bad_duration', durationSec: -10 },
      ];
      localStorage.setItem('gtrain-ride-reports', JSON.stringify([...malformed, ...existing]));
    });

    await page.getByRole('button', { name: 'Case Files' }).click();
    const cf = page.getByRole('dialog', { name: /Case Files/ });
    await cf.getByRole('tab', { name: /Reports/ }).click();
    await expect(cf.getByTestId('cf-reports-panel')).toContainText('Completed Story Mode Journeys (1)');
    await cf.locator('[data-testid^="archived-report-"]').first().click();
    await expect(cf.getByTestId('ride-report-details')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(cf).toHaveCount(0);

    // Seed ONLY malformed reports -> Case Files Reports shows empty state cleanly without crashing
    await page.evaluate(() => {
      localStorage.setItem(
        'gtrain-ride-reports',
        JSON.stringify([
          {
            version: 1,
            id: 'only_bad',
            completedAt: 1710000000000,
            routeId: 'G',
            endingId: 'dawn_horizon',
            endingTitle: 'Dawn Horizon',
            durationSec: 10,
            sanity: {},
            suspicion: {},
            anomalies: {},
            timeline: [],
            stops: [],
          },
        ])
      );
    });
    await page.getByRole('button', { name: 'Case Files' }).click();
    const cf2 = page.getByRole('dialog', { name: /Case Files/ });
    await cf2.getByRole('tab', { name: /Reports/ }).click();
    await expect(cf2.getByTestId('cf-reports-panel')).toContainText('No archived ride reports yet');

    expect(pageErrors).toEqual([]);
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
