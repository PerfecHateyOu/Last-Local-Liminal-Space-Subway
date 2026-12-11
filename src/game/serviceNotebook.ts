/**
 * Stop-grouped Service Notebook model for LAST LOCAL.
 *
 * Adapted from Devin's ServiceNotebook concept and corrected for cross-route rides,
 * ride-level evidence ownership, repeated stop identifiers (`6` vs `6b`), Free Play
 * isolation, and backward compatibility with historical v1 RideReports.
 */
import type { PolaroidPhoto } from '../types';
import type { EvpTape } from './evpManager';
import type { RideReport, RideReportPrintEntry, RideReportTapeEntry } from './rideReports';
import { ROUTES } from './routeManager';

export type RouteCode = 'G' | 'L' | '7';

export interface NotebookAnomaly {
  id: string;
  title: string;
  desc: string;
  via?: 'flag' | 'photo' | 'both';
}

export interface NotebookEcho {
  id: string;
  title: string;
  carLabel: 'Car A' | 'Car B' | 'Car C';
  t: number;
}

export interface NotebookPrint {
  id: string;
  routeId: RouteCode;
  stop: string;
  stationName?: string;
  carIndex: number;
  anomalyName?: string;
  description?: string;
  hasAnomalyInFrustum: boolean;
  /** Resolved thumbnail/image URL if still available in session or persistent storage; '' if evicted. */
  dataUrl: string;
}

export interface NotebookTape {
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
  /** Unique composite key `${routeId}::${stop}` preserving cross-route and 6 vs 6b separation. */
  key: string;
  routeId: RouteCode;
  stop: string;
  encounter?: number;
  stationName: string;
  anomalies: NotebookAnomaly[];
  echoes: NotebookEcho[];
  prints: NotebookPrint[];
  tapes: NotebookTape[];
  itemCount: number;
}

export interface ServiceNotebookModel {
  reportId: string;
  finalRouteId: RouteCode;
  chronologyKnown: boolean;
  routesVisited: RouteCode[];
  filed: boolean;
  stops: NotebookStopSection[];
  totalAnomalies: number;
  totalEchoes: number;
  totalPrints: number;
  totalTapes: number;
  /** True when the report includes explicit ride-owned notebook print/tape entries. */
  hasNotebookMetadata: boolean;
  /** Honest note shown for historical v1 reports that predate per-stop notebook links. */
  historicalNote: string | null;
}

function isRouteCode(v: unknown): v is RouteCode {
  return v === 'G' || v === 'L' || v === '7';
}

function resolveStationName(routeId: RouteCode, stopKey: string, explicit?: string): string {
  if (explicit && explicit.trim().length > 0) return explicit;
  const numeric = Number.parseInt(stopKey, 10);
  const stops = ROUTES[routeId]?.stops;
  if (Number.isInteger(numeric) && stops && numeric >= 1 && numeric < stops.length && stops[numeric]) {
    return stops[numeric];
  }
  return stopKey ? `Stop ${stopKey}` : 'Unassigned stop';
}

function stopSectionKey(routeId: RouteCode, stopKey: string): string {
  return `${routeId}::${stopKey}`;
}

export interface BuildServiceNotebookInput {
  report: RideReport;
  /** Live session and/or persisted Polaroid thumbnails for resolving `dataUrl` strictly by id or rideId. */
  prints?: readonly PolaroidPhoto[];
  /** Live session EVP tapes (only used if the report is the active in-memory ride lacking `notebook`). */
  liveTapes?: readonly EvpTape[];
  /** True only when viewing the just-completed active ride (never for historical Case Files reports). */
  isActiveRide?: boolean;
}

/**
 * Builds a deterministic, stop-grouped Service Notebook from a completed RideReport.
 *
 * Ownership guarantees:
 * - Never filters Polaroids solely by `report.routeId` (preserves G-line prints after switching to L/7).
 * - Never merges stops with the same number on different routes (`G::2` vs `L::2`) or `6` vs `6b`.
 * - Excludes Free Play prints (`source === 'freeplay'`), undeveloped prints, and prints from prior rides.
 * - Preserves historical v1 RideReports without inventing unavailable per-stop links.
 */
export function buildServiceNotebook({
  report,
  prints = [],
  liveTapes = [],
  isActiveRide = false,
}: BuildServiceNotebookInput): ServiceNotebookModel {
  const sections = new Map<string, NotebookStopSection>();
  const routesVisited: RouteCode[] = [];
  const ensureSection = (routeId: RouteCode, stop: string, stationName?: string, encounter?: number): NotebookStopSection => {
    const cleanStop = stop || '—';
    const order = Number.isSafeInteger(encounter) && encounter! >= 0 ? encounter : undefined;
    const key = stopSectionKey(routeId, cleanStop) + (order === undefined ? '' : '@' + order);
    let sec = sections.get(key);
    if (!sec) {
      sec = {
        key,
        encounter: order,
        routeId,
        stop: cleanStop,
        stationName: resolveStationName(routeId, cleanStop, stationName),
        anomalies: [],
        echoes: [],
        prints: [],
        tapes: [],
        itemCount: 0,
      };
      sections.set(key, sec);
    } else if (stationName && sec.stationName.startsWith('Stop ')) {
      sec.stationName = stationName;
    }
    return sec;
  };

  // 1. Seed ordered stops visited during this ride (preserving original route & 6 vs 6b)
  for (const s of report.stops) {
    const r: RouteCode = isRouteCode(s.routeId) ? s.routeId : report.routeId;
    const stopKey = `${s.stop}${s.b ? 'b' : ''}`;
    ensureSection(r, stopKey, s.name, s.encounter);
  }

  // 2. Detected anomalies only (never spoil or list missed anomalies as observed evidence)
  for (const a of report.anomalies.detected) {
    const r: RouteCode = isRouteCode(a.routeId) ? a.routeId : report.routeId;
    const sec = ensureSection(r, a.stop, a.stationName, a.encounter);
    sec.anomalies.push({
      id: a.id,
      title: a.title,
      desc: a.desc,
      via: a.via,
    });
  }

  // 3. Echo discoveries from this ride
  for (const e of report.echoes) {
    const r: RouteCode = isRouteCode(e.routeId) ? e.routeId : report.routeId;
    const sec = ensureSection(r, e.stop, e.stationName, e.encounter);
    sec.echoes.push({
      id: e.id,
      title: e.title,
      carLabel: e.carLabel,
      t: e.t,
    });
  }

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
  const seenPrintIds = new Set<string>();
  const seenTapeIds = new Set<string>();

  if (report.notebook) {
    // 4a. Authoritative ride-owned prints stored on the report (resolving cached thumbnail by id)
    for (const entry of report.notebook.prints) {
      if (seenPrintIds.has(entry.id)) continue;
      seenPrintIds.add(entry.id);
      const r: RouteCode = isRouteCode(entry.routeId) ? entry.routeId : report.routeId;
      const live = storyPrintById.get(entry.id);
      const sec = ensureSection(r, entry.stop, entry.stationName ?? live?.stationName, entry.encounter);
      sec.prints.push({
        id: entry.id,
        routeId: r,
        stop: entry.stop,
        stationName: entry.stationName ?? live?.stationName,
        carIndex: entry.carIndex,
        anomalyName: entry.anomalyName,
        description: entry.description,
        hasAnomalyInFrustum: entry.hasAnomalyInFrustum,
        dataUrl: live?.dataUrl ?? '',
      });
    }

    // 4b. Authoritative ride-owned EVP tapes stored on the report
    for (const t of report.notebook.tapes) {
      const dedupeKey = `${t.signalId}::${t.routeId}::${t.stop}::${t.encounter ?? ""}`;
      if (seenTapeIds.has(dedupeKey)) continue;
      seenTapeIds.add(dedupeKey);
      const r: RouteCode = isRouteCode(t.routeId) ? t.routeId : report.routeId;
      const sec = ensureSection(r, t.stop, t.stationName, t.encounter);
      sec.tapes.push({
        signalId: t.signalId,
        title: t.title,
        routeId: r,
        stop: t.stop,
        stationName: t.stationName,
        freq: t.freq,
        transcript: t.transcript,
        gt: t.gt,
      });
    }
  } else {
    // Historical v1 fallback: ONLY attach prints explicitly stamped with `rideId === report.id`
    // (never guess or import unowned prints from prior rides).
    for (const p of rideOwnedLivePrints) {
      if (seenPrintIds.has(p.id)) continue;
      seenPrintIds.add(p.id);
      const r: RouteCode = isRouteCode(p.routeId) ? p.routeId : report.routeId;
      const sec = ensureSection(r, p.stop, p.stationName, p.encounter);
      sec.prints.push({
        id: p.id,
        routeId: r,
        stop: p.stop,
        stationName: p.stationName,
        carIndex: p.carIndex,
        anomalyName: p.anomalyName,
        description: p.description,
        hasAnomalyInFrustum: p.hasAnomalyInFrustum,
        dataUrl: p.dataUrl ?? '',
      });
    }
    if (isActiveRide) {
      for (const t of liveTapes) {
        const r: RouteCode = isRouteCode(t.routeId) ? t.routeId : report.routeId;
        const dedupeKey = `${t.signalId}::${r}::${t.stop}::${t.encounter ?? ""}`;
        if (seenTapeIds.has(dedupeKey)) continue;
        seenTapeIds.add(dedupeKey);
        const sec = ensureSection(r, t.stop, t.stationName, t.encounter);
        sec.tapes.push({
          signalId: t.signalId,
          title: t.title,
          routeId: r,
          stop: t.stop,
          stationName: t.stationName,
          freq: t.freq,
          transcript: t.transcript,
          gt: t.gt,
        });
      }
    }
  }

  let totalAnomalies = 0;
  let totalEchoes = 0;
  let totalPrints = 0;
  let totalTapes = 0;

  const stops = Array.from(sections.values()).map((sec) => {
    sec.itemCount = sec.anomalies.length + sec.echoes.length + sec.prints.length + sec.tapes.length;
    totalAnomalies += sec.anomalies.length;
    totalEchoes += sec.echoes.length;
    totalPrints += sec.prints.length;
    totalTapes += sec.tapes.length;
    return sec;
  });

  const chronologyKnown = stops.every(s => s.encounter !== undefined);
  if (chronologyKnown) stops.sort((a, b) => a.encounter! - b.encounter!);
  if (chronologyKnown && report.notebook?.routes?.length) {
    routesVisited.push(...report.notebook.routes);
  } else {
    for (const s of stops) {
      if (chronologyKnown ? routesVisited.at(-1) !== s.routeId : !routesVisited.includes(s.routeId)) routesVisited.push(s.routeId);
    }
  }
  if (routesVisited.length === 0) {
    routesVisited.push(report.routeId);
  }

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
    chronologyKnown,
    routesVisited,
    filed: report.filed,
    stops,
    totalAnomalies,
    totalEchoes,
    totalPrints,
    totalTapes,
    hasNotebookMetadata,
    historicalNote,
  };
}

/** Extracts compact, serializable ride-owned Polaroid metadata for `RideReport.notebook.prints`. */
export function buildNotebookPrintEntries(
  photos: readonly PolaroidPhoto[],
  rideId: string
): RideReportPrintEntry[] {
  return photos
    .filter((p) => p.developed && p.source !== 'freeplay' && (!p.rideId || p.rideId === rideId))
    .map((p) => ({
      id: p.id,
      encounter: p.encounter,
      routeId: p.routeId,
      stop: p.stop || '',
      ...(p.stationName ? { stationName: p.stationName } : {}),
      carIndex: p.carIndex,
      ...(p.anomalyName ? { anomalyName: p.anomalyName } : {}),
      ...(p.description ? { description: p.description } : {}),
      caught: [...p.caught],
      hasAnomalyInFrustum: Boolean(p.hasAnomalyInFrustum),
    }));
}

/** Extracts compact, serializable ride-owned EVP tape metadata for `RideReport.notebook.tapes`. */
export function buildNotebookTapeEntries(
  tapes: readonly EvpTape[],
  fallbackRouteId: RouteCode
): RideReportTapeEntry[] {
  return tapes.map((t) => ({
    signalId: t.signalId,
    encounter: t.encounter,
    title: t.title,
    routeId: isRouteCode(t.routeId) ? t.routeId : fallbackRouteId,
    stop: t.stop || '',
    ...(t.stationName ? { stationName: t.stationName } : {}),
    freq: t.freq,
    transcript: t.transcript,
    gt: Number.isFinite(t.gt) && t.gt >= 0 ? Number(t.gt.toFixed(2)) : 0,
  }));
}
