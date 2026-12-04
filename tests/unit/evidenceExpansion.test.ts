import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { entryState, loadArchive, recordRide } from '../../src/game/psychLog';
import { loadPersistentPolaroids, persistThumbnails, POLAROID_STORAGE_KEY } from '../../src/game/polaroidManager';
import { practice } from '../../src/game/practice';
import { resetSaveManagerStateForTests } from '../../src/game/saveManager';
import type { PolaroidPhoto, StopLogRecord } from '../../src/types';

function installLocalStorageMock() {
  const map = new Map<string, string>();
  const mock = {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
  };
  const had = typeof localStorage !== 'undefined';
  const prev = had ? localStorage : undefined;
  (globalThis as unknown as { localStorage: typeof mock }).localStorage = mock;
  return () => {
    if (had) {
      (globalThis as unknown as { localStorage: Storage }).localStorage = prev as Storage;
    } else {
      delete (globalThis as unknown as { localStorage?: Storage }).localStorage;
    }
  };
}

describe('Checkpoint C2-2: Evidence expansion & backward compatibility', () => {
  let restoreStorage: () => void;

  beforeEach(() => {
    resetSaveManagerStateForTests();
    restoreStorage = installLocalStorageMock();
    practice.on = false;
    practice.debugRun = false;
  });

  afterEach(() => {
    restoreStorage();
  });

  it('reads legacy PsychRecord archives without routes/lastStation and appends route/station metadata without duplicates', () => {
    // Legacy record from earlier build
    localStorage.setItem(
      'gtrain-psychlog',
      JSON.stringify({
        adswap: { seen: 2, caught: 1, first: 1700000000000 },
      })
    );

    const legacy = loadArchive();
    expect(entryState(legacy.adswap)).toBe('documented');
    expect(legacy.adswap.routes).toBeUndefined();

    const stopLog: StopLogRecord[] = [
      {
        stop: 4,
        name: 'Classon Av',
        type: 'real',
        anoms: [
          { id: 'adswap', desc: 'Misprinted overhead card', hit: true, via: 'flag' },
          { id: 'faceturn', desc: 'Woman turned too far', hit: false },
        ],
        fps: [],
      },
    ];

    const resG = recordRide(stopLog, 1710000000000, 'G');
    expect(resG.archive.adswap.seen).toBe(3);
    expect(resG.archive.adswap.caught).toBe(2);
    expect(resG.archive.adswap.routes).toEqual(['G']);
    expect(resG.archive.adswap.lastStation).toBe('Classon Av');
    expect(entryState(resG.archive.faceturn)).toBe('unconfirmed');
    expect(resG.archive.faceturn.routes).toEqual(['G']);

    // Second ride on L line adds 'L' without duplicating 'G'
    const resL = recordRide(stopLog, 1710000010000, 'L');
    expect(resL.archive.adswap.routes).toEqual(['G', 'L']);
    const resGAgain = recordRide(stopLog, 1710000020000, 'G');
    expect(resGAgain.archive.adswap.routes).toEqual(['G', 'L']);
  });

  it('strictly excludes Free Play prints from persistent Story Polaroid storage while keeping Story prints', async () => {
    const storyPhoto: PolaroidPhoto = {
      id: 'story_1',
      timestamp: 12,
      dataUrl: '',
      carIndex: 1,
      routeId: 'G',
      segIdx: 1,
      stop: '3',
      stationName: 'Clinton–Washington Avs',
      source: 'story',
      developed: true,
      framed: [{ id: 'adswap', desc: 'Misprint' }],
      caught: ['Misprint'],
      hasAnomalyInFrustum: true,
      anomalyName: 'Misprint',
      exposureQuality: 95,
    };

    const freePlayPhoto: PolaroidPhoto = {
      ...storyPhoto,
      id: 'fp_1',
      source: 'freeplay',
      hasAnomalyInFrustum: false,
      caught: [],
      anomalyName: undefined,
    };

    await persistThumbnails([freePlayPhoto]);
    expect(localStorage.getItem(POLAROID_STORAGE_KEY)).toBeNull();

    await persistThumbnails([freePlayPhoto, storyPhoto]);
    const saved = loadPersistentPolaroids();
    expect(saved.length).toBe(1);
    expect(saved[0].id).toBe('story_1');
    expect(saved[0].source).toBe('story');
    expect(saved[0].stationName).toBe('Clinton–Washington Avs');
    // Private framing array is stripped on persist
    expect(saved[0].framed).toEqual([]);
  });
});
