import { beforeEach, describe, expect, it } from 'bun:test';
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

    // Legacy courtSq_endingsArchive folded into gtrain-endings cleanly
    const endings = safeReadJson<Record<string, any>>('gtrain-endings', {}, store);
    expect(endings.civilian_extraction.count).toBe(2);

    // Second run is a clean idempotent no-op
    const second = ensureSaveCompatibility(store, 1710000005000);
    expect(second.status).toBe('up_to_date');
    expect(second.version).toBe(SAVE_SCHEMA_VERSION);
    expect(safeReadJson<Record<string, any>>('gtrain-endings', {}, store).civilian_extraction.count).toBe(2);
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

    // Add Echoes and Ride Reports, export backup, and restore into a fresh store
    store.data.set(
      'gtrain-echoes',
      JSON.stringify({ expired_transfer: { first: 1710000001000, count: 1, routeId: 'G', stopName: 'Fulton St' } })
    );
    store.data.set(
      'gtrain-ride-reports',
      JSON.stringify([{ version: 1, id: 'ride_1', completedAt: 1710000002000, routeId: 'G', endingId: 'dawn_horizon', endingTitle: 'Dawn Horizon', durationSec: 200 }])
    );

    const bundle = exportSaveBundle(store, 1710000003000);
    expect(bundle.data['gtrain-echoes']).toBeDefined();
    expect(bundle.data['gtrain-ride-reports']).toBeDefined();

    const freshStore = new MemoryStorage();
    const imported = importSaveBundle(JSON.stringify(bundle), freshStore, 1710000004000);
    expect(imported.ok).toBe(true);
    expect(safeReadJson<Record<string, any>>('gtrain-echoes', {}, freshStore).expired_transfer.count).toBe(1);
    expect(safeReadJson<any[]>('gtrain-ride-reports', [], freshStore)).toHaveLength(1);
    expect(safeReadJson<Record<string, any>>('gtrain-psychlog', {}, freshStore).adswap.caught).toBe(2);
  });
});
