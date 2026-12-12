import { test, expect, SKIP_TUTORIAL } from './game';
import type { Page } from '@playwright/test';

const AXE_PATH = 'node_modules/axe-core/axe.min.js';

async function runAxeAudit(page: Page, selector?: string) {
  const hasAxe = await page.evaluate(() => Boolean((window as unknown as { axe?: unknown }).axe));
  if (!hasAxe) {
    await page.addScriptTag({ path: AXE_PATH });
  }
  return page.evaluate(async (sel) => {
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

async function enterFreePlay(page: Page) {
  await page.addInitScript(SKIP_TUTORIAL);
  await page.addInitScript(() => {
    localStorage.setItem(
      'gtrain-settings',
      JSON.stringify({ fullscreenOnBoard: false, graphicsQuality: 'low', screenEffects: 'reduced' })
    );
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Free Play', exact: true }).click();
  await page.waitForFunction(() => Boolean((window as any).__G?.freePlay && (window as any).__G.phase !== 'menu'));
  await page.getByRole('button', { name: 'Sandbox' }).click();
  await page.getByText('Observation Deck', { exact: true }).click();
}

test.describe('Wave 2 Milestone F — Observation Deck Presets, Complete Viewpoint Recall & Isolation', () => {
  test('maps presets onto Free Play controls, preserves manual overrides, and recalls complete cross-route viewpoint including validated position and gangway door', async ({
    page,
  }) => {
    await enterFreePlay(page);
    const deck = page.getByTestId('observation-deck');

    // Default state matches Last Service (midnight / clear / normal)
    await expect(deck.getByRole('button', { name: 'Last Service' })).toHaveAttribute('aria-pressed', 'true');
    await expect(deck.getByRole('button', { name: 'Recall Scene' })).toBeDisabled();

    // Apply Rain on Steel -> maps onto Free Play controls
    await deck.getByRole('button', { name: 'Rain on Steel' }).click();
    await expect(deck.getByRole('button', { name: 'Rain on Steel' })).toHaveAttribute('aria-pressed', 'true');
    expect(
      await page.evaluate(() => {
        const c = (window as any).__G.freePlayCtrl;
        return { lighting: c.lighting, weather: c.weather, crowd: c.crowd };
      })
    ).toEqual({ lighting: 'dusk', weather: 'rain', crowd: 'empty' });

    // Manual override preserves customization and clears preset active state
    await page.getByTestId('free-play-sandbox').getByRole('button', { name: 'Fog', exact: true }).click();
    await expect(deck.getByRole('button', { name: 'Rain on Steel' })).toHaveAttribute('aria-pressed', 'false');

    // Apply First Light (dawn / fog / busy)
    await deck.getByRole('button', { name: 'First Light' }).click();
    await expect(deck.getByRole('button', { name: 'First Light' })).toHaveAttribute('aria-pressed', 'true');

    // Move player into Car A, adjust camera yaw/pitch, jump to stop 3, enable trestle, and pin scene
    await page.evaluate(() => {
      const G = (window as any).__G;
      G.freePlayJumpToStop(3);
      G.setFreePlayLighting('dawn');
      G.setFreePlayWeather('fog');
      G.setFreePlayCrowd('empty'); // empty Car A so exact position is unobstructed
      G.toggleFreePlayTrestle();
      G.carBuilder.gangwayDoors.frontTarget = 1.35;
      G.carBuilder.gangwayDoors.frontAngle = 1.35;
      G.carBuilder.updateDoors(0);
      G.carBuilder.updateCarCulling(-20.4);
      G.eyePos.set(-20.4, 1.18, -0.2);
      G.currentCarIndex = 0;
      G.yaw = G.ty = 1.15;
      G.pitch = G.tp = 0.08;
      G.update(0.016);
    });
    await deck.getByRole('button', { name: 'Pin Scene' }).click();
    await expect(deck.getByTestId('observation-deck-status')).toContainText('G Line');
    await expect(deck.getByTestId('observation-deck-status')).toContainText('Car A (standing)');
    await expect(deck.getByRole('button', { name: 'Recall Scene' })).toBeEnabled();

    // Move back to Car B, close front gangway door, jump to Stop 8, switch route to L, change sandbox controls
    await page.evaluate(() => {
      const G = (window as any).__G;
      const RT = (window as any).__RT;
      RT.setRoute('L');
      G.freePlayJumpToStop(8);
      G.setFreePlayLighting('midnight');
      G.setFreePlayWeather('clear');
      G.setFreePlayCrowd('normal');
      if (G.freePlayTrestleOverride) G.toggleFreePlayTrestle();
      G.carBuilder.gangwayDoors.frontTarget = 0;
      G.carBuilder.gangwayDoors.frontAngle = 0;
      G.carBuilder.updateDoors(0);
      G.carBuilder.updateCarCulling(0.4);
      G.eyePos.set(0.4, 1.18, 0.1);
      G.currentCarIndex = 1;
      G.yaw = G.ty = 0;
      G.pitch = G.tp = 0;
      G.update(0.016);
    });

    // Recall Scene must switch back to G, Stop 3, Car A, open front gangway door, restore exact position & angles
    await deck.getByRole('button', { name: 'Recall Scene' }).click();
    const recalled = await page.evaluate(() => {
      const G = (window as any).__G;
      const RT = (window as any).__RT;
      const c = G.freePlayCtrl;
      return {
        route: RT.routeId,
        stop: G.seg?.stop,
        x: Number(G.eyePos.x.toFixed(2)),
        y: Number(G.eyePos.y.toFixed(2)),
        z: Number(G.eyePos.z.toFixed(2)),
        carIndex: G.currentCarIndex,
        frontAngle: Number(G.carBuilder.gangwayDoors.frontAngle.toFixed(2)),
        carAVisible: G.carBuilder.carAGroup.visible,
        yaw: Number(G.yaw.toFixed(2)),
        pitch: Number(G.pitch.toFixed(2)),
        lighting: c.lighting,
        weather: c.weather,
        crowd: c.crowd,
        trestle: c.trestleOverride,
        notice: c.lastRecallNotice,
      };
    });

    expect(recalled).toMatchObject({
      route: 'G',
      stop: 3,
      x: -20.4,
      y: 1.18,
      z: -0.2,
      carIndex: 0,
      carAVisible: true,
      yaw: 1.15,
      pitch: 0.08,
      lighting: 'dawn',
      weather: 'fog',
      crowd: 'empty',
      trestle: true,
    });
    expect(Math.abs(recalled.frontAngle)).toBeGreaterThan(1.0);
  });

  test('validates seated and obstructed pinned positions with safe fallback notices and remains strictly off-record', async ({
    page,
  }) => {
    await enterFreePlay(page);
    const deck = page.getByTestId('observation-deck');

    // 1. Sit on an unoccupied seat in Car B with crowd empty, pin, stand up, recall -> restores seated
    const seatCenter = await page.evaluate(() => {
      const G = (window as any).__G;
      G.setFreePlayCrowd('empty');
      const seat = G.carBuilder.seats[1][0];
      G.standingEyeHeight = 1.18;
      G.eyePos.set(seat.center.x, 1.08, seat.center.z);
      G.currentCarIndex = 1;
      G.yaw = G.ty = 0.3;
      G.pitch = G.tp = 0;
      G.update(0.016);
      return { x: seat.center.x, z: seat.center.z };
    });
    await deck.getByRole('button', { name: 'Pin Scene' }).click();
    await expect(deck.getByTestId('observation-deck-status')).toContainText('(seated)');

    await page.evaluate(() => {
      const G = (window as any).__G;
      G.standingEyeHeight = null;
      G.eyePos.set(3.5, 1.18, 0);
      G.update(0.016);
    });
    await deck.getByRole('button', { name: 'Recall Scene' }).click();
    const seatedRecall = await page.evaluate(() => {
      const G = (window as any).__G;
      return { seated: G.standingEyeHeight !== null, x: G.eyePos.x, z: G.eyePos.z };
    });
    expect(seatedRecall.seated).toBe(true);
    expect(Math.abs(seatedRecall.x - seatCenter.x)).toBeLessThan(0.05);

    // 2. Make a passenger occupy the pinned seat (simulated via crowd='busy' + seated stranger placed on that bench)
    await page.evaluate(({ sx, sz }) => {
      const G = (window as any).__G;
      const pin = G.freePlayCtrl.observationPin;
      pin.crowd = 'busy';
      const seatedPassenger = G.carBuilder.strangers.find((p: any) => !p.standing);
      if (seatedPassenger) {
        seatedPassenger.g.position.set(sx, seatedPassenger.g.position.y, sz);
        seatedPassenger.g.updateMatrixWorld(true);
      }
      G.standingEyeHeight = null;
      G.eyePos.set(3.0, 1.18, 0);
    }, { sx: seatCenter.x, sz: seatCenter.z });

    await deck.getByRole('button', { name: 'Recall Scene' }).click();
    const fallbackRes = await page.evaluate(() => {
      const G = (window as any).__G;
      return {
        seated: G.standingEyeHeight !== null,
        y: Number(G.eyePos.y.toFixed(2)),
        z: Math.abs(G.eyePos.z),
        notice: G.freePlayCtrl.lastRecallNotice,
      };
    });
    expect(fallbackRes.seated).toBe(false);
    expect(fallbackRes.y).toBe(1.18);
    expect(fallbackRes.z).toBeLessThanOrEqual(0.7);
    expect(fallbackRes.notice).toMatch(/occupied/i);
    await expect(deck.getByTestId('observation-recall-notice')).toContainText(/occupied/i);

    // 2b. Obstructed standing pin also adjusts safely outside standing keep-out circles with notice
    await page.evaluate(() => {
      const G = (window as any).__G;
      G.setFreePlayCrowd('busy');
      const standingPassenger = G.carBuilder.crowd.find((p: any) => p.standing);
      if (standingPassenger) {
        const pos = standingPassenger.g.getWorldPosition(new (window as any).__R.camera.position.constructor());
        G.freePlayCtrl.observationPin = {
          ...G.freePlayCtrl.observationPin,
          seated: false,
          crowd: 'busy',
          position: { x: pos.x, y: 1.18, z: pos.z },
          carIndex: 1,
        };
      }
    });
    await deck.getByRole('button', { name: 'Recall Scene' }).click();
    await expect(deck.getByTestId('observation-recall-notice')).toContainText(/obstructed/i);

    // 3. Strictly off-record: zero writes to Story progression/archive keys
    const storyStorage = await page.evaluate(() => ({
      runs: localStorage.getItem('gtrain-runs'),
      endings: localStorage.getItem('gtrain-endings'),
      reports: localStorage.getItem('gtrain-ride-reports'),
      polaroids: localStorage.getItem('gtrain-polaroids'),
      echoes: localStorage.getItem('gtrain-echoes'),
      achievements: localStorage.getItem('gtrain-achievements'),
    }));
    expect(storyStorage).toEqual({
      runs: null,
      endings: null,
      reports: null,
      polaroids: null,
      echoes: null,
      achievements: null,
    });
  });

  test('passes WCAG A/AA axe-core audit and renders cleanly without horizontal overflow on desktop and mobile', async ({
    page,
  }) => {
    await enterFreePlay(page);
    expect(await runAxeAudit(page, '[data-testid="free-play-sandbox"]')).toEqual([]);

    // Verify mobile 390x844 viewport fits without horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    expect(await runAxeAudit(page, '[data-testid="free-play-sandbox"]')).toEqual([]);
  });

  test('B2: restores Free Play station arrival phase and ~96% open platform doors as well as mid-segment transit timing without duplicating audio cues', async ({
    page,
  }) => {
    await enterFreePlay(page);
    const deck = page.getByTestId('observation-deck');

    // 1. Arrive at Fulton St (Stop 2) on G line and let doors open to ~96%
    await page.evaluate(() => {
      const G = (window as any).__G;
      const RT = (window as any).__RT;
      RT.setRoute('G');
      G.freePlayJumpToStop(2);
      G.arrive();
      // Advance past door open trigger (2.3s) until doors reach ~96% open
      G.GT += 2.3;
      G.doorTarget = 1;
      G.doorOpen = 0.96;
      G.lastDoorTarget = 1;
      G.update(0.016);
    });

    await deck.getByRole('button', { name: 'Pin Scene' }).click();
    await expect(deck.getByTestId('observation-deck-status')).toContainText('(at station)');

    // 2. Switch to L line, jump to Stop 7, close doors, and cruise in transit
    await page.evaluate(() => {
      const G = (window as any).__G;
      const RT = (window as any).__RT;
      RT.setRoute('L');
      G.freePlayJumpToStop(7);
      G.ts = 10;
      G.update(0.05);
    });

    // Instrument doorPneumatic / chime to ensure recall does NOT duplicate audio cues
    await page.evaluate(() => {
      const A = (window as any).__A;
      (window as any).__recallAudioCalls = { pneumatic: 0, chime: 0 };
      const origP = A.doorPneumatic.bind(A);
      const origC = A.chime.bind(A);
      A.doorPneumatic = (...args: any[]) => {
        (window as any).__recallAudioCalls.pneumatic++;
        return origP(...args);
      };
      A.chime = (...args: any[]) => {
        (window as any).__recallAudioCalls.chime++;
        return origC(...args);
      };
    });

    // 3. Recall Scene -> must restore G Line, Stop 2, phase === 'stop', speed === 0, doorTarget === 1, doorOpen >= 0.95
    await deck.getByRole('button', { name: 'Recall Scene' }).click();
    const afterStopRecall = await page.evaluate(() => {
      const G = (window as any).__G;
      const RT = (window as any).__RT;
      G.update(0.016);
      return {
        route: RT.routeId,
        stop: G.seg?.stop,
        phase: G.phase,
        speed: G.speed,
        doorTarget: G.doorTarget,
        doorOpen: Number(G.doorOpen.toFixed(2)),
        audioCalls: (window as any).__recallAudioCalls,
      };
    });
    expect(afterStopRecall).toMatchObject({
      route: 'G',
      stop: 2,
      phase: 'stop',
      speed: 0,
      doorTarget: 1,
      audioCalls: { pneumatic: 0, chime: 0 },
    });
    expect(afterStopRecall.doorOpen).toBeGreaterThanOrEqual(0.95);

    // 4. Pin an in-transit mid-segment scene (ts = 18.5s) and verify recall restores transit timing & motion
    await page.evaluate(() => {
      const G = (window as any).__G;
      G.freePlayJumpToStop(4);
      G.ts = 18.5;
      G.update(0.016);
    });
    await deck.getByRole('button', { name: 'Pin Scene' }).click();
    await expect(deck.getByTestId('observation-deck-status')).toContainText('(in transit)');

    await page.evaluate(() => {
      const G = (window as any).__G;
      G.freePlayJumpToStop(9);
      G.arrive();
      G.update(0.016);
    });

    await deck.getByRole('button', { name: 'Recall Scene' }).click();
    const afterRideRecall = await page.evaluate(() => {
      const G = (window as any).__G;
      G.update(0.016);
      return {
        stop: G.seg?.stop,
        phase: G.phase,
        ts: Number(G.ts.toFixed(1)),
        speed: G.speed,
        doorOpen: Number(G.doorOpen.toFixed(2)),
      };
    });
    expect(afterRideRecall.stop).toBe(4);
    expect(afterRideRecall.phase).toBe('ride');
    expect(afterRideRecall.ts).toBeGreaterThanOrEqual(18.0);
    expect(afterRideRecall.ts).toBeLessThanOrEqual(19.5);
    expect(afterRideRecall.speed).toBeGreaterThan(0);
    expect(afterRideRecall.doorOpen).toBeLessThan(0.1);
  });
});

