import { expect, test, describe } from 'bun:test';
import { CHAPTERS, SEGS, cloneRuntimeSegment } from '../../src/constants';
import { ENDING_IDS, ENDINGS, resolveEnding, type EndingSummary } from '../../src/game/endings';
import { CHAPTER_START_SEGMENT } from '../../src/game/practice';
import { buildRideReport, isValidRideReport } from '../../src/game/rideReports';
import { RIDE_REPORT_ENDING_IDS, RIDE_REPORT_SCHEMA_VERSION } from '../../src/game/rideReportSchema';
import { ROUTES } from '../../src/game/routeManager';
import { deriveSeededStream } from '../../src/game/seededRng';

describe('Wave 1 Milestone C — Story Contract, Segment Isolation & 24-Scenario Ending Matrix', () => {
  test('Story lines share the canonical stop order and repeated false-stop slot', () => {
    expect(Object.values(ROUTES).map(({ id, stops }) => [id, stops.length - 1, stops[1], stops[13]])).toEqual([
      ['7', 13, 'Times Sq–42nd St', 'Terminal Echo'],
      ['G', 13, 'Hoyt–Schermerhorn', 'Court Sq'],
      ['L', 13, '8th Av', 'Myrtle–Wyckoff Avs'],
    ]);
    expect(SEGS.map(({ stop, b }) => (b ? `${stop}b` : `${stop}`))).toEqual([
      '2', '3', '4', '5', '6', '6b', '7', '8', '9', '10', '11', '12', '13',
    ]);
    expect(CHAPTERS.map(({ startStop, endStop }) => [startStop, endStop])).toEqual([
      [1, 5],
      [6, 10],
      [11, 13],
    ]);
    expect(CHAPTER_START_SEGMENT).toEqual({ 1: 0, 2: 4, 3: 10 });
  });

  test('holds the Story gate, anomaly, and false-door progression invariant', () => {
    expect(SEGS.map(({ anoms }) => anoms)).toEqual([1, 1, 1, 1, 1, 0, 2, 2, 1, 1, 0, 1, 0]);
    expect(SEGS.flatMap(({ stop, b, forced }) => (forced ? [[b ? `${stop}b` : `${stop}`, [...forced]]] : []))).toEqual([
      ['6b', ['mapstop']],
      ['10', ['parent']],
      ['12', ['crit']],
    ]);
    expect(
      SEGS.filter(({ type }) => type === 'false').map(({ stop, b, tick, forgiving, bait }) => [
        b ? `${stop}b` : `${stop}`,
        tick,
        !!forgiving,
        !!bait,
      ])
    ).toEqual([
      ['4', 'doors', true, false],
      ['6b', 'flicker', false, false],
      ['9', 'doors', false, false],
      ['12', 'flicker', false, true],
    ]);
    expect(SEGS.filter(({ type }) => type === 'haven').map(({ stop }) => stop)).toEqual([6]);
    expect(SEGS.filter(({ restraint }) => restraint).map(({ stop }) => stop)).toEqual([11]);
    expect(SEGS.filter(({ final }) => final).map(({ stop }) => stop)).toEqual([13]);
  });

  test('SEGS definitions are deeply frozen and cloneRuntimeSegment isolates mutable per-run state', () => {
    expect(Object.isFrozen(SEGS)).toBe(true);
    for (const seg of SEGS) {
      expect(Object.isFrozen(seg)).toBe(true);
      if (seg.forced) expect(Object.isFrozen(seg.forced)).toBe(true);
      if (seg.mask) expect(Object.isFrozen(seg.mask)).toBe(true);
    }

    const runA = cloneRuntimeSegment(SEGS[5]); // stop 6b with forced: ['mapstop']
    const runB = cloneRuntimeSegment(SEGS[5]);
    runA._masks = [{ t: 10, done: true }];
    runA._screech = true;
    runA._mislead = true;
    runA.forced!.push('extra');

    expect(SEGS[5]._masks).toBeUndefined();
    expect(SEGS[5]._screech).toBeUndefined();
    expect(SEGS[5].forced).toEqual(['mapstop']);
    expect(runB._masks).toBeUndefined();
    expect(runB._screech).toBeUndefined();
    expect(runB.forced).toEqual(['mapstop']);
  });

  test('seeded gameplay streams reproduce identically and remain isolated from cosmetic/passenger streams', () => {
    const sampleGameplay = (seed: number, extraCosmeticDraws: number) => {
      const anom = deriveSeededStream(seed, 'anomalies');
      const dlg = deriveSeededStream(seed, 'dialogue');
      const cosmetic = deriveSeededStream(seed, 'cosmetic');
      const passengers = deriveSeededStream(seed, 'passengers');
      for (let i = 0; i < extraCosmeticDraws; i++) {
        cosmetic.next();
        passengers.next();
      }
      return {
        anomalies: Array.from({ length: 8 }, () => anom.next()),
        dialogue: Array.from({ length: 8 }, () => dlg.next()),
      };
    };

    expect(sampleGameplay(44, 0)).toEqual(sampleGameplay(44, 500));
    expect(sampleGameplay(44, 0)).not.toEqual(sampleGameplay(101, 0));
  });

  test('24-scenario ending matrix (8 endings x 3 routes) resolves through real resolveEnding and produces valid reports', () => {
    expect(RIDE_REPORT_SCHEMA_VERSION).toBe(1);
    expect(ENDING_IDS).toEqual([
      'secret_mask',
      'eternal_commute',
      'signal_archivist',
      'skyward_void',
      'dawn_horizon',
      'exposed',
      'collapse',
      'civilian_extraction',
    ]);
    expect([...RIDE_REPORT_ENDING_IDS].sort()).toEqual([...ENDING_IDS].sort());

    const scenarioInputs: Record<(typeof ENDING_IDS)[number], EndingSummary> = {
      secret_mask: { peak: 0, interventions: 0, trialStops: [], sanPct: 82, accPct: 90, restraintOK: true, tapes: [], exit: 'escalators' },
      eternal_commute: { peak: 25, interventions: 0, trialStops: [12], sanPct: 55, accPct: 70, restraintOK: true, tapes: [], exit: 'escalators' },
      signal_archivist: { peak: 20, interventions: 0, trialStops: [], sanPct: 72, accPct: 80, restraintOK: true, tapes: ['passenger-hoyt', 'conductor'], exit: 'lower_level' },
      skyward_void: { peak: 15, interventions: 0, trialStops: [], sanPct: 75, accPct: 80, restraintOK: true, tapes: [], exit: 'surface_hatch' },
      dawn_horizon: { peak: 15, interventions: 0, trialStops: [], sanPct: 68, accPct: 80, restraintOK: true, tapes: ['conductor'], exit: 'escalators' },
      exposed: { peak: 65, interventions: 1, trialStops: [], sanPct: 55, accPct: 60, restraintOK: true, tapes: [], exit: 'escalators' },
      collapse: { peak: 25, interventions: 0, trialStops: [9], sanPct: 55, accPct: 60, restraintOK: true, tapes: [], exit: 'escalators' },
      civilian_extraction: { peak: 20, interventions: 0, trialStops: [], sanPct: 55, accPct: 50, restraintOK: false, tapes: [], exit: 'escalators' },
    };

    let checked = 0;
    for (const routeId of ['G', 'L', '7'] as const) {
      const route = ROUTES[routeId];
      for (const expectedId of ENDING_IDS) {
        const input = scenarioInputs[expectedId];
        const resolved = resolveEnding(input);
        expect(resolved.id).toBe(expectedId);
        expect(ENDINGS[resolved.id]).toBeDefined();

        const report = buildRideReport({
          completedAt: 1710000000000 + checked * 1000,
          routeId,
          routeName: route.name,
          origin: route.stops[1],
          terminus: route.stops[13],
          durationSec: 420,
          endingId: resolved.id,
          endingBadge: resolved.badge,
          endingTitle: resolved.title,
          endingSummary: resolved.summary,
          nightmare: false,
          filed: true,
          startSanity: 100,
          finalSanity: 10,
          sanityRetainedPct: input.sanPct,
          finalBand: [0, input.restraintOK ? 15 : 9],
          sanSamples: [{ stop: 13, san: 10, lo: 0, hi: 15, pos: input.sanPct / 100 }],
          finalSuspicion: input.peak,
          peakSuspicion: input.peak,
          interventions: input.interventions,
          susLog: [],
          acc: { correct: 8, miss: 2, fp: 0 },
          stopLog: [],
          restraintDone: true,
          restraintOK: input.restraintOK,
          restraintWhy: input.restraintOK ? 'Held' : 'Let go',
          trials: input.trialStops.map((stop) => ({ stop, depth: 1, clean: true })),
          polaroidsTaken: 0,
          polaroidsWithAnomaly: 0,
          evpTapeTitles: input.tapes,
          echoes: [],
          decisions: [],
          events: [],
        });
        expect(isValidRideReport(report)).toBe(true);
        expect(report.endingId).toBe(expectedId);
        expect(report.routeId).toBe(routeId);
        checked++;
      }
    }
    expect(checked).toBe(24);

    // Explicit precedence verification over multi-condition conflicts
    const conflict: EndingSummary = {
      peak: 30,
      interventions: 1,
      trialStops: [9],
      sanPct: 30,
      accPct: 75,
      restraintOK: false,
      tapes: ['conductor', 'passenger-hoyt'],
      exit: 'lower_level',
    };
    expect(resolveEnding(conflict).id).toBe('signal_archivist');
    expect(resolveEnding({ ...conflict, trialStops: [12] }).id).toBe('eternal_commute');
    expect(resolveEnding({ ...conflict, peak: 0, trialStops: [12] }).id).toBe('secret_mask');
  });
});
