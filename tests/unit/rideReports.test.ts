import { beforeEach, describe, expect, test } from 'bun:test';
import {
  MAX_RIDE_REPORTS,
  RIDE_REPORTS_STORAGE_KEY,
  RideEventCollector,
  buildRideReport,
  formatDuration,
  loadRideReports,
  saveRideReport,
} from '../../src/game/rideReports';
import { practice } from '../../src/game/practice';
import { resetSaveManagerStateForTests } from '../../src/game/saveManager';

describe('Phase 2 — Post-Ride Reports accuracy, chronological ordering, and bounded storage', () => {
  beforeEach(() => {
    localStorage.clear();
    practice.on = false;
    practice.debugRun = false;
    resetSaveManagerStateForTests();
  });

  test('records actual gameplay events and decisions in deterministic chronological order without fabricating data', () => {
    const collector = new RideEventCollector();
    collector.reset(100);

    // Deliberately insert an earlier timestamp after a later one to verify sorting by (t, seq)
    collector.addEvent({
      kind: 'departure',
      t: 40,
      stop: '3',
      title: 'Departed toward Clinton–Washington Avs',
      detail: 'G Line · Segment 3',
      tone: 'neutral',
    });
    collector.addEvent({
      kind: 'departure',
      t: 5,
      stop: '2',
      title: 'Departed toward Fulton St',
      detail: 'G Line · Segment 2',
      tone: 'neutral',
    });
    // Two events at identical timestamp t=25 preserve insertion sequence order
    collector.addDecision({
      kind: 'mask',
      stop: '2',
      prompt: 'Mom asked: "Are you alright?"',
      choice: 'Yeah, just tired.',
      outcome: 'Composure held',
      correct: true,
      t: 25,
    });
    collector.addEvent({
      kind: 'echo',
      t: 25,
      stop: '2',
      title: 'Echo examined: Expired Transfer',
      detail: 'Car B — Wedged into the near-side seat seam',
      tone: 'neutral',
    });

    const report = buildRideReport({
      completedAt: 1710000000000,
      routeId: 'G',
      routeName: 'G Brooklyn–Queens Crosstown',
      origin: 'Hoyt–Schermerhorn',
      terminus: 'Court Sq',
      durationSec: 258.4,
      endingId: 'dawn_horizon',
      endingBadge: 'ENDING IV // DAWN HORIZON',
      endingTitle: 'Dawn Horizon',
      endingSummary: 'You stepped onto the escalator with the tape still warm in your pocket.',
      nightmare: false,
      filed: true,
      startSanity: 100,
      finalSanity: 74,
      sanityRetainedPct: 86,
      finalBand: [65, 85],
      sanSamples: [
        { stop: 2, san: 94, lo: 88, hi: 100, pos: 0.5 },
        { stop: 6, san: 78, lo: 70, hi: 90, pos: 0.4 },
        { stop: 13, san: 74, lo: 65, hi: 85, pos: 0.45 },
      ],
      finalSuspicion: 10,
      peakSuspicion: 15,
      interventions: 0,
      susLog: [{ t: 62.2, n: 15, reason: 'Stared at something wrong', stop: 3 }],
      acc: { correct: 2, miss: 1, fp: 0 },
      stopLog: [
        {
          stop: 2,
          b: false,
          name: 'Fulton St',
          type: 'real',
          doors: 'stay',
          correct: true,
          anoms: [
            { id: 'sticker', desc: 'A sticker on the window', hit: true, via: 'flag' },
            { id: 'adswap', desc: 'The ad changed', hit: false },
          ],
          fps: [],
          san: 94,
          lo: 88,
          hi: 100,
        },
        {
          stop: 3,
          b: false,
          name: 'Clinton–Washington Avs',
          type: 'real',
          doors: 'stay',
          correct: true,
          anoms: [{ id: 'mapstop', desc: 'Extra stop on the map', hit: true, via: 'photo' }],
          fps: [],
          san: 88,
          lo: 80,
          hi: 96,
        },
      ],
      restraintDone: true,
      restraintOK: true,
      restraintWhy: 'Held',
      trials: [],
      polaroidsTaken: 3,
      polaroidsWithAnomaly: 1,
      evpTapeTitles: ['Conductor Warning'],
      echoes: [
        {
          id: 'expired_transfer',
          title: 'Expired Transfer',
          category: 'belonging',
          carIndex: 1,
          carLabel: 'Car B',
          where: 'Wedged into the near-side seat seam',
          stop: '2',
          t: 25,
          isNew: true,
        },
      ],
      decisions: collector.decisions,
      events: collector.events,
    });

    // Chronological ordering check
    expect(report.timeline.map((e) => [e.t, e.kind])).toEqual([
      [5, 'departure'],
      [25, 'decision'],
      [25, 'echo'],
      [40, 'departure'],
    ]);

    // Accuracy & non-fabrication check
    expect(report.anomalies.detected).toHaveLength(2);
    expect(report.anomalies.missedList).toHaveLength(1);
    expect(report.anomalies.caught).toBe(2);
    expect(report.anomalies.missed).toBe(1);
    expect(report.sanity.min).toBe(74);
    expect(report.sanity.max).toBe(100);
    expect(report.sanity.progression).toHaveLength(3);
    expect(report.evidence).toEqual({
      polaroidsTaken: 3,
      polaroidsWithAnomaly: 1,
      evpTapesRecorded: 1,
      evpTapeTitles: ['Conductor Warning'],
    });
    expect(report.echoes).toHaveLength(1);
    expect(report.decisions).toHaveLength(1);
    expect(formatDuration(258.4)).toBe('4m 18s');
    expect(formatDuration(42)).toBe('42s');
  });

  test('enforces bounded storage (MAX_RIDE_REPORTS = 20), excludes off-record runs, and handles corrupt saves', () => {
    for (let i = 0; i < MAX_RIDE_REPORTS + 5; i++) {
      const rep = buildRideReport({
        completedAt: 1710000000000 + i * 1000,
        routeId: 'G',
        routeName: 'G Brooklyn–Queens Crosstown',
        origin: 'Hoyt–Schermerhorn',
        terminus: 'Court Sq',
        durationSec: 120 + i,
        endingId: 'civilian_extraction',
        endingBadge: 'ENDING I',
        endingTitle: 'Civilian Extraction',
        endingSummary: 'You made it to Court Sq.',
        nightmare: false,
        filed: true,
        startSanity: 100,
        finalSanity: 80,
        sanityRetainedPct: 80,
        finalBand: [65, 85],
        sanSamples: [],
        finalSuspicion: 0,
        peakSuspicion: 0,
        interventions: 0,
        susLog: [],
        acc: { correct: 0, miss: 0, fp: 0 },
        stopLog: [],
        restraintDone: false,
        restraintOK: false,
        restraintWhy: '',
        trials: [],
        polaroidsTaken: 0,
        polaroidsWithAnomaly: 0,
        evpTapeTitles: [],
        echoes: [],
        decisions: [],
        events: [],
      });
      const res = saveRideReport(rep);
      expect(res.saved).toBe(true);
    }

    const stored = loadRideReports();
    expect(stored).toHaveLength(MAX_RIDE_REPORTS);
    // Newest first
    expect(stored[0].completedAt).toBe(1710000000000 + (MAX_RIDE_REPORTS + 4) * 1000);
    expect(stored[stored.length - 1].completedAt).toBe(1710000000000 + 5 * 1000);

    // Off-record / unfiled rides never persist
    const offRec = { ...stored[0], id: 'off_rec_1', filed: false };
    expect(saveRideReport(offRec).saved).toBe(false);
    expect(loadRideReports().some((r) => r.id === 'off_rec_1')).toBe(false);

    // Corrupt storage falls back cleanly without throwing
    localStorage.setItem(RIDE_REPORTS_STORAGE_KEY, '{broken');
    expect(loadRideReports()).toEqual([]);
  });
});
