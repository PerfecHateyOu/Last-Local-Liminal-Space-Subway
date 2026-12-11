/**
 * Runtime schema validation & sanitization for persisted and imported RideReport records.
 *
 * Kept free of runtime imports from saveManager / gameState so both `rideReports.ts`
 * and `saveManager.ts` share a single authoritative validator with no circular imports.
 */
import type {
  RideAnomalyItem,
  RideDecisionKind,
  RideDecisionRecord,
  RideReport,
  RideReportNotebook,
  RideReportPrintEntry,
  RideReportTapeEntry,
  RideTimelineEvent,
  RideTimelineKind,
  RideTimelineTone,
} from './rideReports';
import type { EndingId } from './endings';
import type { StopAnomalyRecord, StopLogRecord, TrialRecord } from '../types';

export const RIDE_REPORT_SCHEMA_VERSION = 1 as const;
export const MAX_RIDE_REPORTS = 20;

export const RIDE_REPORT_ENDING_IDS: readonly EndingId[] = [
  'secret_mask',
  'eternal_commute',
  'signal_archivist',
  'skyward_void',
  'dawn_horizon',
  'exposed',
  'collapse',
  'civilian_extraction',
];

const VALID_ENDING_IDS = new Set<string>(RIDE_REPORT_ENDING_IDS);
const VALID_ROUTE_IDS = new Set<string>(['G', 'L', '7']);
const VALID_CAR_LABELS = new Set<string>(['Car A', 'Car B', 'Car C']);
const VALID_ANOMALY_VIA = new Set<string>(['flag', 'photo', 'both']);
const VALID_DECISION_KINDS = new Set<RideDecisionKind>([
  'intro',
  'mask',
  'doors',
  'restraint',
  'trial',
  'exit',
]);
const VALID_TIMELINE_KINDS = new Set<RideTimelineKind>([
  'departure',
  'stop',
  'anomaly',
  'decision',
  'suspicion',
  'restraint',
  'trial',
  'evidence',
  'echo',
  'ending',
]);
const VALID_TIMELINE_TONES = new Set<RideTimelineTone>(['good', 'warn', 'bad', 'neutral']);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function isString(v: unknown): v is string {
  return typeof v === 'string';
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0;
}

function isBool(v: unknown): v is boolean {
  return typeof v === 'boolean';
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isNonNegativeFinite(v: unknown): v is number {
  return isFiniteNumber(v) && v >= 0;
}

function isValidAnomalyVia(v: unknown): v is 'flag' | 'photo' | 'both' | undefined {
  return v === undefined || (isString(v) && VALID_ANOMALY_VIA.has(v));
}

function isOptionalEncounter(v: unknown): boolean {
  return v === undefined || (typeof v === "number" && Number.isSafeInteger(v) && v >= 0);
}

function isOptionalRouteId(v: unknown): boolean {
  return v === undefined || (isString(v) && VALID_ROUTE_IDS.has(v));
}

function isOptionalString(v: unknown): boolean {
  return v === undefined || isString(v);
}

function isValidRideAnomalyItem(raw: unknown): raw is RideAnomalyItem {
  if (!isPlainObject(raw)) return false;
  return (
    isOptionalEncounter(raw.encounter) &&
    isString(raw.id) &&
    isString(raw.title) &&
    isString(raw.stop) &&
    isOptionalRouteId(raw.routeId) &&
    isOptionalString(raw.stationName) &&
    isString(raw.desc) &&
    isValidAnomalyVia(raw.via)
  );
}

function isValidDecisionRecord(raw: unknown): raw is RideDecisionRecord {
  if (!isPlainObject(raw)) return false;
  return (
    isString(raw.kind) &&
    VALID_DECISION_KINDS.has(raw.kind as RideDecisionKind) &&
    isString(raw.stop) &&
    isString(raw.prompt) &&
    isString(raw.choice) &&
    isString(raw.outcome) &&
    (raw.correct === undefined || isBool(raw.correct)) &&
    isNonNegativeFinite(raw.t) &&
    isFiniteNumber(raw.seq)
  );
}

function isValidTrialRecord(raw: unknown): raw is TrialRecord {
  if (!isPlainObject(raw)) return false;
  return isFiniteNumber(raw.stop) && isFiniteNumber(raw.depth) && isBool(raw.clean);
}

function isValidEchoRecord(raw: unknown): boolean {
  if (!isPlainObject(raw)) return false;
  return (
    isOptionalEncounter(raw.encounter) &&
    isString(raw.id) &&
    isString(raw.title) &&
    isString(raw.carLabel) &&
    VALID_CAR_LABELS.has(raw.carLabel) &&
    isString(raw.stop) &&
    isOptionalRouteId(raw.routeId) &&
    isOptionalString(raw.stationName) &&
    isNonNegativeFinite(raw.t)
  );
}

function isValidStopAnomalyRecord(raw: unknown): raw is StopAnomalyRecord {
  if (!isPlainObject(raw)) return false;
  return (
    isString(raw.id) &&
    isString(raw.desc) &&
    isBool(raw.hit) &&
    isValidAnomalyVia(raw.via)
  );
}

function isValidStopLogRecord(raw: unknown): raw is StopLogRecord {
  if (!isPlainObject(raw)) return false;
  return (
    isOptionalEncounter(raw.encounter) &&
    isFiniteNumber(raw.stop) &&
    isBool(raw.b) &&
    isString(raw.name) &&
    isOptionalRouteId(raw.routeId) &&
    (raw.type === undefined || isString(raw.type)) &&
    (raw.tick === undefined || raw.tick === null || raw.tick === 'doors' || raw.tick === 'flicker') &&
    (raw.mislead === undefined || isBool(raw.mislead)) &&
    (raw.bait === undefined || isBool(raw.bait)) &&
    (raw.paLie === undefined || isBool(raw.paLie)) &&
    (raw.doors === undefined || raw.doors === null || raw.doors === 'stay' || raw.doors === 'off') &&
    (raw.correct === undefined || isBool(raw.correct)) &&
    Array.isArray(raw.anoms) &&
    raw.anoms.every(isValidStopAnomalyRecord) &&
    Array.isArray(raw.fps) &&
    raw.fps.every(isString) &&
    (raw.san === undefined || isFiniteNumber(raw.san)) &&
    (raw.lo === undefined || isFiniteNumber(raw.lo)) &&
    (raw.hi === undefined || isFiniteNumber(raw.hi))
  );
}

function isValidTimelineEvent(raw: unknown): raw is RideTimelineEvent {
  if (!isPlainObject(raw)) return false;
  return (
    isString(raw.kind) &&
    VALID_TIMELINE_KINDS.has(raw.kind as RideTimelineKind) &&
    isNonNegativeFinite(raw.t) &&
    isFiniteNumber(raw.seq) &&
    isString(raw.stop) &&
    isString(raw.title) &&
    isString(raw.detail) &&
    isString(raw.tone) &&
    VALID_TIMELINE_TONES.has(raw.tone as RideTimelineTone)
  );
}

function isValidNotebookPrintEntry(raw: unknown): raw is RideReportPrintEntry {
  if (!isPlainObject(raw)) return false;
  return (
    isOptionalEncounter(raw.encounter) &&
    isNonEmptyString(raw.id) &&
    isString(raw.routeId) &&
    VALID_ROUTE_IDS.has(raw.routeId) &&
    isString(raw.stop) &&
    isOptionalString(raw.stationName) &&
    isFiniteNumber(raw.carIndex) &&
    Number.isInteger(raw.carIndex) &&
    raw.carIndex >= 0 &&
    raw.carIndex <= 2 &&
    isOptionalString(raw.anomalyName) &&
    isOptionalString(raw.description) &&
    Array.isArray(raw.caught) &&
    raw.caught.every(isString) &&
    isBool(raw.hasAnomalyInFrustum)
  );
}

function isValidNotebookTapeEntry(raw: unknown): raw is RideReportTapeEntry {
  if (!isPlainObject(raw)) return false;
  return (
    isOptionalEncounter(raw.encounter) &&
    isNonEmptyString(raw.signalId) &&
    isString(raw.title) &&
    isString(raw.routeId) &&
    VALID_ROUTE_IDS.has(raw.routeId) &&
    isString(raw.stop) &&
    isOptionalString(raw.stationName) &&
    isString(raw.freq) &&
    isString(raw.transcript) &&
    isNonNegativeFinite(raw.gt)
  );
}

function isValidRideReportNotebook(raw: unknown): raw is RideReportNotebook {
  if (!isPlainObject(raw)) return false;
  return (
    (raw.routes === undefined || (Array.isArray(raw.routes) && raw.routes.every((r: unknown) => isString(r) && VALID_ROUTE_IDS.has(r)))) &&
    Array.isArray(raw.prints) &&
    raw.prints.every(isValidNotebookPrintEntry) &&
    Array.isArray(raw.tapes) &&
    raw.tapes.every(isValidNotebookTapeEntry)
  );
}

/**
 * Runtime schema validator for a single `RideReport` (schema version 1).
 * Rejects missing/mismatched versions, missing nested objects or required arrays,
 * non-finite numbers (NaN / Infinity), invalid enum values, and malformed array items
 * so untrusted localStorage or imported backup payloads can never crash Case Files or ReportScreen.
 */
export function isValidRideReport(raw: unknown): raw is RideReport {
  if (!isPlainObject(raw)) return false;
  if (raw.version !== RIDE_REPORT_SCHEMA_VERSION) return false;

  // Top-level scalar fields
  if (
    !isNonEmptyString(raw.id) ||
    !isNonNegativeFinite(raw.completedAt) ||
    !isString(raw.routeId) ||
    !VALID_ROUTE_IDS.has(raw.routeId) ||
    !isString(raw.routeName) ||
    !isString(raw.origin) ||
    !isString(raw.terminus) ||
    !isNonNegativeFinite(raw.durationSec) ||
    !isString(raw.endingId) ||
    !VALID_ENDING_IDS.has(raw.endingId) ||
    !isString(raw.endingBadge) ||
    !isString(raw.endingTitle) ||
    !isString(raw.endingSummary) ||
    !isBool(raw.nightmare) ||
    !isBool(raw.filed)
  ) {
    return false;
  }

  // Nested sanity summary
  if (!isPlainObject(raw.sanity)) return false;
  const sanity = raw.sanity;
  if (
    !isFiniteNumber(sanity.start) ||
    !isFiniteNumber(sanity.final) ||
    !isFiniteNumber(sanity.min) ||
    !isFiniteNumber(sanity.max) ||
    !isFiniteNumber(sanity.retainedPct) ||
    !Array.isArray(sanity.band) ||
    sanity.band.length !== 2 ||
    !isFiniteNumber(sanity.band[0]) ||
    !isFiniteNumber(sanity.band[1]) ||
    !Array.isArray(sanity.progression) ||
    !sanity.progression.every(
      (p) =>
        isPlainObject(p) &&
        isFiniteNumber(p.stop) &&
        isFiniteNumber(p.san) &&
        isFiniteNumber(p.lo) &&
        isFiniteNumber(p.hi)
    )
  ) {
    return false;
  }

  // Nested suspicion summary
  if (!isPlainObject(raw.suspicion)) return false;
  const suspicion = raw.suspicion;
  if (
    !isNonNegativeFinite(suspicion.final) ||
    !isNonNegativeFinite(suspicion.peak) ||
    !isNonNegativeFinite(suspicion.interventions) ||
    !Array.isArray(suspicion.events) ||
    !suspicion.events.every(
      (ev) =>
        isPlainObject(ev) &&
        isFiniteNumber(ev.stop) &&
        isFiniteNumber(ev.delta) &&
        isString(ev.reason) &&
        isNonNegativeFinite(ev.t)
    )
  ) {
    return false;
  }

  // Nested anomalies summary
  if (!isPlainObject(raw.anomalies)) return false;
  const anomalies = raw.anomalies;
  if (
    !isNonNegativeFinite(anomalies.caught) ||
    !isNonNegativeFinite(anomalies.missed) ||
    !isNonNegativeFinite(anomalies.falseFlags) ||
    !Array.isArray(anomalies.detected) ||
    !anomalies.detected.every(isValidRideAnomalyItem) ||
    !Array.isArray(anomalies.missedList) ||
    !anomalies.missedList.every(isValidRideAnomalyItem)
  ) {
    return false;
  }

  // Nested restraint summary
  if (!isPlainObject(raw.restraint)) return false;
  if (
    !isBool(raw.restraint.attempted) ||
    !isBool(raw.restraint.held) ||
    !isString(raw.restraint.reason)
  ) {
    return false;
  }

  // Nested evidence summary
  if (!isPlainObject(raw.evidence)) return false;
  const evidence = raw.evidence;
  if (
    !isNonNegativeFinite(evidence.polaroidsTaken) ||
    !isNonNegativeFinite(evidence.polaroidsWithAnomaly) ||
    !isNonNegativeFinite(evidence.evpTapesRecorded) ||
    !Array.isArray(evidence.evpTapeTitles) ||
    !evidence.evpTapeTitles.every(isString)
  ) {
    return false;
  }

  // Required top-level arrays
  if (
    !Array.isArray(raw.decisions) ||
    !raw.decisions.every(isValidDecisionRecord) ||
    !Array.isArray(raw.trials) ||
    !raw.trials.every(isValidTrialRecord) ||
    !Array.isArray(raw.echoes) ||
    !raw.echoes.every(isValidEchoRecord) ||
    !Array.isArray(raw.stops) ||
    !raw.stops.every(isValidStopLogRecord) ||
    !Array.isArray(raw.timeline) ||
    !raw.timeline.every(isValidTimelineEvent)
  ) {
    return false;
  }

  if (raw.notebook !== undefined && !isValidRideReportNotebook(raw.notebook)) {
    return false;
  }

  return true;
}

/**
 * Filters an untrusted payload down to valid, deduplicated `RideReport` entries (bounded to `MAX_RIDE_REPORTS`).
 */
export function sanitizeRideReports(raw: unknown): RideReport[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: RideReport[] = [];
  for (const item of raw) {
    if (!isValidRideReport(item)) continue;
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
    if (out.length >= MAX_RIDE_REPORTS) break;
  }
  return out;
}
