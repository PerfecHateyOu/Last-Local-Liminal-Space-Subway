import { describe, expect, test } from 'bun:test';
import { buildRideReport, isValidRideReport, type RideReport } from '../../src/game/rideReports';
import {
  buildNotebookPrintEntries,
  buildNotebookTapeEntries,
  buildServiceNotebook,
} from '../../src/game/serviceNotebook';
import type { PolaroidPhoto } from '../../src/types';

function makePhoto(overrides: Partial<PolaroidPhoto> = {}): PolaroidPhoto {
  return {
    id: 'photo_1',
    rideId: 'ride_current',
    timestamp: 42,
    dataUrl: 'data:image/jpeg;base64,AAAA',
    carIndex: 1,
    routeId: 'G',
    segIdx: 0,
    stop: '2',
    stationName: 'Fulton St',
    source: 'story',
    developed: true,
    framed: [],
    caught: ['The sticker'],
    hasAnomalyInFrustum: true,
    anomalyName: 'The sticker',
    description: 'Caught: The sticker',
    exposureQuality: 92,
    ...overrides,
  };
}

function makeBaseReport(overrides: Partial<Parameters<typeof buildRideReport>[0]> = {}): RideReport {
  return buildRideReport({
    id: 'ride_current',
    completedAt: 1710000000000,
    routeId: 'L',
    routeName: 'L 14th St–Canarsie Express',
    origin: '8th Av',
    terminus: 'Myrtle–Wyckoff Avs',
    durationSec: 210,
    endingId: 'civilian_extraction',
    endingBadge: '[STANDARD: EXTRACTION]',
    endingTitle: 'Civilian Extraction',
    endingSummary: 'An ordinary arrival.',
    nightmare: false,
    filed: true,
    startSanity: 100,
    finalSanity: 78,
    sanityRetainedPct: 78,
    finalBand: [65, 85],
    sanSamples: [{ stop: 2, san: 94, lo: 88, hi: 100, pos: 0.5 }],
    finalSuspicion: 10,
    peakSuspicion: 15,
    interventions: 0,
    susLog: [],
    acc: { correct: 2, miss: 1, fp: 0 },
    stopLog: [
      {
        stop: 2,
        b: false,
        name: 'Fulton St',
        routeId: 'G',
        type: 'real',
        doors: 'stay',
        correct: true,
        anoms: [
          { id: 'sticker', desc: 'A sticker peeled on the glass.', hit: true, via: 'photo' },
          { id: 'adswap', desc: 'Missed ad swap.', hit: false },
        ],
        fps: [],
      },
      {
        stop: 6,
        b: false,
        name: 'Bedford Av',
        routeId: 'L',
        type: 'haven',
        doors: 'off',
        correct: true,
        anoms: [],
        fps: [],
      },
      {
        stop: 6,
        b: true,
        name: 'Bedford Av',
        routeId: 'L',
        type: 'false',
        doors: 'stay',
        correct: true,
        anoms: [{ id: 'mapstop', desc: 'Extra station on the map.', hit: true, via: 'flag' }],
        fps: [],
      },
    ],
    restraintDone: true,
    restraintOK: true,
    restraintWhy: 'Held',
    trials: [],
    polaroidsTaken: 2,
    polaroidsWithAnomaly: 1,
    evpTapeTitles: ['Dispatch, track 2'],
    echoes: [
      {
        id: 'expired_transfer',
        title: 'Expired Transfer',
        category: 'belonging',
        carIndex: 1,
        carLabel: 'Car B',
        where: 'Seat seam',
        stop: '2',
        routeId: 'G',
        stationName: 'Fulton St',
        t: 18,
        isNew: true,
      },
    ],
    decisions: [],
    events: [],
    ...overrides,
  });
}

describe('Wave 2 Milestone E — Service Notebook cross-route & ride-ownership model', () => {
  test('includes G-line Polaroid after mid-ride switch to L, separates 6 vs 6b, and excludes prior-ride and Free Play prints', () => {
    const gPhoto = makePhoto({
      id: 'photo_g_stop2',
      rideId: 'ride_current',
      routeId: 'G',
      stop: '2',
      stationName: 'Fulton St',
      anomalyName: 'Peeling Sticker',
      hasAnomalyInFrustum: true,
    });
    const lPhoto = makePhoto({
      id: 'photo_l_stop6b',
      rideId: 'ride_current',
      routeId: 'L',
      stop: '6b',
      stationName: 'Bedford Av',
      anomalyName: undefined,
      description: 'Nothing out of place.',
      caught: [],
      hasAnomalyInFrustum: false,
    });
    const priorRidePhoto = makePhoto({
      id: 'photo_prior_ride',
      rideId: 'ride_older',
      routeId: 'L',
      stop: '6',
      stationName: 'Bedford Av',
      anomalyName: 'Old Anomaly',
    });
    const freePlayPhoto = makePhoto({
      id: 'photo_freeplay',
      rideId: undefined,
      routeId: 'L',
      stop: '6b',
      stationName: 'Bedford Av',
      source: 'freeplay',
    });

    const notebookPrints = buildNotebookPrintEntries(
      [gPhoto, lPhoto, priorRidePhoto, freePlayPhoto],
      'ride_current'
    );
    expect(notebookPrints.map((p) => p.id)).toEqual(['photo_g_stop2', 'photo_l_stop6b']);

    const notebookTapes = buildNotebookTapeEntries(
      [
        {
          signalId: 'dispatch-hold',
          title: 'Dispatch, track 2',
          routeId: 'L',
          stop: '6b',
          stationName: 'Bedford Av',
          freq: '112.4 kHz',
          transcript: 'Hold at Montrose Av.',
          gt: 120,
        },
      ],
      'L'
    );

    const report = makeBaseReport({
      notebook: {
        prints: notebookPrints,
        tapes: notebookTapes,
      },
    });
    expect(isValidRideReport(report)).toBe(true);

    const model = buildServiceNotebook({
      report,
      prints: [gPhoto, lPhoto, priorRidePhoto, freePlayPhoto],
    });

    // Mixed route summary reflects G -> L
    expect(model.routesVisited).toEqual(['G', 'L']);
    expect(model.totalPrints).toBe(2);
    expect(model.totalTapes).toBe(1);
    expect(model.totalAnomalies).toBe(2); // Missed anomaly excluded
    expect(model.totalEchoes).toBe(1);
    expect(model.historicalNote).toBeNull();

    // Stop order distinguishes G::2, L::6, and L::6b separately
    expect(model.stops.map((s) => s.key)).toEqual(['G::2', 'L::6', 'L::6b']);

    // G-line Polaroid is preserved under G::2 (Fulton St) even though report.routeId is L!
    const gStop2 = model.stops[0];
    expect(gStop2.stationName).toBe('Fulton St');
    expect(gStop2.prints.map((p) => p.id)).toEqual(['photo_g_stop2']);
    expect(gStop2.prints[0].dataUrl).toBe('data:image/jpeg;base64,AAAA');
    expect(gStop2.echoes.map((e) => e.id)).toEqual(['expired_transfer']);
    expect(gStop2.anomalies.map((a) => a.id)).toEqual(['sticker']);

    // Stop 6 (Safe Haven) has zero items (prior-ride photo strictly excluded)
    const lStop6 = model.stops[1];
    expect(lStop6.stop).toBe('6');
    expect(lStop6.itemCount).toBe(0);

    // Stop 6b (False Stop) has L::6b print + tape + mapstop anomaly (Free Play photo excluded)
    const lStop6b = model.stops[2];
    expect(lStop6b.stop).toBe('6b');
    expect(lStop6b.prints.map((p) => p.id)).toEqual(['photo_l_stop6b']);
    expect(lStop6b.tapes.map((t) => t.signalId)).toEqual(['dispatch-hold']);
    expect(lStop6b.anomalies.map((a) => a.id)).toEqual(['mapstop']);
  });

  test('does not merge identical stop numbers across different routes (G Stop 2 vs L Stop 2)', () => {
    const report = makeBaseReport({
      stopLog: [
        { stop: 2, b: false, name: 'Fulton St', routeId: 'G', anoms: [], fps: [] },
        { stop: 2, b: false, name: '6th Av', routeId: 'L', anoms: [], fps: [] },
      ],
      echoes: [],
      notebook: {
        prints: [
          {
            id: 'p_g',
            routeId: 'G',
            stop: '2',
            stationName: 'Fulton St',
            carIndex: 1,
            caught: [],
            hasAnomalyInFrustum: false,
          },
          {
            id: 'p_l',
            routeId: 'L',
            stop: '2',
            stationName: '6th Av',
            carIndex: 0,
            caught: [],
            hasAnomalyInFrustum: false,
          },
        ],
        tapes: [],
      },
    });
    const model = buildServiceNotebook({ report, prints: [] });
    expect(model.stops.map((s) => [s.key, s.stationName, s.prints.map((p) => p.id)])).toEqual([
      ['G::2', 'Fulton St', ['p_g']],
      ['L::2', '6th Av', ['p_l']],
    ]);
    // Evicted thumbnail renders empty dataUrl without crashing or losing metadata
    expect(model.stops[0].prints[0].dataUrl).toBe('');
  });

  test('handles historical v1 reports without notebook metadata honestly without pulling prior rides', () => {
    const legacyReport = makeBaseReport({
      id: 'ride_legacy_v1',
      routeId: 'G',
      notebook: undefined,
      stopLog: [
        {
          stop: 2,
          b: false,
          name: 'Fulton St',
          anoms: [{ id: 'sticker', desc: 'Sticker moved', hit: true, via: 'flag' }],
          fps: [],
        },
      ],
      polaroidsTaken: 2,
      evpTapeTitles: ['The conductor'],
      echoes: [
        {
          id: 'expired_transfer',
          title: 'Expired Transfer',
          category: 'belonging',
          carIndex: 1,
          carLabel: 'Car B',
          where: 'Seat seam',
          stop: '2',
          t: 15,
          isNew: true,
        },
      ],
    });
    expect(isValidRideReport(legacyReport)).toBe(true);

    const unrelatedPhoto = makePhoto({ id: 'other_ride_photo', rideId: 'ride_different', routeId: 'G', stop: '2' });
    const unownedPhoto = makePhoto({ id: 'unowned_photo', rideId: undefined, routeId: 'G', stop: '2' });

    const model = buildServiceNotebook({
      report: legacyReport,
      prints: [unrelatedPhoto, unownedPhoto],
    });
    expect(model.hasNotebookMetadata).toBe(false);
    expect(model.totalPrints).toBe(0);
    expect(model.totalTapes).toBe(0);
    expect(model.totalAnomalies).toBe(1);
    expect(model.totalEchoes).toBe(1);
    expect(model.historicalNote).toContain('2 Polaroids');
    expect(model.historicalNote).toContain('1 EVP tape');
  });

  test('rideReportSchema validates optional notebook and routeId fields strictly', () => {
    const valid = makeBaseReport({
      notebook: {
        prints: [
          {
            id: 'p1',
            routeId: 'G',
            stop: '2',
            stationName: 'Fulton St',
            carIndex: 1,
            caught: [],
            hasAnomalyInFrustum: false,
          },
        ],
        tapes: [
          {
            signalId: 'conductor',
            title: 'The conductor',
            routeId: 'G',
            stop: '12',
            freq: '142.0 kHz',
            transcript: 'Above ground.',
            gt: 240,
          },
        ],
      },
    });
    expect(isValidRideReport(valid)).toBe(true);
    expect(isValidRideReport({ ...valid, notebook: { prints: 'bad', tapes: [] } })).toBe(false);
    expect(
      isValidRideReport({
        ...valid,
        notebook: {
          prints: [{ ...valid.notebook!.prints[0], routeId: 'Q' }],
          tapes: [],
        },
      })
    ).toBe(false);
    expect(
      isValidRideReport({
        ...valid,
        notebook: {
          prints: [{ ...valid.notebook!.prints[0], carIndex: 9 }],
          tapes: [],
        },
      })
    ).toBe(false);
    expect(
      isValidRideReport({
        ...valid,
        notebook: {
          prints: [],
          tapes: [{ ...valid.notebook!.tapes[0], gt: Number.NaN }],
        },
      })
    ).toBe(false);
  });

  test('B1: preserves G -> L chronology when G-line Polaroid is captured approaching Fulton St before switching to L and completing 2 L stops', () => {
    const gApproachPhoto = makePhoto({
      id: 'photo_g_approach_fulton',
      rideId: 'ride_mixed_gl',
      routeId: 'G',
      stop: '2',
      stationName: 'Fulton St',
      timestamp: 12.4,
      anomalyName: 'Peeling Sticker',
      hasAnomalyInFrustum: true,
    });

    const report = makeBaseReport({
      id: 'ride_mixed_gl',
      routeId: 'L',
      stopLog: [
        { stop: 2, b: false, name: '6th Av', routeId: 'L', t: 45.2, anoms: [], fps: [] },
        { stop: 3, b: false, name: '14 St–Union Sq', routeId: 'L', t: 91.8, anoms: [], fps: [] },
      ],
      echoes: [],
      notebook: {
        prints: buildNotebookPrintEntries([gApproachPhoto], 'ride_mixed_gl'),
        tapes: [],
      },
    });
    expect(isValidRideReport(report)).toBe(true);

    // Live vs serialized/archived report must produce identical chronological Notebook models
    const liveModel = buildServiceNotebook({ report, prints: [gApproachPhoto], isActiveRide: true });
    const archivedReport = JSON.parse(JSON.stringify(report));
    const archivedModel = buildServiceNotebook({ report: archivedReport, prints: [gApproachPhoto] });

    for (const model of [liveModel, archivedModel]) {
      expect(model.chronologyVerified).toBe(true);
      expect(model.chronologyNote).toBeNull();
      expect(model.routesVisited).toEqual(['G', 'L']);
      expect(model.stops.map((s) => s.key)).toEqual(['G::2', 'L::2', 'L::3']);
      expect(model.stops[0].stationName).toBe('Fulton St');
      expect(model.stops[0].approachOnly).toBe(true);
      expect(model.stops[0].prints.map((p) => p.id)).toEqual(['photo_g_approach_fulton']);
      expect(model.stops[1].approachOnly).toBe(false);
      expect(model.stops[2].approachOnly).toBe(false);
    }
  });

  test('B1: preserves L -> G, repeated route visits G -> L -> G with repeated stop IDs, and chronological print sorting', () => {
    // 1. Reverse mixed route L -> G with L approach evidence before switching to G
    const lPhoto = makePhoto({
      id: 'photo_l_early',
      rideId: 'ride_lg',
      routeId: 'L',
      stop: '2',
      stationName: '6th Av',
      timestamp: 9.5,
    });
    const lgReport = makeBaseReport({
      id: 'ride_lg',
      routeId: 'G',
      stopLog: [
        { stop: 2, b: false, name: 'Fulton St', routeId: 'G', t: 42.0, anoms: [], fps: [] },
        { stop: 3, b: false, name: 'Clinton–Washington Avs', routeId: 'G', t: 84.0, anoms: [], fps: [] },
      ],
      echoes: [],
      notebook: { prints: buildNotebookPrintEntries([lPhoto], 'ride_lg'), tapes: [] },
    });
    const lgModel = buildServiceNotebook({ report: lgReport, prints: [lPhoto] });
    expect(lgModel.routesVisited).toEqual(['L', 'G']);
    expect(lgModel.stops.map((s) => s.key)).toEqual(['L::2', 'G::2', 'G::3']);

    // 2. Repeated route visits G -> L -> G revisiting stop 2 on G, plus reversed unshift photo order
    const firstGPhoto = makePhoto({
      id: 'photo_g_first',
      rideId: 'ride_glg',
      routeId: 'G',
      stop: '2',
      stationName: 'Fulton St',
      timestamp: 14.0,
    });
    const secondGPhoto = makePhoto({
      id: 'photo_g_revisit',
      rideId: 'ride_glg',
      routeId: 'G',
      stop: '2',
      stationName: 'Fulton St',
      timestamp: 118.0,
    });
    // Simulate polaroidManager.photos.unshift ordering (newest first)
    const builtPrints = buildNotebookPrintEntries([secondGPhoto, firstGPhoto], 'ride_glg');
    expect(builtPrints.map((p) => p.id)).toEqual(['photo_g_first', 'photo_g_revisit']);

    const glgReport = makeBaseReport({
      id: 'ride_glg',
      routeId: 'G',
      stopLog: [
        {
          stop: 2,
          b: false,
          name: 'Fulton St',
          routeId: 'G',
          t: 40.0,
          anoms: [{ id: 'sticker', desc: 'First visit sticker.', hit: true, via: 'flag' }],
          fps: [],
        },
        { stop: 2, b: false, name: '6th Av', routeId: 'L', t: 82.0, anoms: [], fps: [] },
        {
          stop: 2,
          b: false,
          name: 'Fulton St',
          routeId: 'G',
          t: 132.0,
          anoms: [{ id: 'adswap', desc: 'Second visit ad swap.', hit: true, via: 'photo' }],
          fps: [],
        },
      ],
      echoes: [
        {
          id: 'expired_transfer',
          title: 'Expired Transfer',
          category: 'belonging',
          carIndex: 1,
          carLabel: 'Car B',
          where: 'Seat seam',
          stop: '2',
          routeId: 'G',
          stationName: 'Fulton St',
          t: 112.0,
          isNew: true,
        },
      ],
      notebook: { prints: builtPrints, tapes: [] },
    });
    const glgModel = buildServiceNotebook({ report: glgReport, prints: [secondGPhoto, firstGPhoto] });
    expect(glgModel.chronologyVerified).toBe(true);
    expect(glgModel.routesVisited).toEqual(['G', 'L', 'G']);
    expect(glgModel.stops.map((s) => s.key)).toEqual(['G::2', 'L::2', 'G::2#2']);
    expect(glgModel.stops[0].prints.map((p) => p.id)).toEqual(['photo_g_first']);
    expect(glgModel.stops[0].anomalies.map((a) => a.id)).toEqual(['sticker']);
    expect(glgModel.stops[0].echoes).toEqual([]);
    expect(glgModel.stops[2].prints.map((p) => p.id)).toEqual(['photo_g_revisit']);
    expect(glgModel.stops[2].echoes.map((e) => e.id)).toEqual(['expired_transfer']);
    expect(glgModel.stops[2].anomalies.map((a) => a.id)).toEqual(['adswap']);
  });

  test('B1: never fabricates chronological order for legacy archived reports with untimed stops and approach-only evidence', () => {
    const legacyUntimedReport = makeBaseReport({
      id: 'ride_legacy_untimed_mixed',
      routeId: 'L',
      stopLog: [
        { stop: 2, b: false, name: '6th Av', routeId: 'L', anoms: [], fps: [] },
        { stop: 3, b: false, name: '14 St–Union Sq', routeId: 'L', anoms: [], fps: [] },
      ],
      echoes: [],
      notebook: {
        prints: [
          {
            id: 'legacy_g_approach',
            routeId: 'G',
            stop: '2',
            stationName: 'Fulton St',
            carIndex: 1,
            caught: [],
            hasAnomalyInFrustum: false,
          },
        ],
        tapes: [],
      },
    });
    expect(isValidRideReport(legacyUntimedReport)).toBe(true);
    const model = buildServiceNotebook({ report: legacyUntimedReport, prints: [] });
    expect(model.chronologyVerified).toBe(false);
    expect(model.chronologyNote).toContain('lacks per-stop timing metadata');
    expect(model.stops.some((s) => s.key === 'G::2' && s.approachOnly)).toBe(true);
  });
});

