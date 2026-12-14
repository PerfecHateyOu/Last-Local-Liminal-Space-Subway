// Saves from earlier builds must keep loading. Uses the game's real save keys (src/settings.ts
// PROGRESS_KEYS plus settings, tutorial and haptics). Adapted from the GPT-Astra rebuild's
// storage-compatibility spec.
import { test, expect, board } from './game';

const KEYS = [
  'gtrain-settings',
  'gtrain-tutorial',
  'gtrain-haptics',
  'gtrain-psychlog',
  'gtrain-runs',
  'gtrain-tapes',
  'gtrain-endings',
  'courtSq_endingsArchive',
  'gtrain-polaroids',
  'gtrain-achievements',
];
const FINISH = `ride(6); G.seg._masks = [];
  G.stopLog.push({ stop: 7, b: false, name: 'Flushing Av', fps: [], anoms: [{ id: 'sticker', desc: 'The sticker', hit: true }] });
  G.acc.correct = 1; G.peak = 0; G.finalExitChoice = 'escalators'; G.endGame();`;

test('test-mode hooks are all on window', async ({ page, game }) => {
  await game(`G.notifyUI();`);
  const missing = await page.evaluate(() =>
    ['__G', '__A', '__S', '__R', '__P', '__RT', '__EVP', '__END', '__PB', '__PL', '__M'].filter((k) => !(window as any)[k])
  );
  expect(missing).toEqual([]);
  // __vib is not a game hook: e2e/haptics.spec.ts makes it with its own navigator.vibrate stub.
});

test('a finished ride writes saves that load again after a reload', async ({ page }) => {
  const game = await board(page);
  await game(`advance(12); ${FINISH}`);
  const saved = await page.evaluate((keys) => Object.fromEntries(keys.map((k) => [k, localStorage.getItem(k)])), KEYS);
  for (const k of ['gtrain-settings', 'gtrain-tutorial', 'gtrain-psychlog', 'gtrain-runs', 'gtrain-endings']) {
    expect(saved[k], k).not.toBeNull();
  }
  const again = await board(page, { keepStorage: true });
  const r = await again(`return {
    runs: JSON.parse(localStorage.getItem('gtrain-runs')).length,
    endings: Object.keys(JSON.parse(localStorage.getItem('gtrain-endings'))),
    phase: G.phase,
  };`);
  expect(r.runs).toBe(1);
  expect(r.endings.length).toBeGreaterThan(0);
  expect(r.phase).not.toBe('practice');
  const after = await page.evaluate((keys) => Object.fromEntries(keys.map((k) => [k, localStorage.getItem(k)])), KEYS);
  expect(after['gtrain-psychlog']).toBe(saved['gtrain-psychlog']);
  expect(after['gtrain-endings']).toBe(saved['gtrain-endings']);
});

test('old-format saves load: legacy endings key, settings and tutorial flag', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('gtrain-settings', JSON.stringify({ fullscreenOnBoard: false, invertY: true, musicVolume: 0.3 }));
    localStorage.setItem('gtrain-tutorial', 'done');
    localStorage.setItem(
      'courtSq_endingsArchive',
      JSON.stringify({ civilian_extraction: { id: 'civilian_extraction', discoveredAt: 1, count: 2 } })
    );
    localStorage.setItem('gtrain-runs', JSON.stringify([{ date: 1, san: 80 }]));
  });
  const game = await board(page, { keepStorage: true });
  const r = await game(`
    const s = window.__S.get ? window.__S.get() : window.__S.current;
    return { invertY: s.invertY, music: s.musicVolume, phase: G.phase };
  `);
  expect(r.invertY).toBe(true);
  expect(r.music).toBeCloseTo(0.3);
  expect(r.phase).not.toBe('practice');
  const legacy = await page.evaluate(() => (window as any).__END.ENDINGS && localStorage.getItem('courtSq_endingsArchive'));
  expect(legacy).not.toBeNull(); // only migrated when a new ending is recorded
});

test('A1: real Chromium localStorage quota failure during backup import frees newly written keys and restores original Psych Log', async ({
  page,
}) => {
  await page.goto('/');
  await page.waitForFunction(() => Boolean((window as any).__G));

  // Build an existing Psych Log (~120 KB) with adswap.seen = 20, then fill remaining Chromium localStorage
  // quota with an unrelated key so there is room for incoming Runs (~130 KB) ONLY after Psych Log shrinks to {},
  // and NOT room for both original Psych Log + incoming Runs simultaneously (reproducing the exact audit defect).
  const backupJson = await page.evaluate(() => {
    localStorage.clear();
    const psych: Record<string, { seen: number; caught: number; first: number; lastStation?: string }> = {
      adswap: { seen: 20, caught: 12, first: 1700000000000, lastStation: 'Fulton St' },
    };
    for (let i = 0; i < 1400; i++) {
      psych[`anom_${String(i).padStart(4, '0')}`] = {
        seen: 1,
        caught: 1,
        first: 1700000000000 + i,
        lastStation: 'Hoyt-Schermerhorn',
      };
    }
    const psychStr = JSON.stringify(psych);
    localStorage.setItem('gtrain-psychlog', psychStr);

    // Fill quota with an unrelated key down to ~40 KB free headroom using binary search
    const fillKey = 'unrelated-quota-filler';
    let lo = 0;
    let hi = 5_200_000;
    while (hi - lo > 4096) {
      const mid = (lo + hi) >> 1;
      try {
        localStorage.setItem(fillKey, 'x'.repeat(mid));
        lo = mid;
      } catch {
        hi = mid;
      }
    }
    const targetFiller = Math.max(0, lo - 40_000);
    localStorage.setItem(fillKey, 'x'.repeat(targetFiller));

    // Incoming Runs is ~psychStr.length (fits once Psych Log shrinks to {}),
    // Incoming Tapes is ~300 KB (overflows Chromium quota).
    const runs = Array.from({ length: 1400 }, (_, i) => ({
      date: 1710000000000 + i,
      route: 'G',
      san: 80,
      acc: { correct: 1, miss: 0, fp: 0 },
    }));
    const tapes: Record<string, { first: number; count: number }> = {};
    for (let i = 0; i < 4500; i++) {
      tapes[`tape_${String(i).padStart(5, '0')}`] = { first: 1710000000000 + i, count: 1 };
    }
    return JSON.stringify({
      app: 'last-local',
      schemaVersion: 1,
      exportedAt: 1710000050000,
      data: {
        'gtrain-psychlog': {},
        'gtrain-runs': runs,
        'gtrain-tapes': tapes,
      },
    });
  });

  // Upload via Settings -> Import backup
  await page.getByRole('button', { name: /Settings/i }).first().click();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'quota-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(backupJson, 'utf-8'),
  });

  await expect(page.getByText(/verified restored/i)).toBeVisible({ timeout: 15_000 });

  const after = await page.evaluate(() => ({
    seen: JSON.parse(localStorage.getItem('gtrain-psychlog') || '{}')?.adswap?.seen ?? null,
    runs: localStorage.getItem('gtrain-runs'),
    tapes: localStorage.getItem('gtrain-tapes'),
    hasUnrelated: localStorage.getItem('unrelated-quota-filler') !== null,
  }));
  expect(after.seen).toBe(20);
  expect(after.runs).toBeNull();
  expect(after.tapes).toBeNull();
  expect(after.hasUnrelated).toBe(true);
});

test('A3: fractional legacy ending count (0.5) migrates to 1 and round-trips through backup export and import', async ({
  page,
}) => {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem(
      'courtSq_endingsArchive',
      JSON.stringify({
        civilian_extraction: { discoveredAt: 1700000100000, count: 0.5 },
        exposed: { discoveredAt: 1700000200000, count: 0 },
      })
    );
  });
  await page.reload();
  await page.waitForFunction(() => Boolean((window as any).__G));

  const migrated = await page.evaluate(() => JSON.parse(localStorage.getItem('gtrain-endings') || '{}'));
  expect(migrated).toEqual({
    civilian_extraction: { id: 'civilian_extraction', discoveredAt: 1700000100000, count: 1 },
  });

  // Export via Settings -> Backup -> Clear -> Re-import via Settings UI
  await page.getByRole('button', { name: /Settings/i }).first().click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /Export backup/i }).click(),
  ]);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  if (stream) {
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  }
  const exportedBuffer = Buffer.concat(chunks);

  await page.evaluate(() => localStorage.clear());
  await page.locator('input[type="file"]').setInputFiles({
    name: 'reimport-backup.json',
    mimeType: 'application/json',
    buffer: exportedBuffer,
  });

  await expect(page.getByText(/Imported \d+ saved record/i)).toBeVisible({ timeout: 15_000 });
  const roundTripped = await page.evaluate(() => JSON.parse(localStorage.getItem('gtrain-endings') || '{}'));
  expect(roundTripped).toEqual({
    civilian_extraction: { id: 'civilian_extraction', discoveredAt: 1700000100000, count: 1 },
  });
});

