/**
 * Dedicated Post-Ride Report Data Model, Event Collector, and Bounded Archive for LAST LOCAL.
 *
 * Design guarantees:
 * - Every field reflects actual recorded Story Mode gameplay events (zero fabricated metrics
 *   and zero inferred unrecorded decisions).
 * - Chronological timeline preserves deterministic ordering by (game time `t`, monotonic `seq`).
 * - Bounded persistent storage (`MAX_RIDE_REPORTS = 20`) prevents unlimited save growth.
 * - Backward compatible with older saves that predate `gtrain-ride-reports`.
 * - Spoiler-conscious: never exposes undiscovered endings or future-route secrets.
 */
import type { EndingId } from './endings';
import type { RideEchoDiscovery } from './echoes';
import type { SanSample, StopLogRecord, SusLogEntry, TrialRecord } from '../types';
import { PSYCH_ENTRIES } from './psychLog';
import { offRecord } from './practice';
import { safeReadJson, safeWriteJson } from './saveManager';
import {
  MAX_RIDE_REPORTS,
  RIDE_REPORT_SCHEMA_VERSION,
  isValidRideReport,
  sanitizeRideReports,
} from './rideReportSchema';

export { MAX_RIDE_REPORTS, RIDE_REPORT_SCHEMA_VERSION, isValidRideReport, sanitizeRideReports };
export const RIDE_REPORTS_STORAGE_KEY = 'gtrain-ride-reports';

export type RideDecisionKind = 'intro' | 'mask' | 'doors' | 'restraint' | 'trial' | 'exit';

export interface RideDecisionRecord {
  kind: RideDecisionKind;
  stop: string;
  prompt: string;
  choice: string;
  outcome: string;
  correct?: boolean;
  t: number;
  seq: number;
}

export type RideTimelineKind =
  | 'departure'
  | 'stop'
  | 'anomaly'
  | 'decision'
  | 'suspicion'
  | 'restraint'
  | 'trial'
  | 'evidence'
  | 'echo'
  | 'ending';

export type RideTimelineTone = 'good' | 'warn' | 'bad' | 'neutral';

export interface RideTimelineEvent {
  kind: RideTimelineKind;
  t: number;
  seq: number;
  stop: string;
  title: string;
  detail: string;
  tone: RideTimelineTone;
}

export interface RideAnomalyItem {
  id: string;
  title: string;
  stop: string;
  routeId?: 'G' | 'L' | '7';
  stationName?: string;
  /** Optional arrival game time (GT, seconds) of the stop where this anomaly was scored. */
  t?: number;
  /** Optional index into `RideReport.stops` linking this item to its exact stop visit. */
  stopIdx?: number;
  desc: string;
  via?: 'flag' | 'photo' | 'both';
}

export interface RideReportPrintEntry {
  id: string;
  routeId: 'G' | 'L' | '7';
  stop: string;
  stationName?: string;
  carIndex: number;
  anomalyName?: string;
  description?: string;
  caught: string[];
  hasAnomalyInFrustum: boolean;
  /** Monotonic ride game time (GT, seconds) when the Polaroid was captured. */
  t?: number;
}

export interface RideReportTapeEntry {
  signalId: string;
  title: string;
  routeId: 'G' | 'L' | '7';
  stop: string;
  stationName?: string;
  freq: string;
  transcript: string;
  gt: number;
}

export interface RideReportNotebook {
  prints: RideReportPrintEntry[];
  tapes: RideReportTapeEntry[];
}

export interface RideReport {
  version: 1;
  id: string;
  completedAt: number;
  routeId: 'G' | 'L' | '7';
  routeName: string;
  origin: string;
  terminus: string;
  durationSec: number;
  endingId: EndingId;
  endingBadge: string;
  endingTitle: string;
  endingSummary: string;
  nightmare: boolean;
  filed: boolean;
  sanity: {
    start: number;
    final: number;
    min: number;
    max: number;
    retainedPct: number;
    band: [number, number];
    progression: Array<{ stop: number; san: number; lo: number; hi: number }>;
  };
  suspicion: {
    final: number;
    peak: number;
    interventions: number;
    events: Array<{ stop: number; delta: number; reason: string; t: number }>;
  };
  anomalies: {
    caught: number;
    missed: number;
    falseFlags: number;
    detected: RideAnomalyItem[];
    missedList: RideAnomalyItem[];
  };
  decisions: RideDecisionRecord[];
  restraint: {
    attempted: boolean;
    held: boolean;
    reason: string;
  };
  trials: TrialRecord[];
  evidence: {
    polaroidsTaken: number;
    polaroidsWithAnomaly: number;
    evpTapesRecorded: number;
    evpTapeTitles: string[];
  };
  echoes: Array<{
    id: string;
    title: string;
    carLabel: 'Car A' | 'Car B' | 'Car C';
    stop: string;
    routeId?: 'G' | 'L' | '7';
    stationName?: string;
    t: number;
  }>;
  stops: StopLogRecord[];
  timeline: RideTimelineEvent[];
  /** Optional ride-owned stop-grouped Polaroid & EVP metadata (backward compatible with v1 reports). */
  notebook?: RideReportNotebook;
}

export interface RideReportBuildInput {
  id?: string;
  completedAt?: number;
  routeId: 'G' | 'L' | '7';
  routeName: string;
  origin: string;
  terminus: string;
  durationSec: number;
  endingId: EndingId;
  endingBadge: string;
  endingTitle: string;
  endingSummary: string;
  nightmare: boolean;
  filed: boolean;
  startSanity: number;
  finalSanity: number;
  sanityRetainedPct: number;
  finalBand: [number, number];
  sanSamples: SanSample[];
  finalSuspicion: number;
  peakSuspicion: number;
  interventions: number;
  susLog: SusLogEntry[];
  acc: { correct: number; miss: number; fp: number };
  stopLog: StopLogRecord[];
  restraintDone: boolean;
  restraintOK: boolean;
  restraintWhy: string;
  trials: TrialRecord[];
  polaroidsTaken: number;
  polaroidsWithAnomaly: number;
  evpTapeTitles: string[];
  echoes: RideEchoDiscovery[];
  decisions: RideDecisionRecord[];
  events: RideTimelineEvent[];
  notebook?: RideReportNotebook;
}

/**
 * Collects actual in-ride decisions and chronological events as they happen.
 * Reset at the start of every ride.
 */
export class RideEventCollector {
  private seq = 0;
  public startSanity = 100;
  public decisions: RideDecisionRecord[] = [];
  public events: RideTimelineEvent[] = [];

  public reset(startSanity = 100): void {
    this.seq = 0;
    this.startSanity = startSanity;
    this.decisions = [];
    this.events = [];
  }

  public nextSeq(): number {
    return ++this.seq;
  }

  public addEvent(entry: Omit<RideTimelineEvent, 'seq'>): RideTimelineEvent {
    const ev: RideTimelineEvent = {
      ...entry,
      t: Math.max(0, Number.isFinite(entry.t) ? Number(entry.t.toFixed(2)) : 0),
      seq: this.nextSeq(),
    };
    this.events.push(ev);
    return ev;
  }

  public addDecision(
    entry: Omit<RideDecisionRecord, 'seq'>,
    opts: { alsoTimeline?: boolean; tone?: RideTimelineTone } = { alsoTimeline: true }
  ): RideDecisionRecord {
    const dec: RideDecisionRecord = {
      ...entry,
      t: Math.max(0, Number.isFinite(entry.t) ? Number(entry.t.toFixed(2)) : 0),
      seq: this.nextSeq(),
    };
    this.decisions.push(dec);
    if (opts.alsoTimeline !== false) {
      const tone: RideTimelineTone =
        opts.tone ??
        (dec.correct === true ? 'good' : dec.correct === false ? 'bad' : 'neutral');
      this.addEvent({
        kind: 'decision',
        t: dec.t,
        stop: dec.stop,
        title: dec.prompt,
        detail: `${dec.choice} — ${dec.outcome}`,
        tone,
      });
    }
    return dec;
  }
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export function formatTimestamp(epochMs: number): string {
  try {
    return new Date(epochMs).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function safeFinite(n: number, fallback = 0): number {
  return Number.isFinite(n) ? n : fallback;
}

function safeNonNeg(n: number, fallback = 0): number {
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function buildRideReport(input: RideReportBuildInput): RideReport {
  const completedAt = safeNonNeg(input.completedAt ?? Date.now(), Date.now());
  const durationSec = safeNonNeg(Number(safeFinite(input.durationSec, 0).toFixed(1)), 0);
  const startSan = Math.round(safeFinite(input.startSanity, 100));
  const finalSan = Math.round(safeFinite(input.finalSanity, startSan));
  const progression = input.sanSamples.map((s) => ({
    stop: safeFinite(s.stop, 0),
    san: Math.round(safeFinite(s.san, 0)),
    lo: safeFinite(s.lo, 0),
    hi: safeFinite(s.hi, 100),
  }));
  const sanValues = [startSan, finalSan, ...progression.map((p) => p.san)];
  const minSan = Math.min(...sanValues);
  const maxSan = Math.max(...sanValues);

  const detected: RideAnomalyItem[] = [];
  const missedList: RideAnomalyItem[] = [];
  for (let stopIdx = 0; stopIdx < input.stopLog.length; stopIdx++) {
    const s = input.stopLog[stopIdx];
    const stopLabel = `${s.stop}${s.b ? 'b' : ''}`;
    const stopT =
      typeof s.t === 'number' && Number.isFinite(s.t) && s.t >= 0
        ? Number(s.t.toFixed(2))
        : undefined;
    for (const a of s.anoms) {
      const title = PSYCH_ENTRIES[a.id]?.title ?? a.desc;
      const item: RideAnomalyItem = {
        id: a.id,
        title,
        stop: stopLabel,
        routeId: s.routeId ?? input.routeId,
        ...(s.name ? { stationName: s.name } : {}),
        ...(stopT !== undefined ? { t: stopT } : {}),
        stopIdx,
        desc: a.desc,
        via: a.via,
      };
      if (a.hit) detected.push(item);
      else missedList.push(item);
    }
  }

  // Clone and strictly sort timeline chronologically by (t, seq)
  const timeline = [...input.events].sort((a, b) => (a.t !== b.t ? a.t - b.t : a.seq - b.seq));
  const decisions = [...input.decisions].sort((a, b) => (a.t !== b.t ? a.t - b.t : a.seq - b.seq));

  const stopsCopy: StopLogRecord[] = input.stopLog.map((s) => ({
    ...s,
    ...(typeof s.t === 'number' && Number.isFinite(s.t) && s.t >= 0
      ? { t: Number(s.t.toFixed(2)) }
      : {}),
    anoms: s.anoms.map((a) => ({ ...a })),
    fps: [...s.fps],
  }));

  return {
    version: RIDE_REPORT_SCHEMA_VERSION,
    id: input.id && input.id.length > 0 ? input.id : `ride_${completedAt}_${Math.round(durationSec * 10)}`,
    completedAt,
    routeId: input.routeId,
    routeName: input.routeName,
    origin: input.origin,
    terminus: input.terminus,
    durationSec,
    endingId: input.endingId,
    endingBadge: input.endingBadge,
    endingTitle: input.endingTitle,
    endingSummary: input.endingSummary,
    nightmare: input.nightmare,
    filed: input.filed,
    sanity: {
      start: startSan,
      final: finalSan,
      min: minSan,
      max: maxSan,
      retainedPct: safeFinite(input.sanityRetainedPct, 0),
      band: [safeFinite(input.finalBand[0], 0), safeFinite(input.finalBand[1], 100)],
      progression,
    },
    suspicion: {
      final: Math.round(safeNonNeg(input.finalSuspicion, 0)),
      peak: Math.round(safeNonNeg(input.peakSuspicion, 0)),
      interventions: safeNonNeg(input.interventions, 0),
      events: input.susLog.map((l) => ({
        stop: safeFinite(l.stop, 0),
        delta: safeFinite(l.n, 0),
        reason: l.reason,
        t: safeNonNeg(Number(safeFinite(l.t, 0).toFixed(2)), 0),
      })),
    },
    anomalies: {
      caught: safeNonNeg(input.acc.correct, 0),
      missed: safeNonNeg(input.acc.miss, 0),
      falseFlags: safeNonNeg(input.acc.fp, 0),
      detected,
      missedList,
    },
    decisions,
    restraint: {
      attempted: input.restraintDone,
      held: input.restraintOK,
      reason: input.restraintDone ? (input.restraintOK ? 'Held (Composure Maintained)' : input.restraintWhy || 'Failed') : 'Not reached',
    },
    trials: input.trials.map((tr) => ({ ...tr })),
    evidence: {
      polaroidsTaken: safeNonNeg(input.polaroidsTaken, 0),
      polaroidsWithAnomaly: safeNonNeg(input.polaroidsWithAnomaly, 0),
      evpTapesRecorded: input.evpTapeTitles.length,
      evpTapeTitles: [...input.evpTapeTitles],
    },
    echoes: input.echoes.map((e) => ({
      id: e.id,
      title: e.title,
      carLabel: e.carLabel,
      stop: e.stop,
      ...(e.routeId ? { routeId: e.routeId } : {}),
      ...(e.stationName ? { stationName: e.stationName } : {}),
      t: safeNonNeg(Number(safeFinite(e.t, 0).toFixed(2)), 0),
    })),
    stops: stopsCopy,
    timeline,
    ...(input.notebook
      ? {
          notebook: {
            prints: input.notebook.prints.map((p) => ({
              ...p,
              ...(typeof p.t === 'number' && Number.isFinite(p.t) && p.t >= 0
                ? { t: Number(p.t.toFixed(2)) }
                : {}),
              caught: [...p.caught],
            })),
            tapes: input.notebook.tapes.map((t) => ({ ...t })),
          },
        }
      : {}),
  };
}

/**
 * Loads archived completed Story Mode ride reports (newest first).
 * Backward compatible with older saves: returns [] if missing or malformed.
 */
export function loadRideReports(): RideReport[] {
  const raw = safeReadJson<unknown>(RIDE_REPORTS_STORAGE_KEY, []);
  return sanitizeRideReports(raw);
}

/**
 * Saves a completed Story Mode ride report into bounded archive storage (max 20 entries).
 * Skips persistence for off-record rides (practice, debug, Free Play) or malformed reports.
 */
export function saveRideReport(
  report: RideReport,
  opts: { forceOffRecord?: boolean } = {}
): { saved: boolean; reports: RideReport[] } {
  const current = loadRideReports();
  if (opts.forceOffRecord || offRecord() || !report.filed || !isValidRideReport(report)) {
    return { saved: false, reports: current };
  }
  const deduped = [report, ...current.filter((r) => r.id !== report.id)].slice(0, MAX_RIDE_REPORTS);
  const res = safeWriteJson(RIDE_REPORTS_STORAGE_KEY, deduped);
  return { saved: res.ok, reports: res.ok ? deduped : current };
}
