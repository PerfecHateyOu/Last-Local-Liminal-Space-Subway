import { describe, expect, test } from 'bun:test';
import {
  SAVE_META_KEY,
  SAVE_SCHEMA_VERSION,
  ensureSaveCompatibility,
  exportSaveBundle,
  importSaveBundle,
  isSaveReadOnly,
  resetSaveManagerStateForTests,
  type StorageLike,
} from '../../src/game/saveManager';
import { recordEndingToArchive } from '../../src/game/endings';
import { unlockAchievement } from '../../src/game/achievements';
import { settings } from '../../src/settings';

function createMemoryStorage(initial: Record<string, string> = {}, failSetAfter?: number): StorageLike & {
  dump: () => Record<string, string>;
} {
  const map = new Map<string, string>(Object.entries(initial));
  let writes = 0;
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      writes++;
      if (failSetAfter !== undefined && writes > failSetAfter) {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

describe('Checkpoint E1 — Save Migration & Reliability Hardening', () => {
  test('exportSaveBundle -> importSaveBundle round-trips all valid stores and drops unknown injected keys', () => {
    resetSaveManagerStateForTests();
    const source = createMemoryStorage({
      'gtrain-runs': JSON.stringify([{ date: 1000, ending: 'court_sq', route: 'G' }]),
      'gtrain-endings': JSON.stringify({ court_sq: { id: 'court_sq', discoveredAt: 1000, count: 2 } }),
      'gtrain-tapes': JSON.stringify({ tape_1: { first: 1000, count: 1 } }),
      'gtrain-achievements': JSON.stringify({ first_anomaly: { unlockedAt: 1000 } }),
      'gtrain-settings': JSON.stringify({ lookSensitivity: 1.35, visualAudioCues: true }),
      'gtrain-psychlog': '{corrupt json ignored on export',
    });

    const bundle = exportSaveBundle(source, 5555);
    expect(bundle.app).toBe('last-local');
    expect(bundle.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(bundle.data['gtrain-runs']).toBeDefined();
    expect(bundle.data['gtrain-psychlog']).toBeUndefined();

    // Inject an arbitrary untrusted key to verify allow-list filtering
    const payload = JSON.stringify({
      ...bundle,
      data: { ...bundle.data, __malicious_key__: 'nope' },
    });

    const target = createMemoryStorage();
    const res = importSaveBundle(payload, target, 6666);
    expect(res.ok).toBe(true);
    expect(res.restoredKeys).toBe(5);
    expect(target.getItem('__malicious_key__')).toBeNull();
    expect(JSON.parse(target.getItem('gtrain-endings')!)).toEqual({
      court_sq: { id: 'court_sq', discoveredAt: 1000, count: 2 },
    });
    expect(JSON.parse(target.getItem(SAVE_META_KEY)!).status).toBe('ready');
  });

  test('rejects malformed JSON, wrong format, and future schema versions without mutating existing saves', () => {
    resetSaveManagerStateForTests();
    const initial = { 'gtrain-runs': JSON.stringify([{ date: 42 }]) };
    const store = createMemoryStorage(initial);

    const badJson = importSaveBundle('{not valid json', store);
    expect(badJson.ok).toBe(false);
    expect(badJson.error).toBe('invalid_json');
    expect(store.dump()).toEqual(initial);

    const wrongApp = importSaveBundle(JSON.stringify({ app: 'other-game', schemaVersion: 1, data: {} }), store);
    expect(wrongApp.ok).toBe(false);
    expect(wrongApp.error).toBe('invalid_format');
    expect(store.dump()).toEqual(initial);

    const futureVer = importSaveBundle(
      JSON.stringify({
        app: 'last-local',
        schemaVersion: SAVE_SCHEMA_VERSION + 3,
        exportedAt: 9999,
        data: { 'gtrain-runs': [] },
      }),
      store
    );
    expect(futureVer.ok).toBe(false);
    expect(futureVer.error).toBe('unsupported_version');
    expect(store.dump()).toEqual(initial);
  });

  test('atomically rolls back all keys when QuotaExceededError occurs mid-import', () => {
    resetSaveManagerStateForTests();
    const originalRuns = JSON.stringify([{ date: 777 }]);
    const originalEndings = JSON.stringify({ court_sq: { id: 'court_sq', discoveredAt: 777, count: 1 } });

    // Fail on the 2nd setItem call, then allow rollback writes
    const map = new Map<string, string>([
      ['gtrain-runs', originalRuns],
      ['gtrain-endings', originalEndings],
    ]);
    let writes = 0;
    let quotaArmed = true;
    const flakyStorage: StorageLike = {
      getItem: (k) => (map.has(k) ? map.get(k)! : null),
      setItem: (k, v) => {
        writes++;
        if (quotaArmed && writes === 2) {
          quotaArmed = false;
          const err = new Error('QuotaExceededError');
          err.name = 'QuotaExceededError';
          throw err;
        }
        map.set(k, v);
      },
      removeItem: (k) => {
        map.delete(k);
      },
    };

    const incoming = JSON.stringify({
      app: 'last-local',
      schemaVersion: SAVE_SCHEMA_VERSION,
      exportedAt: 1234,
      data: {
        'gtrain-runs': [{ date: 999 }],
        'gtrain-endings': { nowhere: { id: 'nowhere', discoveredAt: 999, count: 1 } },
        'gtrain-tapes': { t1: { first: 999, count: 1 } },
      },
    });

    const res = importSaveBundle(incoming, flakyStorage);
    expect(res.ok).toBe(false);
    expect(res.error).toBe('quota');
    // Both pre-existing keys restored intact and newly staged key absent
    expect(map.get('gtrain-runs')).toBe(originalRuns);
    expect(map.get('gtrain-endings')).toBe(originalEndings);
    expect(map.has('gtrain-tapes')).toBe(false);
  });

  test('read-only future-version safe mode blocks writes across stores without throwing', () => {
    const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
    const mem = createMemoryStorage({
      [SAVE_META_KEY]: JSON.stringify({ version: SAVE_SCHEMA_VERSION + 5, status: 'ready', migratedAt: 1 }),
      'gtrain-endings': JSON.stringify({ court_sq: { id: 'court_sq', discoveredAt: 1, count: 1 } }),
      'gtrain-achievements': JSON.stringify({}),
    });
    (globalThis as { localStorage?: unknown }).localStorage = mem;

    try {
      const compat = ensureSaveCompatibility(mem);
      expect(compat.status).toBe('unsupported_future_version');
      expect(isSaveReadOnly()).toBe(true);

      // Backup import blocked
      const imp = importSaveBundle(
        JSON.stringify({ app: 'last-local', schemaVersion: 1, exportedAt: 1, data: { 'gtrain-runs': [] } }),
        mem
      );
      expect(imp.ok).toBe(false);
      expect(imp.error).toBe('readonly');

      // Achievement & ending writes blocked without throwing or mutating underlying storage
      expect(unlockAchievement('first_anomaly')).toBe(false);
      expect(JSON.parse(mem.getItem('gtrain-achievements')!)).toEqual({});

      recordEndingToArchive('court_sq');
      expect(JSON.parse(mem.getItem('gtrain-endings')!).court_sq.count).toBe(1);

      // Erase progress is also a safe no-op in read-only mode
      settings.eraseProgress();
      expect(mem.getItem('gtrain-endings')).not.toBeNull();
    } finally {
      resetSaveManagerStateForTests();
      if (prevStorage === undefined) {
        delete (globalThis as { localStorage?: Storage }).localStorage;
      } else {
        (globalThis as { localStorage?: Storage }).localStorage = prevStorage;
      }
    }
  });
});
