/**
 * On-record Campaign Act Checkpoints for Last Local.
 *
 * Automatically records an atomic checkpoint at Act boundaries during real
 * Story Mode rides (Chapter II at Stop 6 Myrtle-Willoughby Safe Haven, and
 * Chapter III at Stop 10 Nassau Av arrival). Never written in Free Play,
 * Practice, or Debug runs. Cleared upon completing a ride or starting fresh.
 */
import { offRecord } from './practice';
import { safeReadJson, safeWriteJson } from './saveManager';
import type { TrialRecord } from '../types';

export const CAMPAIGN_CHECKPOINT_KEY = 'gtrain-campaign-checkpoint';

export interface CampaignCheckpoint {
  /** Act boundary reached: 2 = Chapter II (Stop 6 Safe Haven), 3 = Chapter III (Stop 10 Nassau Av). */
  chapter: 2 | 3;
  /** Next segment index in SEGS to resume from (6 = Stop 6b / Act II start, 10 = Stop 11 Greenpoint). */
  segIdx: number;
  /** Transit line active when checkpoint was saved. */
  routeId: 'G' | 'L' | '7';
  nightmare: boolean;
  rideSeed: number;
  rideId: string;
  san: number;
  sus: number;
  peak: number;
  interventions: number;
  acc: { correct: number; fp: number; miss: number };
  trials: TrialRecord[];
  stationLabel: string;
  savedAt: number;
}

function isValidCheckpoint(raw: unknown): raw is CampaignCheckpoint {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const c = raw as Record<string, unknown>;
  if (c.chapter !== 2 && c.chapter !== 3) return false;
  if (typeof c.segIdx !== 'number' || !Number.isInteger(c.segIdx) || c.segIdx < 0 || c.segIdx > 12) return false;
  if (c.routeId !== 'G' && c.routeId !== 'L' && c.routeId !== '7') return false;
  if (typeof c.nightmare !== 'boolean') return false;
  if (typeof c.rideSeed !== 'number' || !Number.isFinite(c.rideSeed)) return false;
  if (typeof c.rideId !== 'string' || !c.rideId.length) return false;
  if (typeof c.san !== 'number' || !Number.isFinite(c.san) || c.san < 0 || c.san > 100) return false;
  if (typeof c.sus !== 'number' || !Number.isFinite(c.sus) || c.sus < 0 || c.sus > 100) return false;
  if (typeof c.peak !== 'number' || !Number.isFinite(c.peak) || c.peak < 0 || c.peak > 100) return false;
  if (typeof c.interventions !== 'number' || !Number.isSafeInteger(c.interventions) || c.interventions < 0) return false;
  if (!c.acc || typeof c.acc !== 'object' || Array.isArray(c.acc)) return false;
  const acc = c.acc as Record<string, unknown>;
  if (
    typeof acc.correct !== 'number' ||
    typeof acc.fp !== 'number' ||
    typeof acc.miss !== 'number' ||
    !Number.isSafeInteger(acc.correct) ||
    !Number.isSafeInteger(acc.fp) ||
    !Number.isSafeInteger(acc.miss) ||
    acc.correct < 0 ||
    acc.fp < 0 ||
    acc.miss < 0
  ) {
    return false;
  }
  if (!Array.isArray(c.trials)) return false;
  if (typeof c.stationLabel !== 'string' || !c.stationLabel.length) return false;
  if (typeof c.savedAt !== 'number' || !Number.isFinite(c.savedAt) || c.savedAt < 0) return false;
  return true;
}

export function loadCampaignCheckpoint(): CampaignCheckpoint | null {
  const raw = safeReadJson<unknown>(CAMPAIGN_CHECKPOINT_KEY, null);
  return isValidCheckpoint(raw) ? raw : null;
}

export function saveCampaignCheckpoint(
  cp: Omit<CampaignCheckpoint, 'savedAt'> & { savedAt?: number },
  opts?: { freePlay?: boolean }
): boolean {
  if (opts?.freePlay || offRecord()) return false;
  const payload: CampaignCheckpoint = {
    ...cp,
    acc: {
      correct: Math.max(0, Math.floor(cp.acc.correct)),
      fp: Math.max(0, Math.floor(cp.acc.fp)),
      miss: Math.max(0, Math.floor(cp.acc.miss)),
    },
    trials: cp.trials.map((t) => ({ stop: t.stop, depth: t.depth, clean: !!t.clean })),
    savedAt: typeof cp.savedAt === 'number' && Number.isFinite(cp.savedAt) ? cp.savedAt : Date.now(),
  };
  if (!isValidCheckpoint(payload)) return false;
  return safeWriteJson(CAMPAIGN_CHECKPOINT_KEY, payload).ok;
}

export function clearCampaignCheckpoint(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(CAMPAIGN_CHECKPOINT_KEY);
    }
  } catch {
    /* ignore */
  }
}

export function hasCampaignCheckpoint(): boolean {
  return loadCampaignCheckpoint() !== null;
}

export { isValidCheckpoint as isValidCampaignCheckpoint };
