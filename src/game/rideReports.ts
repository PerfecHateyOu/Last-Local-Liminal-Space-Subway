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

export const RIDE_REPORTS_STORAGE_KEY = 'gtrain-ride-reports';
export const MAX_RIDE_REPORTS = 20;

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
  desc: string;
  via?: 'flag' | 'photo' | 'both';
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
    t: number;
  }>;
  stops: StopLogRecord[];
  timeline: RideTimelineEvent[];
}

export interface RideReportBuildInput {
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

export function buildRideReport(input: RideReportBuildInput): RideReport {
  const completedAt = input.completedAt ?? Date.now();
  const progression = input.sanSamples.map((s) => ({
    stop: s.stop,
    san: Math.round(s.san),
    lo: s.lo,
    hi: s.hi,
  }));
  const sanValues = [Math.round(input.startSanity), Math.round(input.finalSanity), ...progression.map((p) => p.san)];
  const minSan = Math.min(...sanValues);
  const maxSan = Math.max(...sanValues);

  const detected: RideAnomalyItem[] = [];
  const missedList: RideAnomalyItem[] = [];
  for (const s of input.stopLog) {
    const stopLabel = `${s.stop}${s.b ? 'b' : ''}`;
    for (const a of s.anoms) {
      const title = PSYCH_ENTRIES[a.id]?.title ?? a.desc;
      const item: RideAnomalyItem = {
        id: a.id,
        title,
        stop: stopLabel,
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
    anoms: s.anoms.map((a) => ({ ...a })),
    fps: [...s.fps],
  }));

  return {
    version: 1,
    id: `ride_${completedAt}_${Math.round(input.durationSec * 10)}`,
    completedAt,
    routeId: input.routeId,
    routeName: input.routeName,
    origin: input.origin,
    terminus: input.terminus,
    durationSec: Math.max(0, Number(input.durationSec.toFixed(1))),
    endingId: input.endingId,
    endingBadge: input.endingBadge,
    endingTitle: input.endingTitle,
    endingSummary: input.endingSummary,
    nightmare: input.nightmare,
    filed: input.filed,
    sanity: {
      start: Math.round(input.startSanity),
      final: Math.round(input.finalSanity),
      min: minSan,
      max: maxSan,
      retainedPct: input.sanityRetainedPct,
      band: [input.finalBand[0], input.finalBand[1]],
      progression,
    },
    suspicion: {
      final: Math.round(input.finalSuspicion),
      peak: Math.round(input.peakSuspicion),
      interventions: input.interventions,
      events: input.susLog.map((l) => ({
        stop: l.stop,
        delta: l.n,
        reason: l.reason,
        t: Number(l.t.toFixed(2)),
      })),
    },
    anomalies: {
      caught: input.acc.correct,
      missed: input.acc.miss,
      falseFlags: input.acc.fp,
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
      polaroidsTaken: input.polaroidsTaken,
      polaroidsWithAnomaly: input.polaroidsWithAnomaly,
      evpTapesRecorded: input.evpTapeTitles.length,
      evpTapeTitles: [...input.evpTapeTitles],
    },
    echoes: input.echoes.map((e) => ({
      id: e.id,
      title: e.title,
      carLabel: e.carLabel,
      stop: e.stop,
      t: Number(e.t.toFixed(2)),
    })),
    stops: stopsCopy,
    timeline,
  };
}

function isValidReport(raw: unknown): raw is RideReport {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const r = raw as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    r.id.length > 0 &&
    typeof r.completedAt === 'number' &&
    (r.routeId === 'G' || r.routeId === 'L' || r.routeId === '7') &&
    typeof r.endingId === 'string' &&
    typeof r.endingTitle === 'string' &&
    typeof r.durationSec === 'number' &&
    !!r.sanity &&
    typeof r.sanity === 'object' &&
    !!r.suspicion &&
    typeof r.suspicion === 'object' &&
    !!r.anomalies &&
    typeof r.anomalies === 'object' &&
    Array.isArray(r.timeline) &&
    Array.isArray(r.stops)
  );
}

/**
 * Loads archived completed Story Mode ride reports (newest first).
 * Backward compatible with older saves: returns [] if missing or malformed.
 */
export function loadRideReports(): RideReport[] {
  const raw = safeReadJson<unknown>(RIDE_REPORTS_STORAGE_KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw.filter(isValidReport).slice(0, MAX_RIDE_REPORTS);
}

/**
 * Saves a completed Story Mode ride report into bounded archive storage (max 20 entries).
 * Skips persistence for off-record rides (practice, debug, Free Play).
 */
export function saveRideReport(
  report: RideReport,
  opts: { forceOffRecord?: boolean } = {}
): { saved: boolean; reports: RideReport[] } {
  const current = loadRideReports();
  if (opts.forceOffRecord || offRecord() || !report.filed) {
    return { saved: false, reports: current };
  }
  const deduped = [report, ...current.filter((r) => r.id !== report.id)].slice(0, MAX_RIDE_REPORTS);
  const res = safeWriteJson(RIDE_REPORTS_STORAGE_KEY, deduped);
  return { saved: res.ok, reports: res.ok ? deduped : current };
}
