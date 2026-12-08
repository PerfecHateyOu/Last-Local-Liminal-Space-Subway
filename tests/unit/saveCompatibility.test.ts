import { beforeEach, describe, expect, it } from 'bun:test';
import { buildRideReport, isValidRideReport } from '../../src/game/rideReports';
import {
  ensureSaveCompatibility,
  exportSaveBundle,
  importSaveBundle,
  isSaveReadOnly,
  resetSaveManagerStateForTests,
  safeReadJson,
  safeWriteJson,
  SAVE_META_KEY,
  SAVE_SCHEMA_VERSION,
  type StorageLike,
} from '../../src/game/saveManager';

class MemoryStorage implements StorageLike {
  public data = new Map<string, string>();
  public throwQuotaOnSet = false;

  getItem(key: string): string | null {
    return this.data.has(key) ? this.data.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    if (this.throwQuotaOnSet) {
      const err = new Error('Storage quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.data.set(key, value);
  }

  removeItem(key: string): void {
    this.data.delete(key);
  }
}

/** Realistic legacy save fixture from a prior Last Local build (pre-schema-envelope). */
function seedLegacyFixture(storage: MemoryStorage) {
  storage.data.set(
    'gtrain-psychlog',
    JSON.stringify({
      adswap: { seen: 3, caught: 2, first: 1700000000000 },
      faceturn: { seen: 1, caught: 0, first: 1700000050000 },
    })
  );
  storage.data.set(
    'gtrain-polaroids',
    JSON.stringify([
      {
        id: 'polaroid_legacy_1',
        timestamp: 42.5,
        dataUrl: 'data:image/jpeg;base64,LEGACY',
        carIndex: 1,
        routeId: 'G',
        segIdx: 2,
        stop: '4',
        developed: true,
        framed: [],
        caught: ['The Misprint'],
        hasAnomalyInFrustum: true,
        anomalyName: 'The Misprint',
        description: 'Caught: The Misprint',
        exposureQuality: 92,
      },
    ])
  );
  storage.data.set(
    'courtSq_endingsArchive',
    JSON.stringify({
      civilian_extraction: { first: 1700000100000, count: 2 },
    })
  );
  storage.data.set(
    'gtrain-tapes',
    JSON.stringify({
      conductor_warning: { first: 1700000120000, count: 1 },
    })
  );
}

describe('Checkpoint C2-1: Storage compatibility & non-destructive migration', () => {
  beforeEach(() => {
    resetSaveManagerStateForTests();
  });

  it('migrates legacy fixtures non-destructively and is strictly idempotent on repeated runs', () => {
    const store = new MemoryStorage();
    seedLegacyFixture(store);

    const first = ensureSaveCompatibility(store, 1710000000000);
    expect(first.status).toBe('migrated');
    expect(first.readOnly).toBe(false);
    expect(first.corruptKeys).toEqual([]);

    // Legacy psychlog & polaroids preserved completely
    const psych = safeReadJson<Record<string, any>>('gtrain-psychlog', {}, store);
    expect(psych.adswap.caught).toBe(2);
    expect(psych.faceturn.seen).toBe(1);

    // Legacy courtSq_endingsArchive folded into gtrain-endings cleanly in canonical EndingArchiveEntry shape
    const endings = safeReadJson<Record<string, any>>('gtrain-endings', {}, store);
    expect(endings.civilian_extraction).toEqual({
      id: 'civilian_extraction',
      discoveredAt: 1700000100000,
      count: 2,
    });

    // Second run is a clean idempotent no-op
    const second = ensureSaveCompatibility(store, 1710000005000);
    expect(second.status).toBe('up_to_date');
    expect(second.version).toBe(SAVE_SCHEMA_VERSION);
    expect(safeReadJson<Record<string, any>>('gtrain-endings', {}, store).civilian_extraction.count).toBe(2);
  });

  it('preserves canonical id, discoveredAt, and count when migrating courtSq_endingsArchive', () => {
    const store = new MemoryStorage();
    store.data.set(
      'courtSq_endingsArchive',
      JSON.stringify({
        secret_mask: { id: 'secret_mask', discoveredAt: 1700000000123, count: 3 },
      })
    );

    const res = ensureSaveCompatibility(store, 1710000000000);
    expect(res.status).toBe('migrated');
    expect(safeReadJson<Record<string, any>>('gtrain-endings', {}, store)).toEqual({
      secret_mask: { id: 'secret_mask', discoveredAt: 1700000000123, count: 3 },
    });
  });

  it('preserves all original legacy data intact when QuotaExceededError occurs', () => {
    const store = new MemoryStorage();
    seedLegacyFixture(store);
    const snapshotBefore = new Map(store.data);
    store.throwQuotaOnSet = true;

    const result = ensureSaveCompatibility(store);
    expect(result.status).toBe('quota_error');
    // Zero data loss or mutation
    expect(store.data).toEqual(snapshotBefore);

    const writeRes = safeWriteJson('gtrain-psychlog', { wiped: true }, store);
    expect(writeRes).toEqual({ ok: false, error: 'quota' });
    expect(store.data.get('gtrain-psychlog')).toBe(snapshotBefore.get('gtrain-psychlog'));
  });

  it('handles corrupt JSON gracefully without crashing or wiping healthy sibling keys', () => {
    const store = new MemoryStorage();
    seedLegacyFixture(store);
    store.data.set('gtrain-runs', '{not valid json!!!');

    const result = ensureSaveCompatibility(store);
    expect(result.status).toBe('migrated');
    expect(result.corruptKeys).toContain('gtrain-runs');

    // Healthy sibling keys still read cleanly; corrupt key falls back safely
    expect(safeReadJson<unknown[]>('gtrain-runs', [], store)).toEqual([]);
    expect(safeReadJson<Record<string, any>>('gtrain-psychlog', {}, store).adswap.seen).toBe(3);
  });

  it('enters read-only safe mode for unsupported future schema versions and refuses to overwrite user data', () => {
    const store = new MemoryStorage();
    seedLegacyFixture(store);
    store.data.set(
      SAVE_META_KEY,
      JSON.stringify({ version: SAVE_SCHEMA_VERSION + 5, status: 'ready', migratedAt: 1800000000000 })
    );

    const result = ensureSaveCompatibility(store);
    expect(result.status).toBe('unsupported_future_version');
    expect(result.readOnly).toBe(true);
    expect(isSaveReadOnly()).toBe(true);

    // Writes are blocked so an older build cannot corrupt a newer save
    const writeRes = safeWriteJson('gtrain-psychlog', {}, store);
    expect(writeRes).toEqual({ ok: false, error: 'readonly' });
    expect(safeReadJson<Record<string, any>>('gtrain-psychlog', {}, store).adswap.caught).toBe(2);
  });

  it('recovers cleanly from an interrupted prior migration', () => {
    const store = new MemoryStorage();
    seedLegacyFixture(store);
    store.data.set(
      SAVE_META_KEY,
      JSON.stringify({ version: SAVE_SCHEMA_VERSION, status: 'migrating', migratedAt: 1705000000000 })
    );

    const result = ensureSaveCompatibility(store, 1710000000000);
    expect(result.status).toBe('recovered_interrupted');
    expect(result.readOnly).toBe(false);
    expect(safeReadJson<any>(SAVE_META_KEY, null, store)?.status).toBe('ready');
    expect(safeReadJson<Record<string, any>>('gtrain-endings', {}, store).civilian_extraction.count).toBe(2);
  });

  it('preserves and round-trips Echoes and Post-Ride Reports in backup bundles while staying backward compatible with legacy saves', () => {
    const store = new MemoryStorage();
    seedLegacyFixture(store);
    // Legacy save without gtrain-echoes or gtrain-ride-reports migrates cleanly
    const legacyCompat = ensureSaveCompatibility(store, 1710000000000);
    expect(legacyCompat.status).toBe('migrated');
    expect(legacyCompat.corruptKeys).toEqual([]);

    const validReport = buildRideReport({
      completedAt: 1710000002000,
      routeId: 'G',
      routeName: 'G Brooklyn–Queens Crosstown',
      origin: 'Hoyt–Schermerhorn',
      terminus: 'Court Sq',
      durationSec: 200,
      endingId: 'dawn_horizon',
      endingBadge: 'ENDING IV',
      endingTitle: 'Dawn Horizon',
      endingSummary: 'You stepped onto the escalator.',
      nightmare: false,
      filed: true,
      startSanity: 100,
      finalSanity: 84,
      sanityRetainedPct: 84,
      finalBand: [65, 85],
      sanSamples: [{ stop: 2, san: 95, lo: 88, hi: 100, pos: 0.6 }],
      finalSuspicion: 0,
      peakSuspicion: 0,
      interventions: 0,
      susLog: [],
      acc: { correct: 1, miss: 0, fp: 0 },
      stopLog: [],
      restraintDone: true,
      restraintOK: true,
      restraintWhy: 'Held',
      trials: [],
      polaroidsTaken: 1,
      polaroidsWithAnomaly: 1,
      evpTapeTitles: [],
      echoes: [],
      decisions: [],
      events: [],
    });

    // Add Echoes and Ride Reports, export backup, and restore into a fresh store
    store.data.set(
      'gtrain-echoes',
      JSON.stringify({ expired_transfer: { first: 1710000001000, count: 1, routeId: 'G', stopName: 'Fulton St' } })
    );
    store.data.set('gtrain-ride-reports', JSON.stringify([validReport]));

    const bundle = exportSaveBundle(store, 1710000003000);
    expect(bundle.data['gtrain-echoes']).toBeDefined();
    expect(bundle.data['gtrain-ride-reports']).toBeDefined();

    const freshStore = new MemoryStorage();
    const imported = importSaveBundle(JSON.stringify(bundle), freshStore, 1710000004000);
    expect(imported.ok).toBe(true);
    expect(safeReadJson<Record<string, any>>('gtrain-echoes', {}, freshStore).expired_transfer.count).toBe(1);
    const restoredReports = safeReadJson<unknown[]>('gtrain-ride-reports', [], freshStore);
    expect(restoredReports).toHaveLength(1);
    expect(isValidRideReport(restoredReports[0])).toBe(true);
    expect(safeReadJson<Record<string, any>>('gtrain-psychlog', {}, freshStore).adswap.caught).toBe(2);
  });

  it('sanitizes or rejects malformed ride reports in imported backup bundles without corrupting valid progress', () => {
    const validReport = buildRideReport({
      completedAt: 1710000002000,
      routeId: 'G',
      routeName: 'G Brooklyn–Queens Crosstown',
      origin: 'Hoyt–Schermerhorn',
      terminus: 'Court Sq',
      durationSec: 180,
      endingId: 'civilian_extraction',
      endingBadge: 'ENDING I',
      endingTitle: 'Civilian Extraction',
      endingSummary: 'You arrived at Court Sq.',
      nightmare: false,
      filed: true,
      startSanity: 100,
      finalSanity: 80,
      sanityRetainedPct: 80,
      finalBand: [65, 85],
      sanSamples: [],
      finalSuspicion: 0,
      peakSuspicion: 0,
      interventions: 0,
      susLog: [],
      acc: { correct: 0, miss: 0, fp: 0 },
      stopLog: [],
      restraintDone: false,
      restraintOK: false,
      restraintWhy: '',
      trials: [],
      polaroidsTaken: 0,
      polaroidsWithAnomaly: 0,
      evpTapeTitles: [],
      echoes: [],
      decisions: [],
      events: [],
    });

    const malformedIncomplete = {
      version: 1,
      id: 'ride_bad_1',
      completedAt: 1710000003000,
      routeId: 'G',
      endingId: 'dawn_horizon',
      endingTitle: 'Dawn Horizon',
      durationSec: 120,
      sanity: {},
      suspicion: {},
      anomalies: {},
      timeline: [],
      stops: [],
    };

    // 1. Mixed bundle: healthy sibling keys + 1 valid report + 1 malformed report -> drops only the malformed report
    const mixedStore = new MemoryStorage();
    const mixedBundle = {
      app: 'last-local',
      schemaVersion: SAVE_SCHEMA_VERSION,
      exportedAt: 1710000010000,
      data: {
        'gtrain-psychlog': { adswap: { seen: 2, caught: 1, first: 1710000000000 } },
        'gtrain-ride-reports': [malformedIncomplete, validReport],
      },
    };
    const mixedRes = importSaveBundle(JSON.stringify(mixedBundle), mixedStore, 1710000011000);
    expect(mixedRes.ok).toBe(true);
    expect(mixedRes.droppedRideReports).toBe(1);
    const storedAfterMixed = safeReadJson<unknown[]>('gtrain-ride-reports', [], mixedStore);
    expect(storedAfterMixed).toHaveLength(1);
    expect(isValidRideReport(storedAfterMixed[0])).toBe(true);
    expect(safeReadJson<Record<string, any>>('gtrain-psychlog', {}, mixedStore).adswap.caught).toBe(1);

    // 2. Bundle containing ONLY malformed ride reports is rejected and leaves existing progress untouched
    const onlyBadBundle = {
      app: 'last-local',
      schemaVersion: SAVE_SCHEMA_VERSION,
      exportedAt: 1710000012000,
      data: {
        'gtrain-ride-reports': [malformedIncomplete],
      },
    };
    const badRes = importSaveBundle(JSON.stringify(onlyBadBundle), mixedStore, 1710000013000);
    expect(badRes.ok).toBe(false);
    expect(badRes.error).toBe('invalid_format');
    expect(safeReadJson<unknown[]>('gtrain-ride-reports', [], mixedStore)).toHaveLength(1);

    // 3. Non-array gtrain-ride-reports alongside healthy sibling key skips corrupt reports without wiping existing valid reports
    const nonArrayBundle = {
      app: 'last-local',
      schemaVersion: SAVE_SCHEMA_VERSION,
      exportedAt: 1710000014000,
      data: {
        'gtrain-psychlog': { adswap: { seen: 4, caught: 3, first: 1710000000000 } },
        'gtrain-ride-reports': { corrupted: true },
      },
    };
    const nonArrayRes = importSaveBundle(JSON.stringify(nonArrayBundle), mixedStore, 1710000015000);
    expect(nonArrayRes.ok).toBe(true);
    expect(safeReadJson<Record<string, any>>('gtrain-psychlog', {}, mixedStore).adswap.caught).toBe(3);
    expect(safeReadJson<unknown[]>('gtrain-ride-reports', [], mixedStore)).toHaveLength(1);
  });

  it('rejects or skips wrong-shaped backup values for all save keys without overwriting healthy progress', () => {
    const store = new MemoryStorage();
    seedLegacyFixture(store);
    store.data.set('gtrain-runs', JSON.stringify([{ date: 1700000000000, san: 85 }]));
    const originalTapes = store.getItem('gtrain-tapes');
    const originalRuns = store.getItem('gtrain-runs');

    // 1. Bundle with only wrong-shaped keys is rejected without mutating existing saves
    const onlyWrongShape = {
      app: 'last-local',
      schemaVersion: SAVE_SCHEMA_VERSION,
      exportedAt: 1710000020000,
      data: {
        'gtrain-tapes': ['not-a-tape'],
        'gtrain-runs': { corrupt: true },
        'gtrain-settings': ['not-an-object'],
      },
    };
    const rejected = importSaveBundle(JSON.stringify(onlyWrongShape), store, 1710000021000);
    expect(rejected.ok).toBe(false);
    expect(rejected.error).toBe('invalid_format');
    expect(rejected.skippedKeys).toEqual(['gtrain-tapes', 'gtrain-runs', 'gtrain-settings']);
    expect(store.getItem('gtrain-tapes')).toBe(originalTapes);
    expect(store.getItem('gtrain-runs')).toBe(originalRuns);

    // 2. Mixed bundle imports valid sibling keys and skips wrong-shaped keys while preserving existing data
    const mixedWrongShape = {
      app: 'last-local',
      schemaVersion: SAVE_SCHEMA_VERSION,
      exportedAt: 1710000022000,
      data: {
        'gtrain-psychlog': { adswap: { seen: 9, caught: 8, first: 1700000000000 } },
        'gtrain-tapes': ['not-a-tape'],
        'gtrain-endings': { exposed: 'not-an-object' },
      },
    };
    const partial = importSaveBundle(JSON.stringify(mixedWrongShape), store, 1710000023000);
    expect(partial.ok).toBe(true);
    expect(partial.restoredKeys).toBe(1);
    expect(partial.skippedKeys).toEqual(['gtrain-tapes', 'gtrain-endings']);
    expect(safeReadJson<Record<string, any>>('gtrain-psychlog', {}, store).adswap.caught).toBe(8);
    expect(store.getItem('gtrain-tapes')).toBe(originalTapes);
  });
});
