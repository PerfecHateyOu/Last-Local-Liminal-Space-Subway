/**
 * Service Notebook — chronological, stop-grouped Story Mode ride notebook model.
 *
 * Groups every observed anomaly, Echo, Polaroid print, and EVP tape recorded during
 * a single Story Mode ride by `(routeId, stop)` in true chronological encounter order:
 * - Preserves actual mixed-route sequence (`G -> L`, `L -> G`, `G -> L -> G`) including
 *   evidence-only approach sections captured before switching routes or arriving at a stop.
 * - Preserves repeated route visits and repeated stop IDs as distinct non-contiguous
 *   chronological sections rather than collapsing them together.
 * - Distinguishes Stop 6 (Safe Haven) from Stop 6b (False Stop).
 * - Enforces strict ride-level evidence ownership (never leaks prior-ride or Free Play prints).
 * - Handles historical archived reports lacking timing or notebook metadata honestly
 *   without fabricating chronology or pulling unowned prints from prior rides.
 */
import type { PolaroidPhoto } from '../types';
import type { EvpTape } from './evpManager';
import type {
  RideAnomalyItem,
  RideReport,
  RideReportPrintEntry,
  RideReportTapeEntry,
} from './rideReports';
import { ROUTES } from './routeManager';

export type RouteCode = 'G' | 'L' | '7';

export interface NotebookAnomalyEntry {
  id: string;
  title: string;
  desc: string;
  via?: 'flag' | 'photo' | 'both';
}

export interface NotebookEchoEntry {
  id: string;
  title: string;
  carLabel: 'Car A' | 'Car B' | 'Car C';
  t: number;
}

export interface NotebookPrintEntry {
  id: string;
  routeId: RouteCode;
  stop: string;
  stationName?: string;
  carIndex: number;
  anomalyName?: string;
  description?: string;
  hasAnomalyInFrustum: boolean;
  /** Resolved thumbnail from localStorage cache when still present; empty string if evicted. */
  dataUrl: string;
  /** Monotonic ride game time (GT, seconds) when captured, if recorded. */
  t?: number;
}

export interface NotebookTapeEntry {
  signalId: string;
  title: string;
  routeId: RouteCode;
  stop: string;
  stationName?: string;
  freq: string;
  transcript: string;
  gt: number;
}

export interface NotebookStopSection {
  /** Unique section key (`G::2`, `L::6`, `L::6b`, or `G::2#2` on repeated non-contiguous visits). */
  key: string;
  routeId: RouteCode;
  stop: string;
  stationName: string;
  /** True when evidence was captured while approaching this stop without a scored arrival. */
  approachOnly: boolean;
  anomalies: NotebookAnomalyEntry[];
  echoes: NotebookEchoEntry[];
  prints: NotebookPrintEntry[];
  tapes: NotebookTapeEntry[];
  itemCount: number;
}

export interface ServiceNotebookModel {
  reportId: string;
  finalRouteId: RouteCode;
  /** Consecutive route-visit sequence (e.g. `['G', 'L']` or `['G', 'L', 'G']`). */
  routesVisited: RouteCode[];
  filed: boolean;
  stops: NotebookStopSection[];
  totalAnomalies: number;
  totalEchoes: number;
  totalPrints: number;
  totalTapes: number;
  hasNotebookMetadata: boolean;
  historicalNote: string | null;
  /** True when section order is backed by verified chronology; false when legacy reports lack timing metadata. */
  chronologyVerified: boolean;
  /** Honest notice shown only when an archived report lacks timing metadata to order approach-only evidence. */
  chronologyNote: string | null;
}

export interface BuildServiceNotebookInput {
  report: RideReport;
  /** Developed Polaroids currently cached in memory/storage (used to resolve thumbnails & legacy ride-owned prints). */
  prints?: readonly PolaroidPhoto[];
  /** Live EVP tapes for the active ride only (fallback when an older report lacks `report.notebook`). */
  liveTapes?: readonly EvpTape[];
  /** True when viewing the active ride's live Travel Report (allows liveTapes fallback if `report.notebook` is absent). */
  isActiveRide?: boolean;
}

function isRouteCode(v: unknown): v is RouteCode {
  return v === 'G' || v === 'L' || v === '7';
}

function isValidTime(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

function parseStopNumber(stop: string): number | null {
  const m = /^(\d+)/.exec(stop.trim());
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isInteger(n) && n >= 1 ? n : null;
}

function resolveStationName(routeId: RouteCode, stop: string, explicit?: string): string {
  if (explicit && explicit.trim().length > 0) return explicit.trim();
  const n = parseStopNumber(stop);
  if (n !== null) {
    const route = ROUTES[routeId];
    const idx = n - 1;
    if (route && idx >= 0 && idx < route.stops.length) {
      return route.stops[idx];
    }
  }
  return stop ? `Stop ${stop}` : 'Unknown Stop';
}

function stopSectionKey(routeId: RouteCode, stop: string): string {
  return `${routeId}::${stop || '—'}`;
}

interface InternalSection extends NotebookStopSection {
  hasStop: boolean;
}

type ChronologicalItem =
  | {
      kind: 'stop';
      t: number;
      tieOrder: number;
      routeId: RouteCode;
      stop: string;
      stationName?: string;
      stopIdx: number;
    }
  | {
      kind: 'anomaly';
      t: number;
      tieOrder: number;
      routeId: RouteCode;
      stop: string;
      stationName?: string;
      anomaly: RideAnomalyItem;
    }
  | {
      kind: 'echo';
      t: number;
      tieOrder: number;
      routeId: RouteCode;
      stop: string;
      stationName?: string;
      echo: NotebookEchoEntry;
    }
  | {
      kind: 'print';
      t: number;
      tieOrder: number;
      routeId: RouteCode;
      stop: string;
      stationName?: string;
      print: NotebookPrintEntry;
    }
  | {
      kind: 'tape';
      t: number;
      tieOrder: number;
      routeId: RouteCode;
      stop: string;
      stationName?: string;
      tape: NotebookTapeEntry;
    };

function makeSectionKeyAllocator() {
  const counts = new Map<string, number>();
  return (routeId: RouteCode, stop: string): string => {
    const base = stopSectionKey(routeId, stop);
    const n = (counts.get(base) ?? 0) + 1;
    counts.set(base, n);
    return n === 1 ? base : `${base}#${n}`;
  };
}

function computeRoutesVisited(sections: readonly NotebookStopSection[], fallbackRoute: RouteCode): RouteCode[] {
  const routes: RouteCode[] = [];
  for (const sec of sections) {
    if (routes.length === 0 || routes[routes.length - 1] !== sec.routeId) {
      routes.push(sec.routeId);
    }
  }
  if (routes.length === 0) routes.push(fallbackRoute);
  return routes;
}

/**
 * Builds the pure, deterministic Service Notebook view model for a single Story Mode ride.
 * Identical logic serves both the live Travel Report and archived Case Files rides.
 */
export function buildServiceNotebook({
  report,
  prints = [],
  liveTapes = [],
  isActiveRide = false,
}: BuildServiceNotebookInput): ServiceNotebookModel {
  // Index developed Story prints by id for thumbnail resolution (strictly excluding Free Play & undeveloped)
  const storyPrintById = new Map<string, PolaroidPhoto>();
  const rideOwnedLivePrints: PolaroidPhoto[] = [];
  for (const p of prints) {
    if (!p || !p.developed || p.source === 'freeplay') continue;
    if (!storyPrintById.has(p.id)) {
      storyPrintById.set(p.id, p);
    }
    if (p.rideId && p.rideId === report.id) {
      rideOwnedLivePrints.push(p);
    }
  }

  const hasNotebookMetadata = Boolean(report.notebook);
  const resolvedPrints: NotebookPrintEntry[] = [];
  const resolvedTapes: NotebookTapeEntry[] = [];
  const seenPrintIds = new Set<string>();
  const seenTapeKeys = new Set<string>();

  if (report.notebook) {
    for (const entry of report.notebook.prints) {
      if (seenPrintIds.has(entry.id)) continue;
      seenPrintIds.add(entry.id);
      const r: RouteCode = isRouteCode(entry.routeId) ? entry.routeId : report.routeId;
      const live = storyPrintById.get(entry.id);
      const t = isValidTime(entry.t)
        ? entry.t
        : live && isValidTime(live.timestamp)
          ? Number(live.timestamp.toFixed(2))
          : undefined;
      resolvedPrints.push({
        id: entry.id,
        routeId: r,
        stop: entry.stop || '—',
        stationName: entry.stationName ?? live?.stationName,
        carIndex: entry.carIndex,
        anomalyName: entry.anomalyName,
        description: entry.description,
        hasAnomalyInFrustum: entry.hasAnomalyInFrustum,
        dataUrl: live?.dataUrl ?? '',
        ...(t !== undefined ? { t } : {}),
      });
    }

    for (const t of report.notebook.tapes) {
      const r: RouteCode = isRouteCode(t.routeId) ? t.routeId : report.routeId;
      const cleanStop = t.stop || '—';
      const dedupeKey = `${t.signalId}::${r}::${cleanStop}::${t.gt}`;
      if (seenTapeKeys.has(dedupeKey)) continue;
      seenTapeKeys.add(dedupeKey);
      resolvedTapes.push({
        signalId: t.signalId,
        title: t.title,
        routeId: r,
        stop: cleanStop,
        stationName: t.stationName,
        freq: t.freq,
        transcript: t.transcript,
        gt: t.gt,
      });
    }
  } else {
    // Historical v1 fallback: ONLY attach prints explicitly stamped with `rideId === report.id`
    const sortedOwned = [...rideOwnedLivePrints].sort((a, b) => a.timestamp - b.timestamp);
    for (const p of sortedOwned) {
      if (seenPrintIds.has(p.id)) continue;
      seenPrintIds.add(p.id);
      const r: RouteCode = isRouteCode(p.routeId) ? p.routeId : report.routeId;
      resolvedPrints.push({
        id: p.id,
        routeId: r,
        stop: p.stop || '—',
        stationName: p.stationName,
        carIndex: p.carIndex,
        anomalyName: p.anomalyName,
        description: p.description,
        hasAnomalyInFrustum: p.hasAnomalyInFrustum,
        dataUrl: p.dataUrl ?? '',
        ...(isValidTime(p.timestamp) ? { t: Number(p.timestamp.toFixed(2)) } : {}),
      });
    }

    if (isActiveRide) {
      for (const t of liveTapes) {
        const r: RouteCode = isRouteCode(t.routeId) ? t.routeId : report.routeId;
        const cleanStop = t.stop || '—';
        const dedupeKey = `${t.signalId}::${r}::${cleanStop}::${t.gt}`;
        if (seenTapeKeys.has(dedupeKey)) continue;
        seenTapeKeys.add(dedupeKey);
        resolvedTapes.push({
          signalId: t.signalId,
          title: t.title,
          routeId: r,
          stop: cleanStop,
          stationName: t.stationName,
          freq: t.freq,
          transcript: t.transcript,
          gt: t.gt,
        });
      }
    }
  }

  // Group detected anomalies by explicit stopIdx (when present) vs unindexed (legacy reports)
  const anomaliesByStopIdx = new Map<number, RideAnomalyItem[]>();
  const unindexedAnomalies: RideAnomalyItem[] = [];
  for (const a of report.anomalies.detected) {
    if (
      typeof a.stopIdx === 'number' &&
      Number.isInteger(a.stopIdx) &&
      a.stopIdx >= 0 &&
      a.stopIdx < report.stops.length
    ) {
      const bucket = anomaliesByStopIdx.get(a.stopIdx) ?? [];
      bucket.push(a);
      anomaliesByStopIdx.set(a.stopIdx, bucket);
    } else {
      unindexedAnomalies.push(a);
    }
  }

  // Determine whether every recorded stop has chronological arrival timing metadata.
  const allStopsHaveTime = report.stops.length > 0 && report.stops.every((s) => isValidTime(s.t));
  const stopKeySet = new Set(
    report.stops.map((s) => {
      const r: RouteCode = isRouteCode(s.routeId) ? s.routeId : report.routeId;
      return stopSectionKey(r, `${s.stop}${s.b ? 'b' : ''}`);
    })
  );

  // Check if any unanchored (approach-only) prints lack timestamps
  const unanchoredPrintsWithoutTime = resolvedPrints.filter(
    (p) => !stopKeySet.has(stopSectionKey(p.routeId, p.stop)) && !isValidTime(p.t)
  );
  const unanchoredAnomaliesWithoutTime = unindexedAnomalies.filter((a) => {
    const r: RouteCode = isRouteCode(a.routeId) ? a.routeId : report.routeId;
    return !stopKeySet.has(stopSectionKey(r, a.stop || '—')) && !isValidTime(a.t);
  });

  const canBuildFullChronology =
    (allStopsHaveTime || report.stops.length === 0) &&
    unanchoredPrintsWithoutTime.length === 0 &&
    unanchoredAnomaliesWithoutTime.length === 0;

  let orderedSections: InternalSection[] = [];
  let chronologyVerified = true;
  let chronologyNote: string | null = null;
  const allocKey = makeSectionKeyAllocator();

  if (canBuildFullChronology) {
    // Full verified chronological mode: sort stops and evidence by real encounter time `t`.
    const events: ChronologicalItem[] = [];
    let tieOrder = 0;

    for (let i = 0; i < report.stops.length; i++) {
      const s = report.stops[i];
      const r: RouteCode = isRouteCode(s.routeId) ? s.routeId : report.routeId;
      events.push({
        kind: 'stop',
        t: s.t as number,
        tieOrder: tieOrder++,
        routeId: r,
        stop: `${s.stop}${s.b ? 'b' : ''}`,
        stationName: s.name,
        stopIdx: i,
      });
    }

    for (const a of unindexedAnomalies) {
      const r: RouteCode = isRouteCode(a.routeId) ? a.routeId : report.routeId;
      const stopKey = a.stop || '—';
      if (isValidTime(a.t)) {
        events.push({
          kind: 'anomaly',
          t: a.t,
          tieOrder: tieOrder++,
          routeId: r,
          stop: stopKey,
          stationName: a.stationName,
          anomaly: a,
        });
      }
    }

    for (const e of report.echoes) {
      const r: RouteCode = isRouteCode(e.routeId) ? e.routeId : report.routeId;
      events.push({
        kind: 'echo',
        t: e.t,
        tieOrder: tieOrder++,
        routeId: r,
        stop: e.stop || '—',
        stationName: e.stationName,
        echo: {
          id: e.id,
          title: e.title,
          carLabel: e.carLabel,
          t: e.t,
        },
      });
    }

    const printsWithoutTimeForExistingStops: NotebookPrintEntry[] = [];
    for (const p of resolvedPrints) {
      if (isValidTime(p.t)) {
        events.push({
          kind: 'print',
          t: p.t,
          tieOrder: tieOrder++,
          routeId: p.routeId,
          stop: p.stop,
          stationName: p.stationName,
          print: p,
        });
      } else {
        printsWithoutTimeForExistingStops.push(p);
      }
    }

    for (const tape of resolvedTapes) {
      events.push({
        kind: 'tape',
        t: tape.gt,
        tieOrder: tieOrder++,
        routeId: tape.routeId,
        stop: tape.stop,
        stationName: tape.stationName,
        tape,
      });
    }

    events.sort((a, b) => (a.t !== b.t ? a.t - b.t : a.tieOrder - b.tieOrder));

    const getOrCreateContiguous = (
      routeId: RouteCode,
      stop: string,
      stationName: string | undefined,
      isScoredStop: boolean
    ): InternalSection => {
      const cleanStop = stop || '—';
      const last = orderedSections[orderedSections.length - 1];
      if (
        last &&
        last.routeId === routeId &&
        last.stop === cleanStop &&
        !(isScoredStop && last.hasStop)
      ) {
        if (stationName && last.stationName.startsWith('Stop ')) {
          last.stationName = stationName;
        }
        if (isScoredStop) {
          last.hasStop = true;
          last.approachOnly = false;
        }
        return last;
      }
      const sec: InternalSection = {
        key: allocKey(routeId, cleanStop),
        routeId,
        stop: cleanStop,
        stationName: resolveStationName(routeId, cleanStop, stationName),
        approachOnly: !isScoredStop,
        hasStop: isScoredStop,
        anomalies: [],
        echoes: [],
        prints: [],
        tapes: [],
        itemCount: 0,
      };
      orderedSections.push(sec);
      return sec;
    };

    for (const ev of events) {
      if (ev.kind === 'stop') {
        const sec = getOrCreateContiguous(ev.routeId, ev.stop, ev.stationName, true);
        const stopAnoms = anomaliesByStopIdx.get(ev.stopIdx);
        if (stopAnoms) {
          for (const a of stopAnoms) {
            sec.anomalies.push({ id: a.id, title: a.title, desc: a.desc, via: a.via });
          }
        }
      } else if (ev.kind === 'anomaly') {
        const sec = getOrCreateContiguous(ev.routeId, ev.stop, ev.stationName, false);
        sec.anomalies.push({
          id: ev.anomaly.id,
          title: ev.anomaly.title,
          desc: ev.anomaly.desc,
          via: ev.anomaly.via,
        });
      } else if (ev.kind === 'echo') {
        const sec = getOrCreateContiguous(ev.routeId, ev.stop, ev.stationName, false);
        sec.echoes.push(ev.echo);
      } else if (ev.kind === 'print') {
        const sec = getOrCreateContiguous(ev.routeId, ev.stop, ev.stationName, false);
        sec.prints.push(ev.print);
      } else if (ev.kind === 'tape') {
        const sec = getOrCreateContiguous(ev.routeId, ev.stop, ev.stationName, false);
        sec.tapes.push(ev.tape);
      }
    }

    // Attach any untimed anomalies/prints that matched an existing scored stop
    for (const a of unindexedAnomalies) {
      if (isValidTime(a.t)) continue;
      const r: RouteCode = isRouteCode(a.routeId) ? a.routeId : report.routeId;
      const target = orderedSections.find((s) => s.routeId === r && s.stop === (a.stop || '—'));
      if (target) {
        target.anomalies.push({ id: a.id, title: a.title, desc: a.desc, via: a.via });
      }
    }
    for (const p of printsWithoutTimeForExistingStops) {
      const target = orderedSections.find((s) => s.routeId === p.routeId && s.stop === p.stop);
      if (target) {
        target.prints.push(p);
      }
    }
  } else {
    // Legacy archived report fallback: stops lack timing metadata.
    // Attach evidence directly to recorded stops where they match; never fabricate chronology
    // for unanchored approach-only sections whose relative timing against untimed stops is unknown.
    const stopSectionsByKey = new Map<string, InternalSection>();
    const stopSectionsByIdx = new Map<number, InternalSection>();

    for (let i = 0; i < report.stops.length; i++) {
      const s = report.stops[i];
      const r: RouteCode = isRouteCode(s.routeId) ? s.routeId : report.routeId;
      const cleanStop = `${s.stop}${s.b ? 'b' : ''}`;
      const sec: InternalSection = {
        key: allocKey(r, cleanStop),
        routeId: r,
        stop: cleanStop,
        stationName: resolveStationName(r, cleanStop, s.name),
        approachOnly: false,
        hasStop: true,
        anomalies: [],
        echoes: [],
        prints: [],
        tapes: [],
        itemCount: 0,
      };
      orderedSections.push(sec);
      stopSectionsByIdx.set(i, sec);
      const base = stopSectionKey(r, cleanStop);
      if (!stopSectionsByKey.has(base)) {
        stopSectionsByKey.set(base, sec);
      }
      const stopAnoms = anomaliesByStopIdx.get(i);
      if (stopAnoms) {
        for (const a of stopAnoms) {
          sec.anomalies.push({ id: a.id, title: a.title, desc: a.desc, via: a.via });
        }
      }
    }

    const unanchoredSections = new Map<string, InternalSection>();
    const ensureLegacySection = (
      routeId: RouteCode,
      stop: string,
      stationName?: string
    ): InternalSection => {
      const cleanStop = stop || '—';
      const base = stopSectionKey(routeId, cleanStop);
      const existingStop = stopSectionsByKey.get(base);
      if (existingStop) {
        if (stationName && existingStop.stationName.startsWith('Stop ')) {
          existingStop.stationName = stationName;
        }
        return existingStop;
      }
      let unanchored = unanchoredSections.get(base);
      if (!unanchored) {
        unanchored = {
          key: allocKey(routeId, cleanStop),
          routeId,
          stop: cleanStop,
          stationName: resolveStationName(routeId, cleanStop, stationName),
          approachOnly: true,
          hasStop: false,
          anomalies: [],
          echoes: [],
          prints: [],
          tapes: [],
          itemCount: 0,
        };
        unanchoredSections.set(base, unanchored);
      } else if (stationName && unanchored.stationName.startsWith('Stop ')) {
        unanchored.stationName = stationName;
      }
      return unanchored;
    };

    for (const a of unindexedAnomalies) {
      const r: RouteCode = isRouteCode(a.routeId) ? a.routeId : report.routeId;
      const sec = ensureLegacySection(r, a.stop, a.stationName);
      sec.anomalies.push({ id: a.id, title: a.title, desc: a.desc, via: a.via });
    }
    for (const e of report.echoes) {
      const r: RouteCode = isRouteCode(e.routeId) ? e.routeId : report.routeId;
      const sec = ensureLegacySection(r, e.stop, e.stationName);
      sec.echoes.push({ id: e.id, title: e.title, carLabel: e.carLabel, t: e.t });
    }
    for (const p of resolvedPrints) {
      const sec = ensureLegacySection(p.routeId, p.stop, p.stationName);
      sec.prints.push(p);
    }
    for (const tape of resolvedTapes) {
      const sec = ensureLegacySection(tape.routeId, tape.stop, tape.stationName);
      sec.tapes.push(tape);
    }

    if (unanchoredSections.size > 0) {
      // Unanchored approach-only evidence exists alongside untimed stops -> order is genuinely ambiguous.
      chronologyVerified = false;
      chronologyNote =
        'Chronological placement for approach-only evidence could not be verified because this archived report lacks per-stop timing metadata.';
      orderedSections.push(...unanchoredSections.values());
    }
  }

  let totalAnomalies = 0;
  let totalEchoes = 0;
  let totalPrints = 0;
  let totalTapes = 0;
  const stops: NotebookStopSection[] = orderedSections.map((sec) => {
    const itemCount =
      sec.anomalies.length + sec.echoes.length + sec.prints.length + sec.tapes.length;
    totalAnomalies += sec.anomalies.length;
    totalEchoes += sec.echoes.length;
    totalPrints += sec.prints.length;
    totalTapes += sec.tapes.length;
    return {
      key: sec.key,
      routeId: sec.routeId,
      stop: sec.stop,
      stationName: sec.stationName,
      approachOnly: sec.approachOnly,
      anomalies: sec.anomalies,
      echoes: sec.echoes,
      prints: sec.prints,
      tapes: sec.tapes,
      itemCount,
    };
  });

  const routesVisited = computeRoutesVisited(stops, report.routeId);

  let historicalNote: string | null = null;
  if (!hasNotebookMetadata) {
    const missingPrints = Math.max(0, report.evidence.polaroidsTaken - totalPrints);
    const missingTapes = Math.max(0, report.evidence.evpTapesRecorded - totalTapes);
    if (missingPrints > 0 || missingTapes > 0) {
      const parts: string[] = [];
      if (missingPrints > 0) {
        parts.push(`${missingPrints} ${missingPrints === 1 ? 'Polaroid' : 'Polaroids'}`);
      }
      if (missingTapes > 0) {
        parts.push(`${missingTapes} EVP ${missingTapes === 1 ? 'tape' : 'tapes'}`);
      }
      historicalNote = `This archived ride predates per-stop notebook evidence links (${parts.join(' and ')} recorded overall without stop-level attachment).`;
    }
  }

  return {
    reportId: report.id,
    finalRouteId: report.routeId,
    routesVisited,
    filed: report.filed,
    stops,
    totalAnomalies,
    totalEchoes,
    totalPrints,
    totalTapes,
    hasNotebookMetadata,
    historicalNote,
    chronologyVerified,
    chronologyNote,
  };
}

/**
 * Extracts compact, chronologically ordered, serializable ride-owned Polaroid metadata
 * for `RideReport.notebook.prints`. Strictly excludes undeveloped, Free Play, and prior-ride prints.
 */
export function buildNotebookPrintEntries(
  photos: readonly PolaroidPhoto[],
  rideId: string
): RideReportPrintEntry[] {
  return photos
    .filter((p) => p.developed && p.source !== 'freeplay' && (!p.rideId || p.rideId === rideId))
    .map((p, idx) => ({
      idx,
      t: isValidTime(p.timestamp) ? Number(p.timestamp.toFixed(2)) : undefined,
      entry: {
        id: p.id,
        routeId: p.routeId,
        stop: p.stop || '',
        ...(p.stationName ? { stationName: p.stationName } : {}),
        carIndex: p.carIndex,
        ...(p.anomalyName ? { anomalyName: p.anomalyName } : {}),
        ...(p.description ? { description: p.description } : {}),
        caught: [...p.caught],
        hasAnomalyInFrustum: Boolean(p.hasAnomalyInFrustum),
        ...(isValidTime(p.timestamp) ? { t: Number(p.timestamp.toFixed(2)) } : {}),
      } satisfies RideReportPrintEntry,
    }))
    .sort((a, b) => {
      if (a.t !== undefined && b.t !== undefined && a.t !== b.t) return a.t - b.t;
      return a.idx - b.idx;
    })
    .map((x) => x.entry);
}

/** Extracts compact, chronologically ordered, serializable ride-owned EVP tape metadata for `RideReport.notebook.tapes`. */
export function buildNotebookTapeEntries(
  tapes: readonly EvpTape[],
  fallbackRouteId: RouteCode
): RideReportTapeEntry[] {
  return [...tapes]
    .sort((a, b) => a.gt - b.gt)
    .map((t) => ({
      signalId: t.signalId,
      title: t.title,
      routeId: isRouteCode(t.routeId) ? t.routeId : fallbackRouteId,
      stop: t.stop || '',
      ...(t.stationName ? { stationName: t.stationName } : {}),
      freq: t.freq,
      transcript: t.transcript,
      gt: Number.isFinite(t.gt) && t.gt >= 0 ? Number(t.gt.toFixed(2)) : 0,
    }));
}
