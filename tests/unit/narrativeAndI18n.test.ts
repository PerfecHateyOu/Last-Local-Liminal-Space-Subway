import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { MASK_DIALOGUES } from '../../src/constants';
import { ECHOES, ECHO_CATEGORY_LABELS } from '../../src/game/echoes';
import { ENDINGS, ENDING_IDS, endingText } from '../../src/game/endings';
import { PSYCH_ENTRIES, PSYCH_IDS } from '../../src/game/psychLog';
import { routeManager } from '../../src/game/routeManager';
import { getAllTranslationKeys, hasTranslationKey, t } from '../../src/i18n';

const ROOT = path.resolve(import.meta.dirname, '../..');

const ALLOWED_ROUTE_TOKENS = new Set([
  'line',
  'origin',
  'originShort',
  'terminus',
  'terminusSign',
  'opposite',
  'bait',
  'street',
  'area',
  's2',
  's4',
  's5',
  's7',
  's10',
  's11',
]);

describe('Phase 1 + 2A — Narrative polish, i18n foundation & repo hygiene', () => {
  test('contains zero // DRAFT markers in production narrative tables', () => {
    const narrativeFiles = [
      'src/constants.ts',
      'src/game/cutscenes.ts',
      'src/game/endings.ts',
      'src/game/echoes.ts',
      'src/game/psychLog.ts',
      'src/game/evpManager.ts',
      'src/i18n/en.json',
    ];
    for (const rel of narrativeFiles) {
      const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(text).not.toMatch(/\/\/\s*DRAFT\b/i);
    }
  });

  test('preserves MASK_DIALOGUES pool structure, uniqueness, and suspicion gating', () => {
    expect(MASK_DIALOGUES).toHaveLength(3);
    const expectedNeedsSus = [1, 1, 0];

    MASK_DIALOGUES.forEach((tierSet, tierIdx) => {
      expect(tierSet).toHaveLength(8);
      const uniqueLines = new Set(tierSet.map((d) => d.line));
      expect(uniqueLines.size).toBe(8);
      expect(tierSet.filter((d) => d.needsSus).length).toBe(expectedNeedsSus[tierIdx]);

      for (const entry of tierSet) {
        expect(entry.who === 0 || entry.who === 1).toBe(true);
        expect(entry.line.trim().length).toBeGreaterThan(0);
        expect(entry.calm.trim().length).toBeGreaterThan(0);
        expect(entry.off).toHaveLength(2);
        expect(entry.off[0].trim().length).toBeGreaterThan(0);
        expect(entry.off[1].trim().length).toBeGreaterThan(0);
      }
    });
  });

  test('validates all i18n keys are non-empty and contain only known route placeholders', () => {
    const keys = getAllTranslationKeys('en');
    expect(keys.length).toBeGreaterThanOrEqual(8 * 4 + 4 + 13 * 3 + 13 * 2);

    for (const key of keys) {
      expect(hasTranslationKey(key, 'en')).toBe(true);
      const value = t(key);
      expect(value.trim().length).toBeGreaterThan(0);

      for (const match of value.matchAll(/\{([a-zA-Z0-9_]+)\}/g)) {
        const token = match[1];
        expect(ALLOWED_ROUTE_TOKENS.has(token)).toBe(true);
      }
    }

    // Verify optional param interpolation leaves route placeholders intact
    const interpolated = t('endings.exposed.narrative', { unusedParam: 'ok' });
    expect(interpolated).toContain('{terminus}');
  });

  test('migrated endings, Echoes, and Psych Log resolve cleanly across G, L, and 7 routes', () => {
    for (const routeId of ['G', 'L', '7'] as const) {
      routeManager.setRoute(routeId);
      for (const id of ENDING_IDS) {
        const def = ENDINGS[id];
        expect(def.title.trim().length).toBeGreaterThan(0);
        expect(def.badge.trim().length).toBeGreaterThan(0);
        const { narrative, summary } = endingText(def);
        expect(narrative).not.toMatch(/\{[a-zA-Z0-9_]+\}/);
        expect(summary).not.toMatch(/\{[a-zA-Z0-9_]+\}/);
      }
    }
    routeManager.reset();

    expect(Object.values(ECHO_CATEGORY_LABELS).every((v) => v.trim().length > 0)).toBe(true);
    expect(ECHOES).toHaveLength(13);
    for (const echo of ECHOES) {
      expect(echo.title.trim().length).toBeGreaterThan(0);
      expect(echo.where.trim().length).toBeGreaterThan(0);
      expect(echo.body.trim().length).toBeGreaterThan(0);
    }

    expect(PSYCH_IDS).toHaveLength(13);
    for (const id of PSYCH_IDS) {
      expect(PSYCH_ENTRIES[id].title.trim().length).toBeGreaterThan(0);
      expect(PSYCH_ENTRIES[id].note.trim().length).toBeGreaterThan(0);
    }
  });

  test('enforces Phase 1 repo hygiene: GDD present, no leaked aistudio scratch dir, no orphaned character GLBs', () => {
    expect(fs.existsSync(path.join(ROOT, 'docs/GDD.md'))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'public/assets/aistudio'))).toBe(false);

    const charDir = path.join(ROOT, 'public/models/characters');
    const manifest = JSON.parse(fs.readFileSync(path.join(charDir, 'manifest.json'), 'utf8')) as {
      models: Record<string, { file: string }>;
    };
    const referencedFiles = new Set(Object.values(manifest.models).map((m) => m.file));
    const actualGlbs = fs.readdirSync(charDir).filter((f) => f.endsWith('.glb'));

    expect(actualGlbs.length).toBeGreaterThan(0);
    for (const glb of actualGlbs) {
      expect(referencedFiles.has(glb)).toBe(true);
    }
  });
});
