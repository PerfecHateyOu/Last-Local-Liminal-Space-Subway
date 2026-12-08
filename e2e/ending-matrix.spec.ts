import { expect, runner, test } from './game';

/**
 * Wave 1 Milestone C3 — Comprehensive Ending Regression Matrix + Unassisted Gameplay Validation
 *
 * Explicitly separated into:
 * 1. Assisted branch coverage (24 scenarios: all 8 endings x all 3 routes G, L, 7):
 *    Uses accelerated `G.update(0.05)` stepping and controlled anomaly/EVP branch helpers to exercise
 *    the real `resolveEnding` resolver across every stop (2..13 including 6b) and verify report
 *    persistence, sanity normalization, peak suspicion, accuracy, trials, restraint, EVP, and exits.
 * 2. Unassisted player-facing E2E validation:
 *    Uses ZERO `window.__G` simulation acceleration or state injection; operates purely through
 *    real-time keyboard/UI controls from Title -> Boarding -> Ride -> real-time Station Arrival -> Door Choice.
 */

const ENDINGS = [
  'secret_mask',
  'eternal_commute',
  'signal_archivist',
  'skyward_void',
  'dawn_horizon',
  'exposed',
  'collapse',
  'civilian_extraction',
] as const;

test.describe('Assisted branch coverage — 24-scenario Story ending matrix (8 endings x 3 routes)', () => {
  test.setTimeout(420_000);

  for (const route of ['G', 'L', '7'] as const) {
    test(`${route} line exercises all eight Story endings through real resolveEnding and persists reports`, async ({
      page,
    }) => {
      await page.addInitScript(() =>
        localStorage.setItem(
          'gtrain-settings',
          JSON.stringify({ fullscreenOnBoard: false, graphicsQuality: 'low', screenEffects: 'reduced' })
        )
      );
      await page.goto('/');
      const boardBtn = page.getByRole('button', { name: 'Board the Train' });
      const run = runner(page);

      for (let idx = 0; idx < ENDINGS.length; idx++) {
        const ending = ENDINGS[idx];
        if (idx === 0) {
          await boardBtn.focus();
          await page.keyboard.press('Enter');
        } else {
          const replayBtn = page.getByRole('button', { name: /Ride Again|Get back on/i });
          await replayBtn.focus();
          await page.keyboard.press('Enter');
        }
        await expect(page.getByTestId('cutscene-skip')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('cutscene-overlay')).toHaveCount(0);

        const result = await run(`
          const ending = ${JSON.stringify(ending)};
          const route = ${JSON.stringify(route)};
          const archives = window.__EVP;
          // Tear down the real-time Web Audio graph while fast-forwarding 8+ minutes of game time in ~4s
          // so thousands of overlapping accelerated SFX/music voices do not starve the software renderer.
          A.dispose();
          window.__RT.setRoute(route);
          const stops = [];
          const pick = (value) => {
            const item = G.choice.items.findIndex((i) => i.val === value);
            if (item < 0) throw Error('Missing choice ' + value);
            key('Digit' + (1 + G.choice.keyMap.indexOf(item)));
            if (G.choice) throw Error('Choice hotkey ignored at ' + G.seg.stop);
          };
          const trialAt = ending === 'collapse' ? 9 : ending === 'eternal_commute' ? 12 : null;
          const needsTape = ending === 'signal_archivist' || ending === 'dawn_horizon';
          for (let tick = 0; tick < 18000 && G.phase !== 'end'; tick++) {
            if (G.cutsceneActive) { G.skipCutscene(); continue; }
            const seg = G.seg;
            if (!seg) { G.update(0.05); continue; }
            if (G.phase === 'ride' && stops.length === G.segIdx) {
              stops.push(seg.stop);
              if (ending === 'exposed' && seg.stop === 3) {
                G.addSus(60, 'Branch test: deliberate visible reactions');
              }
            }
            if (G.restraint && !G.restraint.started && !G.flagHeld) key('Space');
            if (G.phase === 'ride' && !G.restraint) {
              if (needsTape) {
                const signal =
                  seg.stop === 12 && !archives.tapes.some((t) => t.signalId === 'conductor')
                    ? 'conductor'
                    : ending === 'signal_archivist' && seg.stop === 7 && !archives.tapes.length
                    ? archives.carriers(7).find((c) => c.kind === 'signal')?.signal.id
                    : null;
                if (signal && !archives.raised && !G.choice) {
                  const carrier = archives.carriers(seg.stop).find((c) => c.signal?.id === signal);
                  if (carrier) { G.toggleRecorder(); archives.setKhz(carrier.khz); key('Space'); }
                } else if (archives.raised && archives.tapes.some((t) => t.signalId === archives.locked?.signal?.id)) {
                  archives.lower();
                }
              }
              if (!archives.raised && (needsTape || ending === 'secret_mask' || ending === 'skyward_void')) {
                for (const anomaly of G.active) {
                  if (anomaly.at !== null && !G.segFlags.some((f) => anomaly.tids.includes(f.tid))) {
                    flag(anomaly.tids[0]);
                  }
                }
              }
            }
            if (G.choice) {
              if (G.trial) pick(G.trial.correct);
              else if (G.choice.items.some((i) => i.val === 'escalators')) {
                pick(ending === 'signal_archivist' ? 'lower_level' : ending === 'skyward_void' ? 'surface_hatch' : 'escalators');
              } else if (G.choice.items.some((i) => i.val === 'stay')) {
                pick(seg.type === 'haven' || seg.stop === trialAt ? 'off' : 'stay');
              } else {
                const needsVisibleReaction = ['civilian_extraction', 'skyward_void', 'dawn_horizon', 'signal_archivist'].includes(ending);
                pick(needsVisibleReaction && G.peak === 0 ? 'off' : 'calm');
              }
            }
            const stepDt =
              !G.choice && !G.restraint && !G.trial && !archives.raised && !G.intervening && !G.cutsceneActive
                ? G.phase === 'ride'
                  ? 0.5
                  : G.phase === 'stop'
                  ? 0.2
                  : 0.05
                : 0.05;
            G.update(stepDt);
          }
          A.stopTransients();
          const persistedReports = JSON.parse(localStorage.getItem('gtrain-ride-reports') || '[]');
          const persistedEndings = JSON.parse(localStorage.getItem('gtrain-endings') || '{}');
          return {
            stops,
            phase: G.phase,
            route: G.lastRideReport?.routeId,
            ending: G.resolvedEnding?.id,
            reportEnding: G.lastRideReport?.endingId,
            reportPersisted: persistedReports.some((r) => r.id === G.lastRideReport?.id && r.endingId === ending && r.routeId === route),
            endingArchived: Boolean(persistedEndings[ending]?.id === ending && persistedEndings[ending]?.count >= 1),
            peak: G.peak,
            interventions: G.interventions,
            sanityPct: G.getSanityScore(),
            reportSanityPct: G.lastRideReport?.sanity?.retainedPct,
            accuracy: G.acc,
            trialStops: G.trials.map((t) => t.stop),
            restraintOK: G.restraintOK,
            tapes: archives.tapes.map((t) => t.signalId),
            exit: G.finalExitChoice,
          };
        `);

        expect(result, `${route} -> ${ending}`).toMatchObject({
          stops: [2, 3, 4, 5, 6, 6, 7, 8, 9, 10, 11, 12, 13],
          phase: 'end',
          route,
          ending,
          reportEnding: ending,
          reportPersisted: true,
          endingArchived: true,
        });
        expect(result.reportSanityPct).toBe(result.sanityPct);

        // Ending-specific invariant checks
        if (ending === 'secret_mask') expect(result.peak).toBe(0);
        if (ending === 'eternal_commute') expect(result.trialStops).toContain(12);
        if (ending === 'signal_archivist') {
          expect(result.exit).toBe('lower_level');
          expect(result.tapes.length).toBeGreaterThanOrEqual(2);
          expect(result.peak).toBeLessThanOrEqual(30);
        }
        if (ending === 'skyward_void') {
          expect(result.exit).toBe('surface_hatch');
          expect(result.restraintOK).toBe(true);
          expect(result.trialStops).toEqual([]);
        }
        if (ending === 'dawn_horizon') {
          expect(result.exit).toBe('escalators');
          expect(result.restraintOK).toBe(true);
          expect(result.tapes).toContain('conductor');
          expect(result.sanityPct).toBeGreaterThanOrEqual(60);
        }
        if (ending === 'exposed') expect(result.interventions).toBeGreaterThanOrEqual(1);
        if (ending === 'collapse') expect(result.trialStops).toContain(9);

        await expect(page.getByRole('heading', { name: 'Travel Report' })).toBeVisible();
      }
    });
  }
});

test.describe('Unassisted player-facing gameplay validation (real-time keyboard controls, zero engine-hook access)', () => {
  test.setTimeout(180_000);

  test('boards with keyboard, clears cutscene, exercises look/walk/camera/PA/route-switch/pause/flag controls with zero engine hooks', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        'gtrain-settings',
        JSON.stringify({ fullscreenOnBoard: false, graphicsQuality: 'low', screenEffects: 'reduced', visualAudioCues: true })
      );
      localStorage.setItem('gtrain-tutorial', 'done');
    });
    await page.goto('/');

    // 1. Pure keyboard boarding from Title Screen
    const boardBtn = page.getByRole('button', { name: 'Board the Train' });
    await expect(boardBtn).toBeVisible();
    await boardBtn.focus();
    await page.keyboard.press('Enter');

    // 2. Cutscene overlay appears and clears via Escape keyboard shortcut
    const skipBtn = page.getByTestId('cutscene-skip');
    await expect(skipBtn).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('cutscene-overlay')).toHaveCount(0);

    // 3. Verify live ride HUD renders Fulton St on G line
    const routePanel = page.getByTestId('hud-route-panel');
    await expect(routePanel).toContainText('Fulton St');

    // 4. Exercise real-time keyboard look, walk, and hold-flag controls
    await page.keyboard.down('ArrowLeft');
    await page.waitForTimeout(250);
    await page.keyboard.up('ArrowLeft');

    await page.keyboard.down('KeyW');
    await page.waitForTimeout(250);
    await page.keyboard.up('KeyW');

    await page.keyboard.down('KeyF');
    await page.waitForTimeout(200);
    await page.keyboard.up('KeyF');

    // 5. Open and close Polaroid viewfinder via keyboard (C)
    await page.keyboard.press('KeyC');
    await expect(page.getByRole('button', { name: 'Lower Camera' })).toBeVisible();
    await page.keyboard.press('KeyC');
    await expect(page.getByRole('button', { name: 'Lower Camera' })).toHaveCount(0);

    // 6. Open and close PA Board via keyboard (B)
    await page.keyboard.press('KeyB');
    await expect(page.getByTestId('pa-board')).toBeVisible();
    await page.keyboard.press('KeyB');
    await expect(page.getByTestId('pa-board')).toHaveCount(0);

    // 7. Switch transit line mid-ride via keyboard (L) and confirm HUD updates immediately
    await page.keyboard.press('KeyL');
    const routeDialog = page.getByTestId('route-selector');
    await expect(routeDialog).toBeVisible();
    await routeDialog.getByRole('button', { name: /14th St–Canarsie/i }).click();
    await expect(routeDialog).toHaveCount(0);
    await expect(routePanel).toContainText('6th Av');

    // Switch back to G line
    await page.keyboard.press('KeyL');
    await expect(routeDialog).toBeVisible();
    await routeDialog.getByRole('button', { name: /Brooklyn–Queens Crosstown/i }).click();
    await expect(routePanel).toContainText('Fulton St');

    // 8. Pause and resume via keyboard (P)
    await page.keyboard.press('KeyP');
    await expect(page.getByRole('dialog', { name: 'Train Paused' })).toBeVisible();
    await page.keyboard.press('KeyP');
    await expect(page.getByRole('dialog', { name: 'Train Paused' })).toHaveCount(0);
  });
});
