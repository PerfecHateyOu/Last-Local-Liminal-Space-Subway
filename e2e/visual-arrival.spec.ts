import { devices } from '@playwright/test';
import { expect, test, board } from './game';

test.describe('Wave 1 Milestone D — Equivalent Visual Audio Cues & Reduced Effects / Input Behavior', () => {
  test('D1: muted reduced-effects Story teaches the same relative arrival chime pattern without spoilers', async ({
    page,
    game,
  }) => {
    await game(`window.__S.set({ visualAudioCues: true, screenEffects: 'reduced' }); A.toggleMute();`);
    const cue = page.getByTestId('visual-audio-cue');
    const arrive = (segment: number) =>
      game(`ride(${segment}); G.arrive(); advance(0.4); return { muted: A.isMuted, kind: G.visualCueKind, text: G.visualCueText };`);

    // Jumping directly to stop 4 without the stops 2 & 3 baseline keeps the normal pattern
    const unlearned = await arrive(2);
    expect(unlearned.muted).toBe(true);
    expect(unlearned.kind).toBe('essential');
    await expect(cue).toHaveText('[Arrival chime: high → low]');
    await expect(cue).toHaveAttribute('data-cue-kind', 'essential');

    // Stops 2 & 3 establish the normal arrival baseline visually even when audio is muted
    await arrive(0);
    await expect(cue).toHaveText('[Arrival chime: high → low]');
    await arrive(1);
    await expect(cue).toHaveText('[Arrival chime: high → low]');

    // Stop 4 (Classon) now presents the altered relative pitch pattern — never naming false stops or doors
    await arrive(2);
    await expect(cue).toHaveText('[Arrival chime: high → middle]');
    const text = (await cue.textContent()) ?? '';
    expect(text.toLowerCase()).not.toMatch(/false|stay|step|door/);

    // Other lines (L, 7) never receive the altered Classon chime
    await game(`window.__RT.setRoute('L'); G.earlyArrivalCue.reset();`);
    await arrive(0);
    await arrive(1);
    await arrive(2);
    await expect(cue).toHaveText('[Arrival chime: high → low]');
    await game(`window.__RT.setRoute('G');`);

    // Disabling visualAudioCues hides the cue cleanly
    await game(`window.__S.set({ visualAudioCues: false }); G.notifyUI();`);
    await expect(cue).toHaveCount(0);
  });

  test('D2: trial timing chime shows as an essential visual cue and ambient cues never overwrite active essential cues', async ({
    page,
    game,
  }) => {
    await game(`window.__S.set({ visualAudioCues: true, screenEffects: 'reduced' }); A.toggleMute();`);
    const cue = page.getByTestId('visual-audio-cue');

    // Ambient cue cannot clobber an active essential cue
    const priority = await game(`
      ride(0);
      G.emitVisualCue('[Arrival chime: high → low]', 2.2, 'essential');
      G.emitVisualCue('[Overhead ballast spark]', 2.0, 'ambient');
      return { text: G.visualCueText, kind: G.visualCueKind };
    `);
    expect(priority).toEqual({ text: '[Arrival chime: high → low]', kind: 'essential' });
    await expect(cue).toHaveText('[Arrival chime: high → low]');
    await expect(cue).toHaveAttribute('data-cue-kind', 'essential');

    // Trial timing chime emits [Trial chime] as essential without naming a direction
    const trialRes = await game(`
      ride(2);
      G.startTrial();
      G.skipCutscene();
      advance(0.6);
      return { phase: G.phase, text: G.visualCueText, kind: G.visualCueKind };
    `);
    expect(trialRes.phase).toBe('trial');
    expect(trialRes.text).toBe('[Trial chime]');
    expect(trialRes.kind).toBe('essential');
    await expect(cue).toHaveText('[Trial chime]');
    expect(trialRes.text.toLowerCase()).not.toMatch(/left|right|middle|correct|door/);
  });

  test('6b blinks the four door tubes in Full and shows a temporary steady caption in Reduced', async ({ game, page }) => {
    const state = await game(`
      window.__S.set({ screenEffects: 'full', visualAudioCues: false });
      ride(5);
      const tubes = G.carBuilder.lightSegs;
      const read = () => {
        G.applyLighting();
        return tubes.filter(l => l.doorTube && !l.m.visible).length;
      };
      const before = read();
      G.arrive();
      const blink = read();
      const lit = G.carBuilder.carLights.every(l => l.intensity > 0);
      advance(0.2);
      const after = read();

      window.__S.set({ screenEffects: 'reduced' });
      ride(5);
      G.arrive();
      const reduced = read();
      // Isolate caption expiry from the later chime and door-choice notifications.
      G.Q = [];
      return { before, blink, lit, after, reduced };
    `);
    expect(state).toEqual({ before: 0, blink: 4, lit: true, after: 0, reduced: 0 });
    const caption = page.getByTestId('door-tick-caption');
    await expect(caption).toBeVisible();
    await expect(caption).toHaveText('[Door lights blink once]');
    await game(`advance(2.2);`);
    await expect(caption).toHaveCount(0);
  });

  test('D3: reduced motion/flashing suppresses glitches while keeping gameplay tells; subtitles, contrast, and shortcuts behave properly', async ({
    page,
    game,
  }) => {
    // 1. Reduced effects suppresses presentation glitches & sets data-effects="reduced", while keeping false-stop door-tick tells intact
    const effectsCheck = await game(`
      window.__S.set({
        screenEffects: 'reduced',
        subtitleSize: 'xlarge',
        subtitleBackdrop: true,
        highContrast: true,
        uiTextScale: 1.2,
      });
      ride(5); // Stop 6b (false stop with flicker tick)
      toTier(5, 3);
      G.triggerGlitch('decoy');
      G.setSub('<b>Mom:</b> Stay right there.', 5);
      return {
        effectsAttr: document.documentElement.getAttribute('data-effects'),
        contrastAttr: document.documentElement.getAttribute('data-contrast'),
        uiScale: document.documentElement.style.getPropertyValue('--ui-scale'),
        effectiveShake: window.__S.effectiveShakeScale(),
        effectiveBob: window.__S.effectiveBobScale(),
      };
    `);
    expect(effectsCheck).toEqual({
      effectsAttr: 'reduced',
      contrastAttr: 'high',
      uiScale: '1.2',
      effectiveShake: 0,
      effectiveBob: 0,
    });
    const sub = page.getByTestId('hud-subtitle');
    await expect(sub).toBeVisible();
    await expect(sub).toHaveClass(/text-lg/);
    await expect(sub).toHaveClass(/bg-black\/85/);

    // 2. Advertised keyboard shortcuts (C Camera, B PA Board, L Route Lines, M Mute, P Pause) actually work
    await page.keyboard.press('KeyC');
    expect(await game(`return window.__P.isViewfinderOpen;`)).toBe(true);
    await page.keyboard.press('KeyC');
    expect(await game(`return window.__P.isViewfinderOpen;`)).toBe(false);

    await page.keyboard.press('KeyB');
    await expect(page.getByTestId('pa-board')).toBeVisible();
    await page.keyboard.press('KeyB');
    await expect(page.getByTestId('pa-board')).toHaveCount(0);

    await page.keyboard.press('KeyL');
    await expect(page.getByTestId('route-selector')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('route-selector')).toHaveCount(0);

    const muteBefore = await game(`return A.getMuted();`);
    await page.keyboard.press('KeyM');
    expect(await game(`return A.getMuted();`)).toBe(!muteBefore);
    await page.keyboard.press('KeyM');
  });
});

test.describe('D3 touch pointer cancellation behavior', () => {
  const { defaultBrowserType: _ignored, ...pixel } = devices['Pixel 7'];
  test.use({ ...pixel, viewport: { width: 915, height: 412 } });

  test('pointercancel releases both the touch walk stick and held Flag button cleanly', async ({ page }) => {
    const run = await board(page, { skipIntro: true });
    await run(`ride(0); G.seg._masks = [];`);

    const stickRes = await run(`
      const st = document.querySelector('[data-testid=move-stick]');
      const r = st.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const fire = (type, x, y) => st.dispatchEvent(new PointerEvent(type, {
        pointerId: 41, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true,
      }));
      fire('pointerdown', cx, cy);
      fire('pointermove', cx, cy - 55);
      const heldFwd = G.moveFwd;
      fire('pointercancel', cx, cy - 55);
      return { heldFwd, afterCancel: [G.moveFwd, G.moveRight] };
    `);
    expect(stickRes.heldFwd).toBeGreaterThan(0.8);
    expect(stickRes.afterCancel).toEqual([0, 0]);

    // Flag button pointercancel releases flagHeld
    const flagBtn = page.getByRole('button', { name: /Flag: hold to catch/i });
    await expect(flagBtn).toBeVisible();
    const flagRes = await run(`
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /Flag: hold to catch/i.test(b.getAttribute('aria-label') || ''));
      const fire = (type) => btn.dispatchEvent(new PointerEvent(type, { pointerId: 42, pointerType: 'touch', bubbles: true, cancelable: true }));
      fire('pointerdown');
      const down = G.flagHeld;
      fire('pointercancel');
      return { down, afterCancel: G.flagHeld };
    `);
    expect(flagRes).toEqual({ down: true, afterCancel: false });
  });
});
