/**
 * Endings (Operation Skyward, Phase 3).
 *
 * Endings are earned by how you rode: composure (peak Suspicion), sanity, accuracy, the
 * restraint, the False Stop Trials and the tapes you recorded. The exit you take at Court Sq
 * only decides which earned ending you walk into; the menu never says what's open.
 *
 * Checked in priority order; the first match wins. `resolveEnding` is a pure function of an
 * `EndingSummary`, so the rules are testable without the 3D scene.
 */
import { offRecord } from './practice';
import { endingsForStorage, safeReadJson, safeWriteJson } from './saveManager';
import { normalizeEndings } from './saveShapes';
import type { GameEngine } from './gameState';
import { evp } from './evpManager';
import { SUS } from '../constants';

export type EndingId =
  | 'secret_mask'
  | 'eternal_commute'
  | 'signal_archivist'
  | 'skyward_void'
  | 'dawn_horizon'
  | 'exposed'
  | 'collapse'
  | 'civilian_extraction';

export type ExitChoice = 'escalators' | 'lower_level' | 'surface_hatch';

import { fillRoute } from './routeText';
import { t } from '../i18n';

export interface EndingDefinition {
  id: EndingId;
  priority: number;
  title: string;
  badge: string;
  narrative: string;
  /** Shown in the archive only once this ending has been reached. */
  summary: string;
}

/** An ending's narrative and summary with the current route's place names (see routeText.ts). */
export function endingText(def: EndingDefinition): { narrative: string; summary: string } {
  return { narrative: fillRoute(def.narrative), summary: fillRoute(def.summary) };
}

/** Everything an ending depends on, taken from the engine when the ride ends. */
export interface EndingSummary {
  peak: number;
  interventions: number;
  /** Stops where a False Stop Trial happened. */
  trialStops: number[];
  /** Sanity Retained, 0–100. */
  sanPct: number;
  /** Anomaly accuracy, 0–100 (100 when the ride had no anomalies). */
  accPct: number;
  restraintOK: boolean;
  tapes: string[];
  exit: ExitChoice;
}

/** Composure threshold for the quieter endings: half the intervention threshold. */
export const COMPOSED_PEAK = SUS.intervene / 2;

function endingDef(id: EndingId, priority: number): EndingDefinition {
  return {
    id,
    priority,
    title: t(`endings.${id}.title`),
    badge: t(`endings.${id}.badge`),
    narrative: t(`endings.${id}.narrative`),
    summary: t(`endings.${id}.summary`),
  };
}

export const ENDINGS: Record<EndingId, EndingDefinition> = {
  secret_mask: endingDef('secret_mask', 1),
  eternal_commute: endingDef('eternal_commute', 2),
  signal_archivist: endingDef('signal_archivist', 3),
  skyward_void: endingDef('skyward_void', 4),
  dawn_horizon: endingDef('dawn_horizon', 5),
  exposed: endingDef('exposed', 6),
  collapse: endingDef('collapse', 7),
  civilian_extraction: endingDef('civilian_extraction', 8),
};

export const ENDING_IDS = (Object.keys(ENDINGS) as EndingId[]).sort((a, b) => ENDINGS[a].priority - ENDINGS[b].priority);

/** The bait False Stop at 21 St. */
const BAIT_STOP = 12;

export function resolveEnding(s: EndingSummary): EndingDefinition {
  const noTrials = s.trialStops.length === 0;
  if (s.peak === 0) return ENDINGS.secret_mask;
  if (s.trialStops.includes(BAIT_STOP) || s.sanPct < 30) return ENDINGS.eternal_commute;
  if (s.exit === 'lower_level' && s.tapes.length >= 2 && s.accPct >= 75 && s.peak <= COMPOSED_PEAK) {
    return ENDINGS.signal_archivist;
  }
  if (s.exit === 'surface_hatch' && s.restraintOK && noTrials && s.interventions === 0) {
    return ENDINGS.skyward_void;
  }
  if (s.exit === 'escalators' && s.restraintOK && noTrials && s.tapes.includes('conductor') && s.sanPct >= 60) {
    return ENDINGS.dawn_horizon;
  }
  if (s.interventions > 0) return ENDINGS.exposed;
  if (!noTrials) return ENDINGS.collapse;
  return ENDINGS.civilian_extraction;
}

export function endingSummary(G: GameEngine): EndingSummary {
  const total = G.acc.correct + G.acc.miss;
  return {
    peak: G.peak,
    interventions: G.interventions,
    trialStops: G.trials.map((t) => t.stop),
    sanPct: G.getSanityScore(),
    accPct: total > 0 ? Math.round((100 * G.acc.correct) / total) : 100,
    restraintOK: G.restraintOK,
    tapes: evp.tapes.map((t) => t.signalId),
    exit: G.finalExitChoice ?? 'escalators',
  };
}

// --- Archive (kept on the device; cleared by Erase saved progress) ---

export const ENDINGS_ARCHIVE_KEY = 'gtrain-endings';
/** Key used by the first Phase 3 build; read once and migrated. */
export const LEGACY_ENDINGS_ARCHIVE_KEY = 'courtSq_endingsArchive';

export interface EndingArchiveEntry {
  id: EndingId;
  discoveredAt: number;
  count: number;
}

export type EndingsArchive = Partial<Record<EndingId, EndingArchiveEntry>>;

export function loadEndingsArchive(): EndingsArchive {
  return normalizeEndings(
    safeReadJson<unknown>(ENDINGS_ARCHIVE_KEY, null),
    safeReadJson<unknown>(LEGACY_ENDINGS_ARCHIVE_KEY, null),
    Date.now()
  );
}

export function recordEndingToArchive(id: EndingId): EndingsArchive {
  const archive = loadEndingsArchive();
  if (offRecord()) return archive; // practice runs don't discover endings
  const existing = archive[id];
  archive[id] = { id, discoveredAt: existing?.discoveredAt ?? Date.now(), count: (existing?.count ?? 0) + 1 };
  const primary = safeReadJson<unknown>(ENDINGS_ARCHIVE_KEY, null);
  const next = endingsForStorage(primary, archive, id);
  const res = safeWriteJson(ENDINGS_ARCHIVE_KEY, next);
  // Keep legacy data while any discovery still depends on a fallback.
  if (res.ok && Object.keys(archive).every(key => next[key] === archive[key as EndingId])) {
    try {
      localStorage.removeItem(LEGACY_ENDINGS_ARCHIVE_KEY);
    } catch {
      /* ignore */
    }
  }
  return archive;
}

