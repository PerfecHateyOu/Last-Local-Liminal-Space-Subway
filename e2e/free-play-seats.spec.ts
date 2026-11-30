import { test, expect, runner, SKIP_TUTORIAL } from './game';

test('Free Play visits every station without story hazards or a scored report', async ({ page }) => {
  await page.addInitScript(SKIP_TUTORIAL);
  await page.goto('/');
  await page.getByRole('button', { name: 'Free Play', exact: true }).click();
  const run = runner(page);
  const result = await run(`
    const history = localStorage.getItem('gtrain-runs');
    const stops = [];
    const problems = [];
    for (let i = 0; i < 12; i++) {
      for (let t = 0; G.phase !== 'ride' && t < 15; t += 0.25) G.update(0.25);
      if (G.phase !== 'ride') break;
      stops.push(G.seg.stop);
      G.ts = G.segLen(G.seg) - 0.1;
      G.update(0.25);
      advance(3, 0.25);
      if (G.phase !== 'stop' || G.doorTarget !== 1 || G.choice || G.restraint ||
          G.san !== 100 || G.sus !== 0 || G.active.length || G.cutsceneActive ||
          G.carBuilder.parents.some(p => p.g.visible)) problems.push(G.seg.stop);
    }
    advance(9, 0.25);
    return { stops, problems, phase: G.phase, saved: history !== localStorage.getItem('gtrain-runs') };
  `);
  expect(result).toEqual({
    stops: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13],
    problems: [],
    phase: 'end',
    saved: false,
  });
  await expect(page.getByRole('heading', { name: 'Free Play complete' })).toBeVisible();
  await page.getByRole('button', { name: 'Ride again' }).click();
  expect(await run('return [G.freePlay, G.seg, G.san];')).toEqual([true, null, 100]);
});

test('sit in all three cars, stand with movement or E, and leave occupied seats alone', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Free Play', exact: true }).click();
  const run = runner(page);
  const results = await run(`
    const aimAtSeat = ({ center }) => {
      G.eyePos.set(center.x, 1.18, Math.sign(center.z) * 0.1);
      G.ty = G.yaw = center.z > 0 ? Math.PI : 0;
      G.tp = G.pitch = -0.4;
      G.update(0);
    };
    const results = G.carBuilder.seats.map((carSeats, carIndex) => {
      const seat = carSeats.find(s => Math.sign(s.center.z) === 1 &&
        Math.abs(s.center.x - [-22.4, 0, 22.4][carIndex]) < 1);
      aimAtSeat(seat);
      const prompt = G.seatAction;
      key('KeyE');
      const seated = G.seatAction === 'Stand up' && G.eyePos.z === seat.center.z;
      if (carIndex === 1) {
        key('KeyE');
      } else {
        G.setMoveInput(1, 0);
        G.update(0.05);
        G.setMoveInput(0, 0);
      }
      const stood = G.eyePos.y === 1.18 && Math.abs(G.eyePos.z) <= 0.68;
      return [prompt, seated, stood];
    });
    const cb = G.carBuilder;
    const stranger = cb.strangers[0].g.position;
    const occupied = cb.seats[1].find(s => s.center.z < 0 && Math.abs(s.center.x - stranger.x) < s.halfWidth);
    aimAtSeat(occupied);
    return { results, occupied: G.seatAction };
  `);
  expect(results).toEqual({
    results: Array.from({ length: 3 }, () => ['Sit down', true, true]),
    occupied: null,
  });
});

test.describe('touch seating', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('tap the seat and stand prompts', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Free Play', exact: true }).tap();
    const run = runner(page);
    await run(`
      const seat = G.carBuilder.seats[1].find(s => s.center.z > 0 && Math.abs(s.center.x) < 0.4);
      G.eyePos.set(seat.center.x, 1.18, 0.1);
      G.yaw = G.ty = Math.PI;
      G.pitch = G.tp = -0.4;
      G.update(0);
    `);
    await page.getByRole('button', { name: 'Sit down' }).tap();
    await expect(page.getByRole('button', { name: 'Stand up' })).toBeVisible();
    await page.getByRole('button', { name: 'Stand up' }).tap();
    await expect(page.getByRole('button', { name: 'Stand up' })).toHaveCount(0);
  });
});

test.describe('redesigned route maps', () => {
  test.use({ skipIntro: true });

  test('both maps redraw the anomaly, revert cleanly, and keep their flag targets', async ({ game }) => {
    const results = await game(`
      ride(0);
      const results = [];
      for (const [index, map] of G.carBuilder.maps.entries()) {
        const original = map.canvas.toDataURL();
        const random = Math.random;
        let anomaly;
        try {
          const rolls = [index / G.carBuilder.maps.length, 0.1];
          Math.random = () => rolls.shift() ?? 0.1;
          anomaly = G.anomalyMgr.createAnomaly('mapstop', 0);
        } finally {
          Math.random = random;
        }
        anomaly.apply();
        const changed = original !== map.canvas.toDataURL();
        G.eyePos.set(map.mesh.position.x, 1.18, 0.4);
        G.yaw = G.ty = 0;
        G.pitch = G.tp = Math.atan2(map.mesh.position.y - 1.18, 0.4 - map.mesh.position.z);
        G.update(0);
        const target = G.gazeTid;
        anomaly.revert();
        results.push([changed, map.canvas.toDataURL() === original, target]);
      }
      return results;
    `);
    expect(results).toEqual([[true, true, 'map:0'], [true, true, 'map:1']]);
  });
});
