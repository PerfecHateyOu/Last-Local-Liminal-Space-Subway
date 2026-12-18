/**
 * Non-destructive, idempotent save compatibility & migration layer for LAST LOCAL.
 *
 * Design guarantees:
 * - Legacy save keys (`gtrain-psychlog`, `gtrain-runs`, `gtrain-tapes`, `gtrain-endings`,
 *   `courtSq_endingsArchive`, `gtrain-polaroids`, `gtrain-achievements`, `gtrain-settings`)
 *   remain readable and are never destructively deleted before validated replacement succeeds.
 * - Repeated migrations are strictly idempotent.
 * - Corrupt JSON never crashes or wipes unrelated keys.
 * - QuotaExceededError preserves all existing stored data intact.
 * - Unsupported future schema versions (`version > SAVE_SCHEMA_VERSION`) enter read-only safe mode
 *   so an older build can never downgrade or destroy a newer save.
 * - Interrupted migrations (`status: 'migrating'`) recover cleanly on next boot.
 */

import { sanitizeRideReports } from './rideReportSchema';
import { hasUnsafeObjectKey, isValidSavePayload, normalizeEndings } from './saveShapes';

export const SAVE_SCHEMA_VERSION = 1;
export const SAVE_META_KEY = 'gtrain-save-meta';

export const LEGACY_DATA_KEYS = [
  'gtrain-psychlog',
  'gtrain-runs',
  'gtrain-tapes',
  'gtrain-endings',
  'courtSq_endingsArchive',
  'gtrain-polaroids',
  'gtrain-achievements',
  'gtrain-echoes',
  'gtrain-ride-reports',
  'gtrain-campaign-checkpoint',
  'gtrain-passengers',
  'gtrain-eas',
  'gtrain-settings',
] as const;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SaveMetaEnvelope {
  version: number;
  status: 'migrating' | 'ready';
  migratedAt: number;
}

export type CompatibilityStatus =
  | 'up_to_date'
  | 'migrated'
  | 'recovered_interrupted'
  | 'unsupported_future_version'
  | 'quota_error'
  | 'storage_unavailable';

export interface SaveCompatibilityResult {
  status: CompatibilityStatus;
  version: number;
  readOnly: boolean;
  corruptKeys: string[];
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014
  );
}

let readOnlyMode = false;

export function isSaveReadOnly(): boolean {
  return readOnlyMode;
}

export function resetSaveManagerStateForTests(): void {
  readOnlyMode = false;
}

/**
 * Safely parse a JSON key without throwing on corrupt JSON or blocked storage.
 */
export function safeReadJson<T>(key: string, fallback: T, storage: StorageLike | null = defaultStorage()): T {
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(key);
    if (raw === null || raw === '') return fallback;
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : (parsed as T);
  } catch {
    return fallback;
  }
}

/**
 * Safely write a JSON key, respecting read-only future-version protection and quota errors.
 * Never removes the existing value if `setItem` throws.
 */
export function safeWriteJson(
  key: string,
  value: unknown,
  storage: StorageLike | null = defaultStorage()
): { ok: boolean; error?: 'readonly' | 'quota' | 'blocked' } {
  if (readOnlyMode) return { ok: false, error: 'readonly' };
  if (!storage) return { ok: false, error: 'blocked' };
  try {
    const serialized = JSON.stringify(value);
    storage.setItem(key, serialized);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: isQuotaError(err) ? 'quota' : 'blocked' };
  }
}

/**
 * Validate and migrate legacy save keys non-destructively to SAVE_SCHEMA_VERSION.
 */
export function ensureSaveCompatibility(
  storage: StorageLike | null = defaultStorage(),
  now = Date.now()
): SaveCompatibilityResult {
  if (!storage) {
    return { status: 'storage_unavailable', version: SAVE_SCHEMA_VERSION, readOnly: false, corruptKeys: [] };
  }

  let existingMeta: SaveMetaEnvelope | null = null;
  let metaCorrupt = false;
  try {
    const rawMeta = storage.getItem(SAVE_META_KEY);
    if (rawMeta) {
      const parsed = JSON.parse(rawMeta);
      if (parsed && typeof parsed === 'object' && typeof parsed.version === 'number') {
        existingMeta = parsed as SaveMetaEnvelope;
      } else {
        metaCorrupt = true;
      }
    }
  } catch {
    metaCorrupt = true;
  }

  // Protect newer schema saves from ever being downgraded or overwritten
  if (existingMeta && existingMeta.version > SAVE_SCHEMA_VERSION) {
    readOnlyMode = true;
    return {
      status: 'unsupported_future_version',
      version: existingMeta.version,
      readOnly: true,
      corruptKeys: [],
    };
  }

  readOnlyMode = false;

  const repairEndings = () => {
    const primary = safeReadJson<unknown>('gtrain-endings', null, storage);
    const legacy = safeReadJson<unknown>('courtSq_endingsArchive', null, storage);
    const endings = normalizeEndings(primary, legacy, now);
    const stored =
      primary && typeof primary === 'object' && !Array.isArray(primary)
        ? (primary as Record<string, unknown>)
        : null;

    if (Object.keys(endings).length > 0) {
      const next = endingsForStorage(stored, endings);
      const merged = JSON.stringify(next);
      if (JSON.stringify(primary) !== merged) {
        storage.setItem('gtrain-endings', merged);
      }
    }
  };

  // Already migrated cleanly: idempotent fast path (also repairs legacy `{ first, count }` shapes
  // written by pre-fix schema-v1 migrations without disturbing healthy sibling keys).
  if (existingMeta && existingMeta.version === SAVE_SCHEMA_VERSION && existingMeta.status === 'ready') {
    try {
      repairEndings();
    } catch (err) {
      return {
        status: isQuotaError(err) ? 'quota_error' : 'storage_unavailable',
        version: SAVE_SCHEMA_VERSION,
        readOnly: false,
        corruptKeys: [],
      };
    }
    return { status: 'up_to_date', version: SAVE_SCHEMA_VERSION, readOnly: false, corruptKeys: [] };
  }

  const wasInterrupted = Boolean(existingMeta && existingMeta.status === 'migrating');
  const corruptKeys: string[] = [];
  if (metaCorrupt) corruptKeys.push(SAVE_META_KEY);

  // Audit all legacy keys in memory without mutating or deleting anything yet
  for (const key of LEGACY_DATA_KEYS) {
    try {
      const raw = storage.getItem(key);
      if (raw !== null && raw !== '') {
        JSON.parse(raw);
      }
    } catch {
      corruptKeys.push(key);
    }
  }

  // Mark migration in progress so interrupted writes can be detected & safely resumed
  const inProgressMeta: SaveMetaEnvelope = {
    version: SAVE_SCHEMA_VERSION,
    status: 'migrating',
    migratedAt: now,
  };
  try {
    storage.setItem(SAVE_META_KEY, JSON.stringify(inProgressMeta));
  } catch (err) {
    return {
      status: isQuotaError(err) ? 'quota_error' : 'storage_unavailable',
      version: existingMeta?.version ?? 0,
      readOnly: false,
      corruptKeys,
    };
  }

  // Non-destructively fold legacy courtSq_endingsArchive into gtrain-endings using canonical EndingArchiveEntry shape
  try {
    repairEndings();
  } catch (err) {
    return {
      status: isQuotaError(err) ? 'quota_error' : 'storage_unavailable',
      version: existingMeta?.version ?? 0,
      readOnly: false,
      corruptKeys,
    };
  }

  // Finalize ready marker (legacy keys remain readable and intact for backward compatibility)
  const readyMeta: SaveMetaEnvelope = {
    version: SAVE_SCHEMA_VERSION,
    status: 'ready',
    migratedAt: now,
  };
  try {
    storage.setItem(SAVE_META_KEY, JSON.stringify(readyMeta));
  } catch (err) {
    return {
      status: isQuotaError(err) ? 'quota_error' : 'storage_unavailable',
      version: existingMeta?.version ?? 0,
      readOnly: false,
      corruptKeys,
    };
  }

  return {
    status: wasInterrupted ? 'recovered_interrupted' : 'migrated',
    version: SAVE_SCHEMA_VERSION,
    readOnly: false,
    corruptKeys,
  };
}

export interface SaveBackupBundle {
  app: 'last-local';
  schemaVersion: number;
  exportedAt: number;
  data: Partial<Record<(typeof LEGACY_DATA_KEYS)[number], unknown>>;
}

export interface SaveImportResult {
  ok: boolean;
  restoredKeys: number;
  droppedRideReports?: number;
  /** True only when post-failure rollback was verified key-by-key against the pre-import snapshot. */
  rollbackVerified?: boolean;
  /** Keys whose post-failure storage values did not match the pre-import snapshot. */
  rollbackFailedKeys?: string[];
  error?: 'invalid_json' | 'invalid_format' | 'unsupported_version' | 'readonly' | 'quota' | 'blocked';
  message: string;
}

const ALLOWED_BACKUP_KEYS = new Set<string>(LEGACY_DATA_KEYS);

/**
 * Exports all valid persistent Last Local keys into a portable versioned JSON bundle.
 * Normalizes ending archives so repaired legacy records always round-trip cleanly through import.
 * Skips missing or corrupt keys without throwing.
 */
export function exportSaveBundle(
  storage: StorageLike | null = defaultStorage(),
  now = Date.now()
): SaveBackupBundle {
  const data: SaveBackupBundle['data'] = {};
  if (storage) {
    let rawEndings: unknown = undefined;
    let rawLegacyEndings: unknown = undefined;
    for (const key of LEGACY_DATA_KEYS) {
      try {
        const raw = storage.getItem(key);
        if (raw === null || raw === '') continue;
        const parsed = JSON.parse(raw);
        if (key === 'gtrain-endings') {
          rawEndings = parsed;
        } else if (key === 'courtSq_endingsArchive') {
          rawLegacyEndings = parsed;
        } else {
          data[key] = parsed;
        }
      } catch {
        /* skip corrupt key */
      }
    }
    if (rawEndings !== undefined || rawLegacyEndings !== undefined) {
      const normalizedPrimary = normalizeEndings(rawEndings, rawLegacyEndings, now);
      if (Object.keys(normalizedPrimary).length > 0) {
        data['gtrain-endings'] = normalizedPrimary;
      } else if (rawEndings !== undefined && isValidSavePayload('gtrain-endings', rawEndings)) {
        data['gtrain-endings'] = rawEndings;
      }
      if (rawLegacyEndings !== undefined) {
        const normalizedLegacy = normalizeEndings(rawLegacyEndings, null, now);
        if (Object.keys(normalizedLegacy).length > 0) {
          data['courtSq_endingsArchive'] = normalizedLegacy;
        }
      }
    }
  }
  return {
    app: 'last-local',
    schemaVersion: SAVE_SCHEMA_VERSION,
    exportedAt: now,
    data,
  };
}

/**
 * Validates and imports a Last Local JSON backup bundle transactionally.
 * - Rejects malformed JSON, non-Last-Local payloads, or future schema versions before any write.
 * - Refuses writes in read-only future-version safe mode.
 * - Rolls back every modified key to its pre-import snapshot if QuotaExceededError occurs mid-write.
 */
export function importSaveBundle(
  jsonText: string,
  storage: StorageLike | null = defaultStorage(),
  now = Date.now()
): SaveImportResult {
  if (readOnlyMode) {
    return {
      ok: false,
      restoredKeys: 0,
      error: 'readonly',
      message: 'Save storage is in read-only safe mode for a newer schema version.',
    };
  }
  if (!storage) {
    return {
      ok: false,
      restoredKeys: 0,
      error: 'blocked',
      message: 'Browser storage is unavailable on this device.',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return {
      ok: false,
      restoredKeys: 0,
      error: 'invalid_json',
      message: 'That file is not valid JSON. Existing progress was not changed.',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      restoredKeys: 0,
      error: 'invalid_format',
      message: 'Not a recognized Last Local backup file.',
    };
  }

  const bundle = parsed as Record<string, unknown>;
  if (
    hasUnsafeObjectKey(bundle.data) ||
    bundle.app !== 'last-local' ||
    typeof bundle.schemaVersion !== 'number' ||
    !Number.isInteger(bundle.schemaVersion) ||
    bundle.schemaVersion < 1 ||
    !bundle.data ||
    typeof bundle.data !== 'object' ||
    Array.isArray(bundle.data)
  ) {
    return {
      ok: false,
      restoredKeys: 0,
      error: 'invalid_format',
      message: 'Backup file is missing required Last Local header fields.',
    };
  }

  if (bundle.schemaVersion > SAVE_SCHEMA_VERSION) {
    return {
      ok: false,
      restoredKeys: 0,
      error: 'unsupported_version',
      message: `Backup was created by a newer version (schema v${bundle.schemaVersion}). Existing progress was not changed.`,
    };
  }

  const incomingEntries: Array<[string, string]> = [];
  let droppedRideReports = 0;
  let malformedRideReportsKey = false;
  for (const [key, val] of Object.entries(bundle.data as Record<string, unknown>)) {
    if (!ALLOWED_BACKUP_KEYS.has(key) || val === undefined) continue;
    let payload: unknown = val;
    if (key === 'gtrain-ride-reports') {
      if (!Array.isArray(val)) {
        malformedRideReportsKey = true;
        continue;
      }
      const sanitized = sanitizeRideReports(val);
      droppedRideReports = Math.max(0, val.length - sanitized.length);
      if (val.length > 0 && sanitized.length === 0) {
        malformedRideReportsKey = true;
        continue;
      }
      payload = sanitized;
    } else if (!isValidSavePayload(key, val)) {
      return {
        ok: false,
        restoredKeys: 0,
        error: 'invalid_format',
        message: `Backup contains malformed data for ${key}. Existing progress was not changed.`,
      };
    }
    try {
      incomingEntries.push([key, JSON.stringify(payload)]);
    } catch {
      return {
        ok: false,
        restoredKeys: 0,
        error: 'invalid_format',
        message: 'Backup contains unserializable data. Existing progress was not changed.',
      };
    }
  }

  if (malformedRideReportsKey && incomingEntries.length === 0) {
    return {
      ok: false,
      restoredKeys: 0,
      droppedRideReports,
      error: 'invalid_format',
      message: 'Backup contains only malformed ride report data. Existing progress was not changed.',
    };
  }

  // Snapshot current state for transactional rollback on mid-write failure
  const snapshot = new Map<string, string | null>();
  try {
    for (const key of LEGACY_DATA_KEYS) {
      snapshot.set(key, storage.getItem(key));
    }
    snapshot.set(SAVE_META_KEY, storage.getItem(SAVE_META_KEY));
  } catch {
    return {
      ok: false,
      restoredKeys: 0,
      error: 'blocked',
      message: 'Browser storage could not be read. Existing progress was not changed.',
    };
  }

  const existingMeta = safeReadJson<SaveMetaEnvelope | null>(SAVE_META_KEY, null, storage);
  if (existingMeta && typeof existingMeta.version === 'number' && existingMeta.version > SAVE_SCHEMA_VERSION) {
    readOnlyMode = true;
    return {
      ok: false,
      restoredKeys: 0,
      error: 'readonly',
      message: 'Save storage is in read-only safe mode for a newer schema version.',
    };
  }

  /**
   * Space-freeing, verified rollback against the pre-import snapshot:
   * 1. Remove newly introduced keys (`prev === null`) first so they immediately release quota.
   * 2. Remove any overwritten key whose current payload is larger than its original snapshot value.
   * 3. Restore original values; if a restore hits QuotaExceededError, remove any remaining dirty
   *    keys to reclaim maximum space before retrying the un-restored keys.
   * 4. Read back every snapshotted key and verify exact equality against the snapshot.
   * Never silently claims restoration succeeded unless every key is verified.
   */
  const rollbackAndVerify = (): { verified: boolean; failedKeys: string[] } => {
    const safeGet = (k: string): { ok: boolean; value: string | null } => {
      try {
        return { ok: true, value: storage.getItem(k) };
      } catch {
        return { ok: false, value: null };
      }
    };

    // Phase 1: remove newly introduced keys (prev === null) to free quota immediately
    for (const [k, prev] of snapshot.entries()) {
      if (prev !== null) continue;
      const cur = safeGet(k);
      if (!cur.ok || cur.value !== null) {
        try {
          storage.removeItem(k);
        } catch {
          /* recorded during verification phase */
        }
      }
    }

    // Phase 2: remove overwritten keys whose incoming value grew larger than the original snapshot
    for (const [k, prev] of snapshot.entries()) {
      if (prev === null) continue;
      const cur = safeGet(k);
      if (cur.ok && cur.value !== null && cur.value !== prev && cur.value.length > prev.length) {
        try {
          storage.removeItem(k);
        } catch {
          /* recorded during verification phase */
        }
      }
    }

    // Phase 3: restore original values; on quota pressure, clear remaining dirty keys and retry once
    const restoreOriginalPass = (): { hitQuota: boolean } => {
      let hitQuota = false;
      for (const [k, prev] of snapshot.entries()) {
        if (prev === null) continue;
        const cur = safeGet(k);
        if (cur.ok && cur.value === prev) continue;
        try {
          storage.setItem(k, prev);
        } catch (err) {
          if (isQuotaError(err)) hitQuota = true;
        }
      }
      return { hitQuota };
    };

    const firstPass = restoreOriginalPass();
    if (firstPass.hitQuota) {
      // Reclaim space from any remaining modified keys (e.g. same-size/smaller incoming values)
      for (const [k, prev] of snapshot.entries()) {
        if (prev === null) continue;
        const cur = safeGet(k);
        if (cur.ok && cur.value !== null && cur.value !== prev) {
          try {
            storage.removeItem(k);
          } catch {
            /* recorded during verification phase */
          }
        }
      }
      restoreOriginalPass();
    }

    // Phase 4: verify resulting storage state against snapshot for every affected key
    const failedKeys: string[] = [];
    for (const [k, prev] of snapshot.entries()) {
      const cur = safeGet(k);
      if (!cur.ok || cur.value !== prev) {
        failedKeys.push(k);
      }
    }
    return { verified: failedKeys.length === 0, failedKeys };
  };

  const buildRollbackFailureResult = (full: boolean): SaveImportResult => {
    const rb = rollbackAndVerify();
    if (rb.verified) {
      return {
        ok: false,
        restoredKeys: 0,
        rollbackVerified: true,
        error: full ? 'quota' : 'blocked',
        message: full
          ? 'Storage is full. Import cancelled and previous progress was verified restored.'
          : 'Browser storage blocked the import. Previous progress was verified restored.',
      };
    }
    return {
      ok: false,
      restoredKeys: 0,
      rollbackVerified: false,
      rollbackFailedKeys: rb.failedKeys,
      error: full ? 'quota' : 'blocked',
      message: full
        ? 'Storage is full and automatic rollback could not verify full restoration of previous data. Free browser storage and re-import a backup.'
        : 'Browser storage blocked the import and automatic rollback could not verify full restoration of previous data. Please re-import a backup once storage is available.',
    };
  };

  try {
    for (const [key, serialized] of incomingEntries) {
      storage.setItem(key, serialized);
    }
    // Re-run compatibility marker so migrated metadata stays consistent
    const compat = ensureSaveCompatibility(storage, now);
    if (compat.status === 'quota_error' || compat.status === 'storage_unavailable') {
      return buildRollbackFailureResult(compat.status === 'quota_error');
    }
    return {
      ok: true,
      restoredKeys: incomingEntries.length,
      ...(droppedRideReports > 0 ? { droppedRideReports } : {}),
      message:
        droppedRideReports > 0 || malformedRideReportsKey
          ? `Imported ${incomingEntries.length} saved ${incomingEntries.length === 1 ? 'record' : 'records'} (malformed ride report entries skipped).`
          : `Imported ${incomingEntries.length} saved ${incomingEntries.length === 1 ? 'record' : 'records'}.`,
    };
  } catch (err) {
    return buildRollbackFailureResult(isQuotaError(err));
  }
}

// A legacy fallback is readable progress, but must not replace a damaged primary
// record. Only earning that specific ending can replace it with a new discovery.
export function endingsForStorage(
  primary: unknown,
  archive: ReturnType<typeof normalizeEndings>,
  earned?: string
) {
  const next: Record<string, unknown> = {};
  const valid = normalizeEndings(primary, null, 0);
  if (primary && typeof primary === 'object' && !Array.isArray(primary)) {
    for (const [key, value] of Object.entries(primary)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      next[key] = value;
    }
  }
  for (const [key, value] of Object.entries(archive)) {
    if (key === earned || !Object.hasOwn(next, key) || Object.hasOwn(valid, key)) {
      next[key] = value;
    }
  }
  return next;
}
