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

  // Already migrated cleanly: idempotent fast path
  if (existingMeta && existingMeta.version === SAVE_SCHEMA_VERSION && existingMeta.status === 'ready') {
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
    const legacyEndingsRaw = storage.getItem('courtSq_endingsArchive');
    if (legacyEndingsRaw) {
      const legacyParsed = JSON.parse(legacyEndingsRaw);
      if (legacyParsed && typeof legacyParsed === 'object' && !Array.isArray(legacyParsed)) {
        const rawCurrent = safeReadJson<unknown>('gtrain-endings', {}, storage);
        const currentEndings: Record<string, unknown> =
          rawCurrent && typeof rawCurrent === 'object' && !Array.isArray(rawCurrent)
            ? (rawCurrent as Record<string, unknown>)
            : {};
        const merged: Record<string, unknown> = { ...currentEndings };
        let changed = false;
        for (const [id, entry] of Object.entries(legacyParsed as Record<string, unknown>)) {
          if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
          const rec = entry as Record<string, unknown>;
          const prev = merged[id];
          if (!prev) {
            const discoveredAt =
              typeof rec.discoveredAt === 'number' && Number.isFinite(rec.discoveredAt)
                ? rec.discoveredAt
                : typeof rec.first === 'number' && Number.isFinite(rec.first)
                  ? rec.first
                  : now;
            const count =
              typeof rec.count === 'number' && Number.isFinite(rec.count) && rec.count > 0
                ? Math.floor(rec.count)
                : 1;
            merged[id] = { id, discoveredAt, count };
            changed = true;
          }
        }
        if (changed) {
          storage.setItem('gtrain-endings', JSON.stringify(merged));
        }
      }
    }
  } catch (err) {
    if (isQuotaError(err)) {
      return { status: 'quota_error', version: existingMeta?.version ?? 0, readOnly: false, corruptKeys };
    }
    // Corrupt legacy endings key already captured in corruptKeys; continue safely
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
  skippedKeys?: string[];
  error?: 'invalid_json' | 'invalid_format' | 'unsupported_version' | 'readonly' | 'quota' | 'blocked';
  message: string;
}

const ALLOWED_BACKUP_KEYS = new Set<string>(LEGACY_DATA_KEYS);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isObjectRecordMap(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  return Object.values(value).every((entry) => isPlainObject(entry));
}

function isObjectArray(value: unknown): boolean {
  return Array.isArray(value) && value.every((entry) => isPlainObject(entry));
}

function isValidBackupKeyValue(key: string, value: unknown): boolean {
  switch (key) {
    case 'gtrain-runs':
    case 'gtrain-polaroids':
      return isObjectArray(value);
    case 'gtrain-psychlog':
    case 'gtrain-tapes':
    case 'gtrain-endings':
    case 'courtSq_endingsArchive':
    case 'gtrain-achievements':
    case 'gtrain-echoes':
      return isObjectRecordMap(value);
    case 'gtrain-settings':
      return isPlainObject(value);
    default:
      return false;
  }
}

/**
 * Exports all valid persistent Last Local keys into a portable versioned JSON bundle.
 * Skips missing or corrupt keys without throwing.
 */
export function exportSaveBundle(
  storage: StorageLike | null = defaultStorage(),
  now = Date.now()
): SaveBackupBundle {
  const data: SaveBackupBundle['data'] = {};
  if (storage) {
    for (const key of LEGACY_DATA_KEYS) {
      try {
        const raw = storage.getItem(key);
        if (raw === null || raw === '') continue;
        data[key] = JSON.parse(raw);
      } catch {
        /* skip corrupt key */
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
  const skippedKeys: string[] = [];
  let droppedRideReports = 0;
  let malformedRideReportsKey = false;
  for (const [key, val] of Object.entries(bundle.data as Record<string, unknown>)) {
    if (!ALLOWED_BACKUP_KEYS.has(key) || val === undefined) continue;
    let payload: unknown = val;
    if (key === 'gtrain-ride-reports') {
      if (!Array.isArray(val)) {
        malformedRideReportsKey = true;
        skippedKeys.push(key);
        continue;
      }
      const sanitized = sanitizeRideReports(val);
      droppedRideReports = Math.max(0, val.length - sanitized.length);
      if (val.length > 0 && sanitized.length === 0) {
        malformedRideReportsKey = true;
        skippedKeys.push(key);
        continue;
      }
      payload = sanitized;
    } else if (!isValidBackupKeyValue(key, val)) {
      skippedKeys.push(key);
      continue;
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

  if (skippedKeys.length > 0 && incomingEntries.length === 0) {
    return {
      ok: false,
      restoredKeys: 0,
      ...(droppedRideReports > 0 ? { droppedRideReports } : {}),
      skippedKeys,
      error: 'invalid_format',
      message:
        malformedRideReportsKey && skippedKeys.length === 1
          ? 'Backup contains only malformed ride report data. Existing progress was not changed.'
          : 'Backup contains only malformed saved data. Existing progress was not changed.',
    };
  }

  // Snapshot current state for transactional rollback on mid-write failure
  const snapshot = new Map<string, string | null>();
  for (const key of LEGACY_DATA_KEYS) {
    try {
      snapshot.set(key, storage.getItem(key));
    } catch {
      snapshot.set(key, null);
    }
  }
  try {
    snapshot.set(SAVE_META_KEY, storage.getItem(SAVE_META_KEY));
  } catch {
    snapshot.set(SAVE_META_KEY, null);
  }

  const rollback = () => {
    for (const [k, prev] of snapshot.entries()) {
      try {
        if (prev === null) storage.removeItem(k);
        else storage.setItem(k, prev);
      } catch {
        /* best effort rollback */
      }
    }
  };

  try {
    for (const [key, serialized] of incomingEntries) {
      storage.setItem(key, serialized);
    }
    // Re-run compatibility marker so migrated metadata stays consistent
    const compat = ensureSaveCompatibility(storage, now);
    if (compat.status === 'quota_error') {
      rollback();
      return {
        ok: false,
        restoredKeys: 0,
        error: 'quota',
        message: 'Storage is full. Import cancelled and previous progress restored.',
      };
    }
    return {
      ok: true,
      restoredKeys: incomingEntries.length,
      ...(droppedRideReports > 0 ? { droppedRideReports } : {}),
      ...(skippedKeys.length > 0 ? { skippedKeys } : {}),
      message:
        droppedRideReports > 0 || malformedRideReportsKey || skippedKeys.length > 0
          ? `Imported ${incomingEntries.length} saved ${incomingEntries.length === 1 ? 'record' : 'records'} (malformed entries skipped).`
          : `Imported ${incomingEntries.length} saved ${incomingEntries.length === 1 ? 'record' : 'records'}.`,
    };
  } catch (err) {
    rollback();
    return {
      ok: false,
      restoredKeys: 0,
      error: isQuotaError(err) ? 'quota' : 'blocked',
      message: isQuotaError(err)
        ? 'Storage is full. Import cancelled and previous progress restored.'
        : 'Browser storage blocked the import. Previous progress was restored.',
    };
  }
}
