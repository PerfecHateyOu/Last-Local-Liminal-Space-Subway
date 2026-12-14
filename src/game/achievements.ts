/**
 * Investigation Achievements & Career Milestones (16 Achievements)
 * Persisted in localStorage (`gtrain-achievements`) and displayed in Case Files.
 * Localized via src/i18n/en.json.
 */
import { t } from '../i18n';
import { offRecord } from './practice';
import { safeReadJson, safeWriteJson } from './saveManager';

export type AchievementId =
  | 'first_anomaly'
  | 'photo_evidence'
  | 'tuning_pro'
  | 'broadcaster_lore'
  | 'iron_composure'
  | 'trestle_cross'
  | 'loop_breaker'
  | 'master_archivist'
  | 'echo_collector'
  | 'restraint_iron'
  | 'nightmare_survivor'
  | 'zero_false_flags'
  | 'all_lines_rider'
  | 'full_manifest'
  | 'no_traps'
  | 'all_endings';

export interface AchievementDef {
  id: AchievementId;
  readonly title: string;
  category: 'observation' | 'signals' | 'composure' | 'survival';
  readonly description: string;
  badge: string;
  /** Named after something the game keeps hidden (the secret ending): no name until earned. */
  secret?: boolean;
}

function makeAchievement(
  id: AchievementId,
  category: AchievementDef['category'],
  badge: string,
  secret?: boolean
): AchievementDef {
  return {
    id,
    category,
    badge,
    secret,
    get title() {
      return t(`achievements.${id}.title`);
    },
    get description() {
      return t(`achievements.${id}.description`);
    },
  };
}

export const ACHIEVEMENTS: Record<AchievementId, AchievementDef> = {
  first_anomaly: makeAchievement('first_anomaly', 'observation', 'FLAG'),
  photo_evidence: makeAchievement('photo_evidence', 'observation', 'PHOTO'),
  tuning_pro: makeAchievement('tuning_pro', 'signals', 'EVP'),
  broadcaster_lore: makeAchievement('broadcaster_lore', 'signals', 'RADIO'),
  iron_composure: makeAchievement('iron_composure', 'composure', 'MASK', true),
  trestle_cross: makeAchievement('trestle_cross', 'survival', 'VISTA'),
  loop_breaker: makeAchievement('loop_breaker', 'survival', 'ESCAPE'),
  master_archivist: makeAchievement('master_archivist', 'observation', 'DOSSIER'),
  echo_collector: makeAchievement('echo_collector', 'observation', 'ECHO'),
  restraint_iron: makeAchievement('restraint_iron', 'composure', 'HOLD'),
  nightmare_survivor: makeAchievement('nightmare_survivor', 'survival', '11:47'),
  zero_false_flags: makeAchievement('zero_false_flags', 'observation', 'SHARP'),
  all_lines_rider: makeAchievement('all_lines_rider', 'signals', 'GL7'),
  full_manifest: makeAchievement('full_manifest', 'observation', 'CAST'),
  no_traps: makeAchievement('no_traps', 'survival', 'DOORS'),
  all_endings: makeAchievement('all_endings', 'survival', 'FINALE', true),
};

export const ACHIEVEMENT_IDS = Object.keys(ACHIEVEMENTS) as AchievementId[];

const ACHIEVEMENTS_STORAGE_KEY = 'gtrain-achievements';

export interface UnlockedAchievements {
  [id: string]: {
    unlockedAt: number;
  };
}

export function loadAchievements(): UnlockedAchievements {
  const parsed = safeReadJson<UnlockedAchievements>(ACHIEVEMENTS_STORAGE_KEY, {});
  return parsed && typeof parsed === 'object' ? parsed : {};
}

export function unlockAchievement(id: AchievementId): boolean {
  if (offRecord()) return false; // practice runs don't earn badges
  const current = loadAchievements();
  if (current[id]) return false; // already unlocked
  current[id] = { unlockedAt: Date.now() };
  return safeWriteJson(ACHIEVEMENTS_STORAGE_KEY, current).ok;
}

export function hasAchievement(id: AchievementId): boolean {
  const current = loadAchievements();
  return !!current[id];
}
