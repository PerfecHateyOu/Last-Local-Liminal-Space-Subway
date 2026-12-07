import { beforeEach, describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import {
  ECHOES,
  ECHO_IDS,
  ECHOES_STORAGE_KEY,
  RideEchoTracker,
  buildEchoWorldProps,
  countDiscoveredEchoes,
  echoIdFromTid,
  echoTidOf,
  isEchoTid,
  loadEchoArchive,
  recordEchoDiscovery,
} from '../../src/game/echoes';
import { practice } from '../../src/game/practice';
import { ensureSaveCompatibility, resetSaveManagerStateForTests, SAVE_META_KEY, SAVE_SCHEMA_VERSION } from '../../src/game/saveManager';

describe('Phase 1 — Echoes discovery, persistence, and 3D prop budget', () => {
  beforeEach(() => {
    localStorage.clear();
    practice.on = false;
    practice.debugRun = false;
    resetSaveManagerStateForTests();
  });

  test('defines exactly 13 unique Echoes distributed across Cars A, B, and C and all 4 lore categories', () => {
    expect(ECHOES).toHaveLength(13);
    expect(new Set(ECHO_IDS).size).toBe(13);

    const byCar = { 0: 0, 1: 0, 2: 0 };
    const categories = new Set<string>();
    for (const e of ECHOES) {
      byCar[e.carIndex]++;
      categories.add(e.category);
      expect(e.title.length).toBeGreaterThan(2);
      expect(e.where.length).toBeGreaterThan(4);
      expect(e.body.length).toBeGreaterThan(20);
      expect(isEchoTid(echoTidOf(e.id))).toBe(true);
      expect(echoIdFromTid(echoTidOf(e.id))).toBe(e.id);
    }

    expect(byCar[0]).toBeGreaterThanOrEqual(3); // Car A
    expect(byCar[1]).toBeGreaterThanOrEqual(4); // Car B
    expect(byCar[2]).toBeGreaterThanOrEqual(3); // Car C
    expect(categories).toEqual(new Set(['belonging', 'memory', 'maintenance', 'incident']));
    expect(echoIdFromTid('echo:nonexistent')).toBeNull();
    expect(isEchoTid('win:0')).toBe(false);
  });

  test('persists discoveries without creating duplicate archive entries or duplicate ride discoveries', () => {
    const first = recordEchoDiscovery('expired_transfer', {
      routeId: 'G',
      stopName: 'Fulton St',
      now: 1700000000000,
    });
    expect(first.valid).toBe(true);
    expect(first.isNew).toBe(true);
    expect(first.saved).toBe(true);
    expect(countDiscoveredEchoes()).toBe(1);

    // Re-discovering in another ride increments count without duplicating keys
    const second = recordEchoDiscovery('expired_transfer', {
      routeId: 'L',
      stopName: 'Bedford Av',
      now: 1700000050000,
    });
    expect(second.isNew).toBe(false);
    expect(second.saved).toBe(true);
    const archive = loadEchoArchive();
    expect(Object.keys(archive)).toEqual(['expired_transfer']);
    expect(archive.expired_transfer.first).toBe(1700000000000);
    expect(archive.expired_transfer.count).toBe(2);
    expect(countDiscoveredEchoes(archive)).toBe(1);

    // Per-ride tracker deduplicates strictly
    const tracker = new RideEchoTracker();
    const def = ECHOES[0];
    const r1 = tracker.record(def, { stop: '2', t: 18.5, isNew: true });
    const r2 = tracker.record(def, { stop: '3', t: 54.0, isNew: false });
    expect(r1.added).toBe(true);
    expect(r2.added).toBe(false);
    expect(tracker.list()).toHaveLength(1);
  });

  test('does not persist discoveries during off-record rides (practice, debug, or Free Play)', () => {
    practice.on = true;
    const p = recordEchoDiscovery('child_mitten', { routeId: 'G', stopName: 'Classon Av' });
    expect(p.valid).toBe(true);
    expect(p.saved).toBe(false);
    expect(countDiscoveredEchoes()).toBe(0);

    practice.on = false;
    const fp = recordEchoDiscovery('trestle_memo', { forceOffRecord: true });
    expect(fp.valid).toBe(true);
    expect(fp.saved).toBe(false);
    expect(countDiscoveredEchoes()).toBe(0);

    const bad = recordEchoDiscovery('not_a_real_echo');
    expect(bad.valid).toBe(false);
    expect(bad.saved).toBe(false);
  });

  test('ignores corrupt or unknown stored Echo entries safely', () => {
    localStorage.setItem(ECHOES_STORAGE_KEY, '{corrupt json');
    expect(loadEchoArchive()).toEqual({});

    localStorage.setItem(
      ECHOES_STORAGE_KEY,
      JSON.stringify({
        expired_transfer: { first: 12345, count: 1, routeId: 'G', stopName: 'Clinton–Washington Avs' },
        unknown_echo: { first: 999, count: 5 },
        doodled_map: 'invalid-shape',
      })
    );
    const loaded = loadEchoArchive();
    expect(Object.keys(loaded)).toEqual(['expired_transfer']);
    expect(loaded.expired_transfer.stopName).toBe('Clinton–Washington Avs');
  });

  test('does not report an Echo as archived when storage persistence fails, and retries cleanly when storage recovers', () => {
    // Enter read-only safe mode to simulate failed archive persistence
    localStorage.setItem(
      SAVE_META_KEY,
      JSON.stringify({ version: SAVE_SCHEMA_VERSION + 1, status: 'ready', migratedAt: 1800000000000 })
    );
    ensureSaveCompatibility();

    const failed = recordEchoDiscovery('expired_transfer', { routeId: 'G', stopName: 'Fulton St' });
    expect(failed.valid).toBe(true);
    expect(failed.saved).toBe(false);
    expect(countDiscoveredEchoes(failed.archive)).toBe(0);
    expect(loadEchoArchive()).toEqual({});

    // Storage recovers -> retry persists cleanly
    localStorage.removeItem(SAVE_META_KEY);
    resetSaveManagerStateForTests();
    const retried = recordEchoDiscovery('expired_transfer', { routeId: 'G', stopName: 'Fulton St' });
    expect(retried.valid).toBe(true);
    expect(retried.saved).toBe(true);
    expect(countDiscoveredEchoes(retried.archive)).toBe(1);
    expect(loadEchoArchive().expired_transfer.count).toBe(1);
  });

  test('builds lightweight 3D world props across Cars A, B, and C with zero PointLights and clean disposal', () => {
    const carA = new THREE.Group();
    const carB = new THREE.Group();
    const carC = new THREE.Group();
    const registered: string[] = [];

    const built = buildEchoWorldProps({
      carA,
      carB,
      carC,
      registerTarget: (_root, tid) => registered.push(tid),
    });

    expect(built.props).toHaveLength(13);
    expect(registered).toHaveLength(13);
    expect(carA.children.length).toBeGreaterThan(0);
    expect(carB.children.length).toBeGreaterThan(0);
    expect(carC.children.length).toBeGreaterThan(0);

    // Zero PointLights added anywhere
    let pointLights = 0;
    for (const g of [carA, carB, carC]) {
      g.traverse((o) => {
        if ((o as THREE.PointLight).isPointLight) pointLights++;
      });
    }
    expect(pointLights).toBe(0);

    built.dispose();
    expect(carA.children).toHaveLength(0);
    expect(carB.children).toHaveLength(0);
    expect(carC.children).toHaveLength(0);
  });
});
