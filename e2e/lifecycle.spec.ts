import { expect, test, runner } from './game';

test.describe('Wave 1 Milestone A2 — Engine, Scene, Restart, Route & Context Recovery Lifecycle', () => {
  test('unmount cancels orientation timers and releases scene, trial, glitch, route hook, and model bindings across remounts', async ({
    page,
  }) => {
    await page.goto('/');
    const game = runner(page);
    let expectedBindings = 0;

    for (let cycle = 0; cycle < 2; cycle++) {
      await page.waitForFunction(() => Boolean((window as any).__G));
      const result = await game(`
        const M = window.__M, routes = window.__RT;
        const bound = M.getBoundPersonCount();
        const released = { trial: 0, glitch: 0, sign: 0 };
        G.trialBuilder.group.children[0].geometry.addEventListener('dispose', () => released.trial++);
        G.trialBuilder.open[0].st.addEventListener('dispose', () => released.sign++);
        R.glitchPass.geometry.addEventListener('dispose', () => released.glitch++);
        let resizes = 0;
        const setSize = R.renderer.setSize.bind(R.renderer);
        R.renderer.setSize = (...args) => { resizes++; return setSize(...args); };
        G.sched(100, () => {});
        window.dispatchEvent(new Event('orientationchange'));
        window.__mountGame(false);
        while (window.__G) await sleep(10);
        await sleep(500);
        // Second dispose must be strictly idempotent
        G.dispose();
        R.glitchPass.dispose();
        return {
          bound,
          remaining: M.getBoundPersonCount(),
          released,
          resizes,
          queued: G.Q.length,
          routeHook: Boolean(routes.onRouteChanged),
          sceneChildren: R.scene.children.length,
          canvases: document.querySelectorAll('#root canvas').length,
        };
      `);
      expect(result.bound).toBeGreaterThan(0);
      if (cycle === 0) expectedBindings = result.bound;
      expect(result.bound).toBe(expectedBindings);
      expect(result).toMatchObject({
        remaining: 0,
        released: { trial: 1, glitch: 1, sign: 1 },
        resizes: 0,
        queued: 0,
        routeHook: false,
        sceneChildren: 0,
        canvases: 0,
      });
      if (cycle === 0) {
        await page.evaluate(() => (window as any).__mountGame(true));
      }
    }
  });

  test('repeated restarts, return-to-title/reboard, route switching, and WebGL context recovery keep resource counts bounded', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        'gtrain-settings',
        JSON.stringify({ fullscreenOnBoard: false, graphicsQuality: 'low', screenEffects: 'reduced' })
      );
    });
    await page.goto('/');
    await page.getByRole('button', { name: /Board the Train/i }).click();
    await page.getByTestId('cutscene-skip').click();
    await expect(page.getByTestId('cutscene-overlay')).toHaveCount(0);
    const run = runner(page);

    // 1. Measure initial resource counts, repeated ride restarts, and route switches
    const cycleRes = await run(`
      const mem = () => ({
        geometries: R.renderer.info.memory.geometries,
        textures: R.renderer.info.memory.textures,
        programs: R.renderer.info.programs?.length ?? 0,
      });
      ride(0);
      R.renderer.render(R.scene, R.camera);
      const initial = mem();

      const afterRestarts = [];
      for (let i = 0; i < 4; i++) {
        G.newGame(100 + i);
        ride(0);
        R.renderer.render(R.scene, R.camera);
        afterRestarts.push(mem());
      }

      // Switch across all 3 routes twice to verify route-theme textures plateau with zero unbounded growth
      for (const r of ['L', '7', 'G']) {
        window.__RT.setRoute(r);
        G.update(0.05);
        R.renderer.render(R.scene, R.camera);
      }
      const afterRoutesFirstCycle = mem();
      for (const r of ['L', '7', 'G']) {
        window.__RT.setRoute(r);
        G.update(0.05);
        R.renderer.render(R.scene, R.camera);
      }
      const afterRoutesSecondCycle = mem();
      return { initial, afterRestarts, afterRoutesFirstCycle, afterRoutesSecondCycle, route: window.__RT.routeId };
    `);

    expect(cycleRes.route).toBe('G');
    // Repeated restarts reuse scene resources without unbounded growth
    const firstRestart = cycleRes.afterRestarts[0];
    const lastRestart = cycleRes.afterRestarts[cycleRes.afterRestarts.length - 1];
    expect(lastRestart.geometries).toBeLessThanOrEqual(firstRestart.geometries + 2);
    expect(lastRestart.textures).toBe(firstRestart.textures);
    expect(lastRestart.programs).toBe(firstRestart.programs);
    expect(cycleRes.afterRoutesSecondCycle).toEqual(cycleRes.afterRoutesFirstCycle);

    // 2. Return to Title via Pause menu and reboard cleanly
    await page.keyboard.press('KeyP');
    await expect(page.getByRole('dialog', { name: 'Train Paused' })).toBeVisible();
    await page.getByRole('button', { name: /Main Menu/i }).click();
    await expect(page.getByRole('button', { name: /Board the Train/i })).toBeVisible({ timeout: 60_000 });
    await page.getByRole('button', { name: /Board the Train/i }).click();
    await page.getByTestId('cutscene-skip').click();
    await expect(page.getByTestId('cutscene-overlay')).toHaveCount(0);

    // 3. Simulated WebGL context loss & restoration pauses cleanly and recovers without throwing
    const recovery = await run(`
      ride(0);
      const canvas = R.renderer.domElement;
      const lost = new Event('webglcontextlost', { cancelable: true });
      canvas.dispatchEvent(lost);
      const pausedOnLoss = G.paused;
      const prevented = lost.defaultPrevented;
      canvas.dispatchEvent(new Event('webglcontextrestored'));
      return { pausedOnLoss, prevented, phase: G.phase };
    `);
    expect(recovery.prevented).toBe(true);
    expect(recovery.pausedOnLoss).toBe(true);
    expect(recovery.phase).toBe('ride');
  });
});

test('ride output falls silent on unmount and returns on reboarding the same audio graph', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Board the Train/i }).click();
  const sample = () => page.evaluate(async () => {
    const w = window as any;
    await new Promise(resolve => setTimeout(resolve, 750));
    const samples = new Float32Array(w.meter.fftSize);
    w.meter.getFloatTimeDomainData(samples);
    return Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
  });
  const count = await page.evaluate(() => {
    const w = window as any;
    w.originalAudio = w.__A.ac;
    w.meter = w.originalAudio.createAnalyser();
    w.__A.outGain.connect(w.meter);
    return w.__A.persistentSources.length;
  });
  expect(await sample()).toBeGreaterThan(0.0001);
  await page.evaluate(() => (window as any).__mountGame(false));
  await page.waitForFunction(() => !(window as any).__G);
  expect(await sample()).toBeLessThan(0.00001);
  await page.evaluate(() => (window as any).__mountGame(true));
  await page.getByRole('button', { name: /Board the Train/i }).click();
  expect(await sample()).toBeGreaterThan(0.0001);
  expect(await page.evaluate(() => {
    const w = window as any;
    return [w.__A.ac === w.originalAudio, w.__A.persistentSources.length];
  })).toEqual([true, count]);
});
