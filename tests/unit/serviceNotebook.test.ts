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
});

for (const routes of [['G', 'L'], ['L', 'G'], ['G', 'L', 'G']] as const) {
  test('orders an approach print before scored visits on ' + routes.join(' → '), () => {
    const report = makeBaseReport({
      stopLog: routes.slice(1).map((routeId, i) => ({
        encounter: i + 2, routeId, stop: 2, b: false, name: 'Station', fps: [], anoms: [],
      })),
      echoes: [],
      notebook: { prints: buildNotebookPrintEntries([makePhoto({ encounter: 1, routeId: routes[0] })], 'ride_current'), tapes: [] },
    });
    const result = buildServiceNotebook({ report });
    expect(result.chronologyKnown).toBe(true);
    expect(result.routesVisited).toEqual([...routes]);
    expect(result.stops.map(s => s.encounter)).toEqual(routes.map((_, i) => i + 1));
    expect(result.stops[0].prints[0].id).toBe('photo_1');
  });
}
