import { test, expect, runner, SKIP_TUTORIAL } from './game';
import type { Page } from '@playwright/test';

const AXE_PATH = 'node_modules/axe-core/axe.min.js';

interface AxeViolationSummary {
  id: string;
  impact: string | null;
  help: string;
  targets: string[];
}

async function runAxeAudit(page: Page): Promise<AxeViolationSummary[]> {
  const hasAxe = await page.evaluate(() => Boolean((window as unknown as { axe?: unknown }).axe));
  if (!hasAxe) {
    await page.addScriptTag({ path: AXE_PATH });
  }
  return page.evaluate(async () => {
    // Wait for Overlay opening fade-in animations (src/ui/Overlay.tsx) to settle at full opacity
    // so axe-core contrast checks always measure resting colors rather than mid-fade frames.
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => /^overlay-/.test((a as CSSAnimation).animationName))
        .map((a) => a.finished.catch(() => undefined))
    );
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const axe = (window as unknown as {
      axe: {
        run: (
          ctx: Document,
          opts: object
        ) => Promise<{
          violations: Array<{
            id: string;
            impact: string | null;
            help: string;
            nodes: Array<{ target: string[] }>;
          }>;
        }>;
      };
    }).axe;
    const results = await axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
    });
    return results.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      targets: v.nodes.map((n) => n.target.join(' ')),
    }));
  });
}

function blockingViolations(violations: AxeViolationSummary[]) {
  return violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
}

async function quickBoard(page: Page) {
  await page.addInitScript(SKIP_TUTORIAL);
  await page.addInitScript(() => {
    localStorage.setItem('gtrain-settings', JSON.stringify({ fullscreenOnBoard: false }));
  });
  await page.goto('/');
  await page.locator('text=/Board the train/i').click();
  await page.waitForFunction(() => (window as any).__G?.phase !== 'menu');
  await page.getByTestId('cutscene-skip').click();
  await expect(page.getByTestId('cutscene-overlay')).toHaveCount(0);
  return runner(page);
}

test.describe('automated axe-core accessibility audits (desktop)', () => {
  test('start screen and Settings (Default, Deuteranopia, High Contrast, UI Text Scale) have zero serious/critical WCAG A/AA violations', async ({
    page,
  }) => {
    await page.addInitScript(SKIP_TUTORIAL);
    await page.goto('/');

    const menuViolations = await runAxeAudit(page);
    expect(blockingViolations(menuViolations), JSON.stringify(menuViolations, null, 2)).toEqual([]);

    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
    const settingsViolations = await runAxeAudit(page);
    expect(blockingViolations(settingsViolations), JSON.stringify(settingsViolations, null, 2)).toEqual([]);

    await page.getByRole('radio', { name: 'Deuteranopia' }).click();
    await page.getByLabel('High contrast interface').check();
    await page.getByLabel('UI text size').fill('1.15');
    const hcViolations = await runAxeAudit(page);
    expect(blockingViolations(hcViolations), JSON.stringify(hcViolations, null, 2)).toEqual([]);
    await page.getByTestId('reset-accessibility').click();
  });

  test('Case Files (Anomalies, Echoes, Reports tabs) have zero serious/critical WCAG A/AA violations', async ({
    page,
  }) => {
    await page.addInitScript(SKIP_TUTORIAL);
    await page.goto('/');

    await page.getByRole('button', { name: /Case Files/ }).click();
    await expect(page.getByRole('dialog', { name: /Case Files/ })).toBeVisible();
    const anomV = await runAxeAudit(page);
    expect(blockingViolations(anomV), JSON.stringify(anomV, null, 2)).toEqual([]);

    await page.getByRole('tab', { name: /Echoes/ }).click();
    await expect(page.getByTestId('cf-echoes-panel')).toBeVisible();
    const echoV = await runAxeAudit(page);
    expect(blockingViolations(echoV), JSON.stringify(echoV, null, 2)).toEqual([]);

    await page.getByRole('tab', { name: /Reports/ }).click();
    await expect(page.getByTestId('cf-reports-panel')).toBeVisible();
    const repV = await runAxeAudit(page);
    expect(blockingViolations(repV), JSON.stringify(repV, null, 2)).toEqual([]);
  });

  test('ride HUD, Echo modal, and Pause screen have zero serious/critical WCAG A/AA violations', async ({
    page,
  }) => {
    const game = await quickBoard(page);
    await game(`ride(1); G.seg._masks = [];`);
    await page.waitForTimeout(300);

    const hudV = await runAxeAudit(page);
    expect(blockingViolations(hudV), JSON.stringify(hudV, null, 2)).toEqual([]);

    await game(`G.interactEcho('expired_transfer');`);
    await expect(page.getByTestId('echo-modal')).toBeVisible();
    const echoModalV = await runAxeAudit(page);
    expect(blockingViolations(echoModalV), JSON.stringify(echoModalV, null, 2)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('echo-modal')).toHaveCount(0);

    await page.keyboard.press('KeyP');
    await expect(page.getByRole('dialog', { name: 'Train Paused' })).toBeVisible();
    const pauseV = await runAxeAudit(page);
    expect(blockingViolations(pauseV), JSON.stringify(pauseV, null, 2)).toEqual([]);
  });

  test('Post-Ride Report with expanded timeline has zero serious/critical WCAG A/AA violations', async ({
    page,
  }) => {
    const game = await quickBoard(page);
    await game(`
      ride(1); G.seg._masks = [];
      G.interactEcho('expired_transfer');
      G.closeEcho();
      G.stopLog.push({
        stop: 2, b: false, name: 'Fulton St', type: 'real', doors: 'stay', correct: true,
        anoms: [{ id: 'sticker', desc: 'A sticker on the window', hit: true, via: 'flag' }],
        fps: [], san: 94, lo: 88, hi: 100,
      });
      G.acc.correct = 1;
      G.peak = 0;
      G.finalExitChoice = 'escalators';
      G.endGame();
    `);
    await expect(page.getByRole('heading', { name: 'Travel Report' })).toBeVisible();
    await page.getByRole('button', { name: /Chronological Journey Timeline/i }).click();
    const reportV = await runAxeAudit(page);
    expect(blockingViolations(reportV), JSON.stringify(reportV, null, 2)).toEqual([]);
  });
});

test.describe('automated axe-core accessibility audits (mobile 390x844)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('mobile start screen, Settings, Case Files Echoes, and Ride HUD have zero serious/critical WCAG A/AA violations', async ({
    page,
  }) => {
    await page.addInitScript(SKIP_TUTORIAL);
    await page.goto('/');
    const mStart = await runAxeAudit(page);
    expect(blockingViolations(mStart), JSON.stringify(mStart, null, 2)).toEqual([]);

    await page.getByRole('button', { name: 'Settings' }).click();
    const mSet = await runAxeAudit(page);
    expect(blockingViolations(mSet), JSON.stringify(mSet, null, 2)).toEqual([]);
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: /Case Files/ }).click();
    await page.getByRole('tab', { name: /Echoes/ }).click();
    const mCf = await runAxeAudit(page);
    expect(blockingViolations(mCf), JSON.stringify(mCf, null, 2)).toEqual([]);
    await page.keyboard.press('Escape');

    await page.evaluate(() => (window as any).__S.set({ fullscreenOnBoard: false }));
    await page.locator('text=/Board the train/i').tap();
    await page.waitForFunction(() => (window as any).__G?.phase !== 'menu');
    await page.getByTestId('cutscene-skip').tap();
    await expect(page.getByTestId('cutscene-overlay')).toHaveCount(0);
    const game = runner(page);
    await game(`ride(1); G.seg._masks = [];`);
    await page.waitForTimeout(300);
    const mHud = await runAxeAudit(page);
    expect(blockingViolations(mHud), JSON.stringify(mHud, null, 2)).toEqual([]);
  });
});
