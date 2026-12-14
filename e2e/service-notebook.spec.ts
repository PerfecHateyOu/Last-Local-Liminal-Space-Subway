import { test, expect, board, SKIP_TUTORIAL } from './game';
import type { Page } from '@playwright/test';

const AXE_PATH = 'node_modules/axe-core/axe.min.js';

async function runAxeAudit(page: Page, selector?: string) {
  const hasAxe = await page.evaluate(() => Boolean((window as unknown as { axe?: unknown }).axe));
  if (!hasAxe) {
    await page.addScriptTag({ path: AXE_PATH });
  }
  return page.evaluate(async (sel) => {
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
          ctx: Element | Document,
          opts: object
        ) => Promise<{
          violations: Array<{ id: string; impact: string | null; help: string; nodes: Array<{ target: string[] }> }>;
        }>;
      };
    }).axe;
    const root = sel ? document.querySelector(sel) ?? document : document;
    const results = await axe.run(root, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
    return results.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => ({ id: v.id, impact: v.impact, help: v.help, targets: v.nodes.map((n) => n.target.join(' ')) }));
  }, selector);
}

test.describe('Wave 2 Milestone E — Service Notebook (Cross-Route, Ride Ownership & Historical Compatibility)', () => {
  test('preserves G-line Polaroid after mid-ride switch to L, separates 6 vs 6b, excludes prior-ride and Free Play prints, and passes keyboard & WCAG checks', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        'gtrain-polaroids',
        JSON.stringify([
          {
            id: 'prior_ride_print',
            rideId: 'ride_previous_old',
            timestamp: 15,
            dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
            carIndex: 1,
            routeId: 'L',
            segIdx: 4,
            stop: '6',
            stationName: 'Bedford Av',
            source: 'story',
            developed: true,
            framed: [],
            caught: ['Prior ride anomaly'],
            hasAnomalyInFrustum: true,
            anomalyName: 'Prior ride anomaly',
            description: 'From an older ride',
            exposureQuality: 90,
          },
          {
            id: 'freeplay_print',
            timestamp: 22,
            dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
            carIndex: 1,
            routeId: 'L',
            segIdx: 5,
            stop: '6b',
            stationName: 'Bedford Av',
            source: 'freeplay',
            developed: true,
            framed: [],
            caught: [],
            hasAnomalyInFrustum: false,
            exposureQuality: 88,
          },
        ])
      );
    });

    const game = await board(page, { skipIntro: true });
    const ids = await game<{ gPhotoId: string; lPhotoId: string; reportId: string }>(`
      const RT = window.__RT;
      const EVP = window.__EVP;
      RT.setRoute('G');
      G.Q = [];
      G.startSegment(0); // Stop 2 Fulton St on G
      G.active.forEach((a) => (a.trigger = 999));
      const gPhoto = G.takePolaroidPhoto();
      G.interactEcho('expired_transfer');
      G.closeEcho();
      G.stopLog.push({
        stop: 2,
        b: false,
        name: 'Fulton St',
        routeId: 'G',
        type: 'real',
        doors: 'stay',
        correct: true,
        anoms: [{ id: 'sticker', desc: 'A subway sticker peeled halfway off the glass.', hit: true, via: 'flag' }],
        fps: [],
      });

      // Switch mid-ride to L line and record Stop 6 (Safe Haven) + Stop 6b (False Stop)
      RT.setRoute('L');
      G.Q = [];
      G.startSegment(4); // Stop 6 on L
      G.stopLog.push({
        stop: 6,
        b: false,
        name: RT.getStopName(6),
        routeId: 'L',
        type: 'haven',
        doors: 'off',
        correct: true,
        anoms: [],
        fps: [],
      });

      G.Q = [];
      G.startSegment(5); // Stop 6b on L
      G.active.forEach((a) => (a.trigger = 999));
      G.GT += 2.0; // clear shutter cooldown
      const lPhoto = G.takePolaroidPhoto();
      EVP.tapes.push({
        signalId: 'dispatch-hold',
        title: 'Dispatch, track 2',
        stop: '6b',
        routeId: 'L',
        stationName: RT.getStopName(6),
        freq: '112.4 kHz',
        transcript: '…L four-forty, hold at Montrose Av…',
        gt: G.GT,
      });
      G.stopLog.push({
        stop: 6,
        b: true,
        name: RT.getStopName(6),
        routeId: 'L',
        type: 'false',
        doors: 'stay',
        correct: true,
        anoms: [{ id: 'mapstop', desc: 'Extra station on the map.', hit: true, via: 'both' }],
        fps: [],
      });
      G.acc.correct = 2;
      G.peak = 8;
      G.finalExitChoice = 'escalators';
      G.endGame();
      return { gPhotoId: gPhoto.id, lPhotoId: lPhoto.id, reportId: G.lastRideReport.id };
    `);

    // 1. Open Service Notebook from post-ride Travel Report
    const openBtn = page.getByRole('button', { name: /Service Notebook/i });
    await expect(openBtn).toBeVisible();
    await openBtn.click();

    const dlg = page.getByRole('dialog', { name: /Service Notebook/i });
    await expect(dlg).toBeVisible();
    await expect(dlg).toContainText('Mixed-line ride (G → L)');

    const gStop2 = dlg.getByTestId('notebook-stop-G-2');
    const lStop6 = dlg.getByTestId('notebook-stop-L-6');
    const lStop6b = dlg.getByTestId('notebook-stop-L-6b');
    await expect(gStop2).toBeVisible();
    await expect(lStop6).toBeVisible();
    await expect(lStop6b).toBeVisible();

    // Keyboard-toggle G Stop 2 (populated stops start open) and confirm G-line Polaroid + Echo + Observation are present
    const gSummary = gStop2.locator('summary');
    await expect(gStop2.getByTestId(`notebook-print-${ids.gPhotoId}`)).toBeVisible();
    await gSummary.focus();
    await page.keyboard.press('Enter');
    await expect(gStop2.getByTestId(`notebook-print-${ids.gPhotoId}`)).toBeHidden();
    await page.keyboard.press('Enter');
    await expect(gStop2.getByTestId(`notebook-print-${ids.gPhotoId}`)).toBeVisible();
    await expect(gStop2).toContainText('Fulton St');
    await expect(gStop2).toContainText('Expired Transfer');
    await expect(gStop2).toContainText('A subway sticker peeled halfway off the glass.');
    const thumbSrc = await gStop2.getByTestId(`notebook-print-${ids.gPhotoId}`).locator('img').getAttribute('src');
    expect(thumbSrc || '').toMatch(/^data:image\/jpeg;base64,/);

    // Expand L Stop 6 (empty stops start collapsed): prior-ride print must NOT leak in
    await lStop6.locator('summary').click();
    await expect(lStop6).toContainText('No evidence recorded at this stop.');
    await expect(dlg.getByTestId('notebook-print-prior_ride_print')).toHaveCount(0);

    // L Stop 6b (populated stops start open): L-line print + EVP tape present, Free Play print excluded
    await expect(lStop6b.getByTestId(`notebook-print-${ids.lPhotoId}`)).toBeVisible();
    await expect(lStop6b).toContainText('Dispatch, track 2');
    await expect(dlg.getByTestId('notebook-print-freeplay_print')).toHaveCount(0);

    // Zero serious/critical WCAG A/AA violations in Service Notebook
    expect(await runAxeAudit(page, '[data-testid="service-notebook"]')).toEqual([]);

    // Escape closes Service Notebook and returns focus to trigger button
    await page.keyboard.press('Escape');
    await expect(dlg).toHaveCount(0);
    await expect(openBtn).toBeFocused();

    // 2. Open archived ride via Case Files -> Reports -> Service Notebook
    await page.getByRole('button', { name: 'Case Files' }).click();
    const cf = page.getByRole('dialog', { name: /Case Files/ });
    await expect(cf).toBeVisible();
    await cf.getByRole('tab', { name: /Reports/ }).click();
    await cf.getByTestId(`archived-report-${ids.reportId}`).click();
    const cfNotebookBtn = cf.getByRole('button', { name: /Service Notebook/i });
    await expect(cfNotebookBtn).toBeVisible();
    await cfNotebookBtn.click();

    const cfNotebook = page.getByRole('dialog', { name: /Service Notebook/i });
    await expect(cfNotebook).toBeVisible();
    await expect(cfNotebook.getByTestId(`notebook-print-${ids.gPhotoId}`)).toBeVisible();
    await expect(cfNotebook.getByTestId('notebook-stop-L-6')).toBeVisible();
    await expect(cfNotebook.getByTestId('notebook-stop-L-6b')).toBeVisible();
    await expect(cfNotebook.getByTestId('notebook-print-prior_ride_print')).toHaveCount(0);

    // Pressing Escape closes only the top Service Notebook layer, leaving Case Files open
    await page.keyboard.press('Escape');
    await expect(cfNotebook).toHaveCount(0);
    await expect(cf).toBeVisible();
  });

  test('opens historical v1 reports without notebook metadata cleanly and shows an honest historical note without pulling unrelated prints', async ({
    page,
  }) => {
    await page.addInitScript(SKIP_TUTORIAL);
    await page.addInitScript(() => {
      const legacyReport = {
        version: 1,
        id: 'ride_legacy_v1_archive',
        completedAt: 1700000000000,
        routeId: 'G',
        routeName: 'G Brooklyn–Queens Crosstown',
        origin: 'Hoyt–Schermerhorn',
        terminus: 'Court Sq',
        durationSec: 195,
        endingId: 'civilian_extraction',
        endingBadge: '[STANDARD: EXTRACTION]',
        endingTitle: 'Civilian Extraction',
        endingSummary: 'Stepped off into the cool air at Court Sq.',
        nightmare: false,
        filed: true,
        sanity: { start: 100, final: 82, min: 76, max: 100, retainedPct: 82, band: [65, 85], progression: [] },
        suspicion: { final: 8, peak: 14, interventions: 0, events: [] },
        anomalies: {
          caught: 1,
          missed: 0,
          falseFlags: 0,
          detected: [{ id: 'sticker', title: 'Peeling Sticker', stop: '2', desc: 'Sticker moved.', via: 'flag' }],
          missedList: [],
        },
        decisions: [],
        restraint: { attempted: true, held: true, reason: 'Held (Composure Maintained)' },
        trials: [],
        evidence: {
          polaroidsTaken: 2,
          polaroidsWithAnomaly: 1,
          evpTapesRecorded: 1,
          evpTapeTitles: ['The conductor'],
        },
        echoes: [{ id: 'expired_transfer', title: 'Expired Transfer', carLabel: 'Car B', stop: '2', t: 16 }],
        stops: [
          {
            stop: 2,
            b: false,
            name: 'Fulton St',
            type: 'real',
            doors: 'stay',
            correct: true,
            anoms: [{ id: 'sticker', desc: 'Sticker moved.', hit: true, via: 'flag' }],
            fps: [],
          },
        ],
        timeline: [],
      };
      localStorage.setItem('gtrain-ride-reports', JSON.stringify([legacyReport]));
      localStorage.setItem(
        'gtrain-polaroids',
        JSON.stringify([
          {
            id: 'unrelated_legacy_photo',
            timestamp: 20,
            dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
            carIndex: 1,
            routeId: 'G',
            segIdx: 0,
            stop: '2',
            stationName: 'Fulton St',
            source: 'story',
            developed: true,
            framed: [],
            caught: [],
            hasAnomalyInFrustum: false,
            exposureQuality: 85,
          },
        ])
      );
    });

    await page.goto('/');
    await page.getByRole('button', { name: /Case Files/ }).click();
    const cf = page.getByRole('dialog', { name: /Case Files/ });
    await cf.getByRole('tab', { name: /Reports/ }).click();
    await cf.getByTestId('archived-report-ride_legacy_v1_archive').click();
    await cf.getByRole('button', { name: /Service Notebook/i }).click();

    const dlg = page.getByRole('dialog', { name: /Service Notebook/i });
    await expect(dlg).toBeVisible();
    await expect(dlg.getByTestId('notebook-historical-note')).toContainText(
      'predates per-stop notebook evidence links'
    );
    await expect(dlg.getByTestId('notebook-print-unrelated_legacy_photo')).toHaveCount(0);

    await dlg.getByTestId('notebook-stop-G-2').locator('summary').click();
    await expect(dlg.getByTestId('notebook-stop-G-2')).toContainText('Peeling Sticker');
    await expect(dlg.getByTestId('notebook-stop-G-2')).toContainText('Expired Transfer');
  });

  test('B1: preserves G -> L chronology when G-line Polaroid is captured approaching Fulton St before switching to L and completing 2 L stops', async ({
    page,
  }) => {
    const game = await board(page, { skipIntro: true });
    const ids = await game<{ gPhotoId: string; reportId: string }>(`
      const RT = window.__RT;
      RT.setRoute('G');
      G.Q = [];
      G.startSegment(0); // Approaching Stop 2 Fulton St on G
      G.active.forEach((a) => (a.trigger = 999));
      G.GT = 12.4;
      const gPhoto = G.takePolaroidPhoto();

      // Switch to L line BEFORE first G stop arrives, and complete 2 L stops
      RT.setRoute('L');
      G.Q = [];
      G.startSegment(0);
      G.GT = 45.2;
      G.stopLog.push({
        stop: 2,
        b: false,
        name: RT.getStopName(2),
        routeId: 'L',
        t: 45.2,
        type: 'real',
        doors: 'stay',
        correct: true,
        anoms: [],
        fps: [],
      });
      G.GT = 91.8;
      G.stopLog.push({
        stop: 3,
        b: false,
        name: RT.getStopName(3),
        routeId: 'L',
        t: 91.8,
        type: 'real',
        doors: 'stay',
        correct: true,
        anoms: [],
        fps: [],
      });
      G.finalExitChoice = 'escalators';
      G.endGame();
      return { gPhotoId: gPhoto.id, reportId: G.lastRideReport.id };
    `);

    // 1. Live Travel Report -> Service Notebook must render G -> L with G::2 BEFORE L::2 and L::3
    await page.getByRole('button', { name: /Service Notebook/i }).click();
    const liveDlg = page.getByRole('dialog', { name: /Service Notebook/i });
    await expect(liveDlg).toBeVisible();
    await expect(liveDlg.getByTestId('notebook-route-summary')).toContainText('G → L');
    const liveKeys = await liveDlg
      .locator('[data-testid="notebook-stop-list"] > li')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-stop-key')));
    expect(liveKeys).toEqual(['G::2', 'L::2', 'L::3']);
    await expect(liveDlg.getByTestId('notebook-stop-G-2')).toContainText('Fulton St');
    await expect(liveDlg.getByTestId('notebook-stop-G-2')).toContainText('Approach');
    await expect(liveDlg.getByTestId(`notebook-print-${ids.gPhotoId}`)).toBeVisible();
    await liveDlg.getByRole('button', { name: /Close Notebook/i }).click();

    // 2. Archived Case Files -> Reports -> Service Notebook must match live chronology identically
    await page.getByRole('button', { name: /Case Files/ }).click();
    const cf = page.getByRole('dialog', { name: /Case Files/ });
    await cf.getByRole('tab', { name: /Reports/ }).click();
    await cf.getByTestId(`archived-report-${ids.reportId}`).click();
    await cf.getByRole('button', { name: /Service Notebook/i }).click();
    const archDlg = page.getByRole('dialog', { name: /Service Notebook/i });
    await expect(archDlg).toBeVisible();
    await expect(archDlg.getByTestId('notebook-route-summary')).toContainText('G → L');
    const archKeys = await archDlg
      .locator('[data-testid="notebook-stop-list"] > li')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-stop-key')));
    expect(archKeys).toEqual(['G::2', 'L::2', 'L::3']);
  });
});

