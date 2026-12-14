/**
 * Psychological Log: a case file of the anomaly types you've witnessed, kept across rides on
 * this device.
 *
 * Each of the 13 anomaly types has one entry. An entry moves through three states:
 *   - redacted:    never witnessed (only its class shows)
 *   - unconfirmed: it happened in front of you, but you've never caught it
 *   - documented:  caught at least once (the full note shows)
 *
 * The log is only shown on the end-of-ride report, after scoring, so it never acts as an
 * oracle during play.
 */
import { offRecord } from './practice';
import { safeReadJson, safeWriteJson } from './saveManager';
import type { StopLogRecord } from '../types';
import { t, type TranslationCatalog } from '../i18n';

export interface PsychEntryDef {
  title: string;
  /** Sanity tier whose pool the anomaly comes from (0 High … 3 Critical); shown as a class. */
  tier: number;
  note: string;
}

type PsychEntryId = keyof TranslationCatalog['psychLog'];

function psychEntry(id: PsychEntryId, tier: number): PsychEntryDef {
  return {
    title: t(`psychLog.${id}.title`),
    tier,
    note: t(`psychLog.${id}.note`),
  };
}

/** One entry per anomaly id in the catalog (anomalyManager.ts), in catalog order. */
export const PSYCH_ENTRIES: Record<string, PsychEntryDef> = {
  adswap: psychEntry('adswap', 0),
  sticker: psychEntry('sticker', 0),
  lighttemp: psychEntry('lighttemp', 0),
  stare: psychEntry('stare', 0),
  mapstop: psychEntry('mapstop', 1),
  adcolor: psychEntry('adcolor', 1),
  moved: psychEntry('moved', 1),
  extra: psychEntry('extra', 1),
  nearword: psychEntry('nearword', 2),
  faceturn: psychEntry('faceturn', 2),
  momface: psychEntry('momface', 3),
  dadanswer: psychEntry('dadanswer', 3),
  empty: psychEntry('empty', 3),
};

export const PSYCH_IDS = Object.keys(PSYCH_ENTRIES);
export const PSYCH_CLASS = ['I', 'II', 'III', 'IV'];

export interface PsychRecord {
  seen: number;
  caught: number;
  /** Date first witnessed (ms). */
  first: number;
  /** Optional transit lines where this anomaly was witnessed (backward compatible with legacy saves). */
  routes?: Array<'G' | 'L' | '7'>;
  /** Optional last station name where witnessed. */
  lastStation?: string;
}
export type PsychArchive = Record<string, PsychRecord>;

export interface PsychRideEntry {
  id: string;
  stop: string;
  desc: string;
  hit: boolean;
  /** First time this type was ever witnessed on this device. */
  isNew: boolean;
  /** First time this type was ever caught (it was witnessed before but never caught). */
  confirmed: boolean;
}

export interface PsychLogResult {
  ride: PsychRideEntry[];
  archive: PsychArchive;
}

export type PsychState = 'redacted' | 'unconfirmed' | 'documented';

export function entryState(rec: PsychRecord | undefined): PsychState {
  if (!rec || rec.seen === 0) return 'redacted';
  return rec.caught > 0 ? 'documented' : 'unconfirmed';
}

const KEY = 'gtrain-psychlog';

export function loadArchive(): PsychArchive {
  const raw = safeReadJson<unknown>(KEY, {});
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as PsychArchive) : {};
}

function saveArchive(a: PsychArchive) {
  safeWriteJson(KEY, a);
}

/** Fold this ride's anomalies into the archive and return what to show on the report. */
export function recordRide(
  stopLog: StopLogRecord[],
  now = Date.now(),
  routeId?: 'G' | 'L' | '7'
): PsychLogResult {
  const archive = loadArchive();
  const ride: PsychRideEntry[] = [];

  for (const r of stopLog) {
    for (const a of r.anoms) {
      if (!a.id || !PSYCH_ENTRIES[a.id]) continue;
      const prev = archive[a.id];
      if (offRecord()) {
        // Practice runs list what happened but leave the Case Files as they were.
        ride.push({ id: a.id, stop: `${r.stop}${r.b ? 'b' : ''}`, desc: a.desc, hit: a.hit, isNew: false, confirmed: false });
        continue;
      }
      const isNew = !prev;
      const rec: PsychRecord = prev ? { ...prev } : { seen: 0, caught: 0, first: now };
      const confirmed = !isNew && a.hit && rec.caught === 0;
      rec.seen++;
      if (a.hit) rec.caught++;
      if (routeId) {
        const prevRoutes = Array.isArray(rec.routes) ? rec.routes : [];
        if (!prevRoutes.includes(routeId)) {
          rec.routes = [...prevRoutes, routeId];
        }
      }
      if (r.name) {
        rec.lastStation = r.name;
      }
      archive[a.id] = rec;
      ride.push({ id: a.id, stop: `${r.stop}${r.b ? 'b' : ''}`, desc: a.desc, hit: a.hit, isNew, confirmed });
    }
  }

  if (!offRecord()) saveArchive(archive);
  return { ride, archive };
}
