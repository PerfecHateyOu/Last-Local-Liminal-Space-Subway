/**
 * Domain-specific runtime validators for persisted Last Local save payloads and
 * legacy ending archive normalization.
 *
 * Adapted from Devin's saveShapes validation and hardened for the full production
 * save schema (including Echoes, Ride Reports, settings, and recursive unsafe-key checks).
 */
import { RIDE_REPORT_ENDING_IDS } from './rideReportSchema';
import type { EndingsArchive } from './endings';

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_TIMESTAMP_MS = 8.64e15;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isFiniteNum(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isTimestamp(value: unknown): value is number {
  return isFiniteNum(value) && value >= 0 && value <= MAX_TIMESTAMP_MS;
}

function isCounter(value: unknown): value is number {
  return isFiniteNum(value) && Number.isSafeInteger(value) && value >= 0;
}

function isPositiveCount(value: unknown): value is number {
  return isCounter(value) && value > 0;
}

function isRouteId(value: unknown): value is 'G' | 'L' | '7' {
  return value === 'G' || value === 'L' || value === '7';
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isBool(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

/** Recursively checks an untrusted JSON value for prototype-pollution keys. */
export function hasUnsafeObjectKey(value: unknown, depth = 0): boolean {
  if (depth > 32 || value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => hasUnsafeObjectKey(item, depth + 1));
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (UNSAFE_KEYS.has(key)) return true;
    if (hasUnsafeObjectKey(obj[key], depth + 1)) return true;
  }
  return false;
}

/**
 * Normalizes and merges primary (`gtrain-endings`) and legacy (`courtSq_endingsArchive`)
 * ending archives into canonical `{ id, discoveredAt, count }` entries without duplicates.
 */
export function normalizeEndings(primary: unknown, legacy: unknown, now: number): EndingsArchive {
  const result: EndingsArchive = {};
  for (const id of RIDE_REPORT_ENDING_IDS) {
    const main = isRecord(primary) && Object.prototype.hasOwnProperty.call(primary, id) ? primary[id] : undefined;
    const old = isRecord(legacy) && Object.prototype.hasOwnProperty.call(legacy, id) ? legacy[id] : undefined;
    // A completed discovery requires at least one whole count. Drop invalid
    // counts, retaining a valid legacy entry when its primary copy is damaged.
    const entry = [main, old].find((v) => isRecord(v) && isFiniteNum(v.count) && v.count >= 1);
    if (!isRecord(entry) || !isFiniteNum(entry.count)) continue;
    const oldDate = isRecord(old) ? (old.discoveredAt ?? old.first) : undefined;
    const discoveredAt = entry.discoveredAt ?? entry.first;
    const normalizedCount = Math.floor(entry.count);
    result[id] = {
      id,
      discoveredAt: isTimestamp(discoveredAt) ? discoveredAt : isTimestamp(oldDate) ? oldDate : now,
      count: normalizedCount,
    };
  }
  return result;
}

function isValidArchive(value: unknown, valid: (entry: Record<string, unknown>, id: string) => boolean): boolean {
  if (!isRecord(value) || hasUnsafeObjectKey(value)) return false;
  return Object.entries(value).every(([id, entry]) => !UNSAFE_KEYS.has(id) && isRecord(entry) && valid(entry, id));
}

function isValidPhoto(value: unknown): boolean {
  return (
    isRecord(value) &&
    !hasUnsafeObjectKey(value) &&
    isString(value.id) &&
    value.id.length > 0 &&
    isTimestamp(value.timestamp) &&
    isString(value.dataUrl) &&
    (value.dataUrl === '' || /^data:image\/(jpeg|png|webp);base64,/.test(value.dataUrl)) &&
    isFiniteNum(value.carIndex) &&
    Number.isInteger(value.carIndex) &&
    value.carIndex >= 0 &&
    value.carIndex <= 2 &&
    isRouteId(value.routeId) &&
    isFiniteNum(value.segIdx) &&
    Number.isInteger(value.segIdx) &&
    value.segIdx >= -1 &&
    isString(value.stop) &&
    isBool(value.developed) &&
    isBool(value.hasAnomalyInFrustum) &&
    Array.isArray(value.framed) &&
    value.framed.every((item) => isRecord(item) && isString(item.id) && isString(item.desc)) &&
    Array.isArray(value.caught) &&
    value.caught.every(isString) &&
    isFiniteNum(value.exposureQuality) &&
    (value.source === undefined || value.source === 'story' || value.source === 'freeplay') &&
    [value.rideId, value.stationName, value.anomalyName, value.description].every(
      (v) => v === undefined || isString(v)
    )
  );
}

const NUMERIC_SETTING_KEYS = [
  'lookSensitivity',
  'gameVolume',
  'musicVolume',
  'cameraShake',
  'headBob',
  'uiTextScale',
] as const;

const BOOLEAN_SETTING_KEYS = [
  'invertY',
  'subtitleBackdrop',
  'visualAudioCues',
  'highContrast',
  'aimAssist',
  'fullscreenOnBoard',
  'startMuted',
  'showHints',
  'debugOverlay',
  'rawMouse',
  'smoothWalking',
] as const;

function isValidSettingsPayload(value: unknown): boolean {
  if (!isRecord(value) || hasUnsafeObjectKey(value)) return false;
  for (const k of NUMERIC_SETTING_KEYS) {
    if (value[k] !== undefined && !isFiniteNum(value[k])) return false;
  }
  for (const k of BOOLEAN_SETTING_KEYS) {
    if (value[k] !== undefined && !isBool(value[k])) return false;
  }
  if (value.keyBindings !== undefined) {
    if (!isRecord(value.keyBindings)) return false;
    for (const v of Object.values(value.keyBindings)) {
      if (!isString(v)) return false;
    }
  }
  return true;
}

/**
 * Validates the domain shape of any allowlisted persisted save key before importing.
 * Preserves legitimate legacy optional fields while rejecting malformed structures,
 * invalid timestamps, non-finite numbers, invalid counters, unsupported route IDs,
 * and unsafe object keys.
 */
export function isValidSavePayload(key: string, value: unknown): boolean {
  if (hasUnsafeObjectKey(value)) return false;
  switch (key) {
    case 'gtrain-settings':
      return isValidSettingsPayload(value);
    case 'gtrain-runs':
      return (
        Array.isArray(value) &&
        value.every(
          (run) =>
            isRecord(run) &&
            isTimestamp(run.date) &&
            [run.san, run.sanPct].every((v) => v === undefined || isFiniteNum(v)) &&
            [run.peak, run.trials].every((v) => v === undefined || (isFiniteNum(v) && v >= 0)) &&
            (run.acc === undefined ||
              (isRecord(run.acc) && [run.acc.correct, run.acc.miss, run.acc.fp].every(isCounter))) &&
            (run.endingId === undefined || isString(run.endingId)) &&
            (run.ending === undefined || isString(run.ending)) &&
            (run.route === undefined || isRouteId(run.route)) &&
            (run.routeId === undefined || isRouteId(run.routeId)) &&
            (run.nightmare === undefined || isBool(run.nightmare))
        )
      );
    case 'gtrain-polaroids':
      return Array.isArray(value) && value.every(isValidPhoto);
    case 'gtrain-psychlog':
      return isValidArchive(
        value,
        (v) =>
          isCounter(v.seen) &&
          isCounter(v.caught) &&
          isTimestamp(v.first) &&
          (v.routes === undefined || (Array.isArray(v.routes) && v.routes.every(isRouteId))) &&
          (v.lastStation === undefined || isString(v.lastStation))
      );
    case 'gtrain-tapes':
      return isValidArchive(value, (v) => isTimestamp(v.first) && isPositiveCount(v.count));
    case 'gtrain-echoes':
      return isValidArchive(
        value,
        (v) =>
          isTimestamp(v.first) &&
          isPositiveCount(v.count) &&
          (v.routeId === undefined || isRouteId(v.routeId)) &&
          (v.stopName === undefined || isString(v.stopName))
      );
    case 'gtrain-achievements':
      return isValidArchive(value, (v) => isTimestamp(v.unlockedAt));
    case 'gtrain-endings':
    case 'courtSq_endingsArchive':
      return isValidArchive(
        value,
        (v) =>
          isTimestamp(v.discoveredAt ?? v.first) &&
          isPositiveCount(v.count) &&
          (v.id === undefined || isString(v.id))
      );
    default:
      return false;
  }
}
