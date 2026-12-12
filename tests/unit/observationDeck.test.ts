import { describe, expect, test } from 'bun:test';
import { FreePlayController } from '../../src/game/freePlayController';
import {
  DEFAULT_STANDING_EYE_Y,
  OBSERVATION_PRESETS,
  aisleHalfWidthAt,
  matchObservationPreset,
  sanitizeObservationTiming,
  validateObservationPosition,
} from '../../src/game/observationDeck';
import { SEAT_EYE_HEIGHT } from '../../src/game/playerMovement';
import { PERSON_KEEP_OUT } from '../../src/game/personKeepOut';

const CAR_END = 12.1;
const WALK_LIMIT = 39.2;

describe('Wave 2 Milestone F — Observation Deck presets, bookmarking, and safe position validation', () => {
  test('maps the three atmospheric presets onto Free Play controls and clears preset match on manual override', () => {
    expect(OBSERVATION_PRESETS.map((p) => [p.label, p.lighting, p.weather, p.crowd])).toEqual([
      ['Last Service', 'midnight', 'clear', 'normal'],
      ['Rain on Steel', 'dusk', 'rain', 'empty'],
      ['First Light', 'dawn', 'fog', 'busy'],
    ]);
    expect(matchObservationPreset('midnight', 'clear', 'normal')).toBe('last_service');
    expect(matchObservationPreset('dusk', 'rain', 'empty')).toBe('rain_on_steel');
    expect(matchObservationPreset('dawn', 'fog', 'busy')).toBe('first_light');
    // Manual customization after applying a preset no longer falsely highlights the preset
    expect(matchObservationPreset('dusk', 'fog', 'empty')).toBeNull();
    expect(matchObservationPreset('emergency', 'clear', 'normal')).toBeNull();
  });

  test('restores exact valid standing positions across Cars A, B, and C with required gangway doors', () => {
    const carB = validateObservationPosition({
      position: { x: -3.4, y: 1.18, z: 0.25 },
      seated: false,
      standingEyeHeight: 1.18,
      targetCarIndex: 1,
      carEnd: CAR_END,
      walkLimit: WALK_LIMIT,
      keepOutCircles: [],
      seatsInCar: [],
    });
    expect(carB).toMatchObject({
      x: -3.4,
      y: 1.18,
      z: 0.25,
      seated: false,
      carIndex: 1,
      openDoor: null,
      adjusted: false,
      reason: null,
    });

    const carA = validateObservationPosition({
      position: { x: -21.5, y: 1.18, z: -0.2 },
      seated: false,
      standingEyeHeight: 1.18,
      targetCarIndex: 0,
      carEnd: CAR_END,
      walkLimit: WALK_LIMIT,
      keepOutCircles: [],
      seatsInCar: [],
    });
    expect(carA).toMatchObject({
      x: -21.5,
      y: 1.18,
      z: -0.2,
      carIndex: 0,
      openDoor: 'front',
      adjusted: false,
    });

    const carC = validateObservationPosition({
      position: { x: 22.0, y: 1.18, z: 0.3 },
      seated: false,
      standingEyeHeight: 1.18,
      targetCarIndex: 2,
      carEnd: CAR_END,
      walkLimit: WALK_LIMIT,
      keepOutCircles: [],
      seatsInCar: [],
    });
    expect(carC).toMatchObject({
      x: 22.0,
      y: 1.18,
      z: 0.3,
      carIndex: 2,
      openDoor: 'rear',
      adjusted: false,
    });
  });

  test('restores unoccupied seats cleanly and falls back to safe standing aisle with notice when seat is occupied', () => {
    const seat = { center: { x: 0, y: 0.48, z: 1.25 }, halfWidth: 0.55, occupied: false };
    const freeRes = validateObservationPosition({
      position: { x: 0, y: SEAT_EYE_HEIGHT, z: 1.25 },
      seated: true,
      standingEyeHeight: 1.18,
      targetCarIndex: 1,
      carEnd: CAR_END,
      walkLimit: WALK_LIMIT,
      keepOutCircles: [],
      seatsInCar: [seat],
    });
    expect(freeRes).toMatchObject({
      x: 0,
      y: SEAT_EYE_HEIGHT,
      z: 1.25,
      seated: true,
      adjusted: false,
      reason: null,
    });

    // Now the seat is occupied (e.g., crowd density changed)
    const occupiedRes = validateObservationPosition({
      position: { x: 0, y: SEAT_EYE_HEIGHT, z: 1.25 },
      seated: true,
      standingEyeHeight: 1.18,
      targetCarIndex: 1,
      carEnd: CAR_END,
      walkLimit: WALK_LIMIT,
      keepOutCircles: [{ x: 0, z: 0.55, r: PERSON_KEEP_OUT }],
      seatsInCar: [{ ...seat, occupied: true }],
    });
    expect(occupiedRes.seated).toBe(false);
    expect(occupiedRes.y).toBe(1.18);
    expect(occupiedRes.adjusted).toBe(true);
    expect(occupiedRes.reason).toBe('seat_occupied');
    expect(occupiedRes.notice).toMatch(/occupied/i);
    // Fallback spot must be inside aisle bounds and outside passenger keep-out circle
    expect(Math.abs(occupiedRes.z)).toBeLessThanOrEqual(aisleHalfWidthAt(occupiedRes.x, CAR_END) + 1e-6);
    expect(Math.hypot(occupiedRes.x - 0, occupiedRes.z - 0.55)).toBeGreaterThanOrEqual(PERSON_KEEP_OUT - 1e-3);
  });

  test('falls back safely with notice when pinned position is obstructed, out of bounds, or non-finite', () => {
    const obstructed = validateObservationPosition({
      position: { x: 2.0, y: 1.18, z: 0.1 },
      seated: false,
      standingEyeHeight: 1.18,
      targetCarIndex: 1,
      carEnd: CAR_END,
      walkLimit: WALK_LIMIT,
      keepOutCircles: [{ x: 2.0, z: 0.1, r: PERSON_KEEP_OUT }],
      seatsInCar: [],
    });
    expect(obstructed.adjusted).toBe(true);
    expect(obstructed.reason).toBe('obstructed');
    expect(obstructed.notice).toMatch(/obstructed/i);
    expect(Math.hypot(obstructed.x - 2.0, obstructed.z - 0.1)).toBeGreaterThanOrEqual(PERSON_KEEP_OUT - 1e-3);

    const oob = validateObservationPosition({
      position: { x: 250, y: 1.18, z: 9.0 },
      seated: false,
      standingEyeHeight: 1.18,
      targetCarIndex: 2,
      carEnd: CAR_END,
      walkLimit: WALK_LIMIT,
      keepOutCircles: [],
      seatsInCar: [],
    });
    expect(oob.adjusted).toBe(true);
    expect(oob.reason).toBe('out_of_bounds');
    expect(oob.x).toBeLessThanOrEqual(WALK_LIMIT);
    expect(Math.abs(oob.z)).toBeLessThanOrEqual(aisleHalfWidthAt(oob.x, CAR_END) + 1e-6);

    const nonFinite = validateObservationPosition({
      position: { x: Number.NaN, y: Number.POSITIVE_INFINITY, z: 0 },
      seated: false,
      standingEyeHeight: Number.NaN,
      targetCarIndex: 1,
      carEnd: CAR_END,
      walkLimit: WALK_LIMIT,
      keepOutCircles: [],
      seatsInCar: [],
    });
    expect(nonFinite.adjusted).toBe(true);
    expect(nonFinite.reason).toBe('invalid_coordinates');
    expect(Number.isFinite(nonFinite.x)).toBe(true);
    expect(nonFinite.y).toBe(DEFAULT_STANDING_EYE_Y);
    expect(Number.isFinite(nonFinite.z)).toBe(true);
  });

  test('FreePlayController resets pinned observation scene and notice cleanly on reset()', () => {
    const ctrl = new FreePlayController();
    expect(ctrl.observationPin).toBeNull();
    expect(ctrl.lastRecallNotice).toBe('');
    ctrl.observationPin = {
      route: 'G',
      stop: 3,
      segIdx: 1,
      name: 'Clinton–Washington Avs',
      position: { x: 0, y: 1.18, z: 0.2 },
      seated: false,
      standingEyeHeight: 1.18,
      yaw: 0.4,
      pitch: 0.05,
      carIndex: 1,
      lighting: 'dusk',
      weather: 'rain',
      crowd: 'empty',
      cruiseHold: false,
      trestleOverride: true,
      audioMix: 'quiet',
      photoGuide: 'thirds',
      ambientHorrorEnabled: false,
    };
    ctrl.lastRecallNotice = 'Viewpoint recalled.';
    ctrl.reset();
    expect(ctrl.observationPin).toBeNull();
    expect(ctrl.lastRecallNotice).toBe('');
  });

  test('B2: sanitizeObservationTiming preserves arrival doors (~96% open), schedules remaining dwell without replaying elapsed cues, and clamps transit/cruise-hold/non-finite inputs safely', () => {
    // 1. Arrival pin with doors already ~96% open at 4.2s into 10s dwell
    const stopOpen = sanitizeObservationTiming(
      { phase: 'stop', ts: 37, doorTarget: 1, doorOpen: 0.96, stopElapsed: 4.2 },
      { segLen: 37, ta: 5, cruise: 26, cruiseHold: false }
    );
    expect(stopOpen).toEqual({
      phase: 'stop',
      ts: 37,
      doorTarget: 1,
      doorOpen: 0.96,
      stopElapsed: 4.2,
      departIn: 5.8,
      openDoorsIn: null, // doors already open -> do NOT reschedule door opening
    });

    // 2. Early arrival pin before doors open (1.0s into dwell) -> schedules remaining 1.3s to door open
    const stopEarly = sanitizeObservationTiming(
      { phase: 'stop', ts: 37, doorTarget: 0, doorOpen: 0, stopElapsed: 1.0 },
      { segLen: 37, ta: 5, cruise: 26, cruiseHold: false }
    );
    expect(stopEarly).toEqual({
      phase: 'stop',
      ts: 37,
      doorTarget: 0,
      doorOpen: 0,
      stopElapsed: 1.0,
      departIn: 9.0,
      openDoorsIn: 1.3,
    });

    // 3. In-transit pin preserves exact mid-segment progress
    const rideMid = sanitizeObservationTiming(
      { phase: 'ride', ts: 18.5, doorTarget: 0, doorOpen: 0, stopElapsed: 0 },
      { segLen: 37, ta: 5, cruise: 26, cruiseHold: false }
    );
    expect(rideMid).toEqual({
      phase: 'ride',
      ts: 18.5,
      doorTarget: 0,
      doorOpen: 0,
      stopElapsed: 0,
      departIn: null,
      openDoorsIn: null,
    });

    // 4. Cruise hold clamps into active cruise window and never parks in 'stop'
    const cruiseClamped = sanitizeObservationTiming(
      { phase: 'stop', ts: 37, doorTarget: 0, doorOpen: 0, stopElapsed: 5 },
      { segLen: 37, ta: 5, cruise: 26, cruiseHold: true }
    );
    expect(cruiseClamped?.phase).toBe('ride');
    expect(cruiseClamped?.ts).toBeGreaterThanOrEqual(5);
    expect(cruiseClamped?.ts).toBeLessThanOrEqual(29);

    // 5. Non-finite / out-of-range values clamp safely, and undefined returns null for legacy pins
    const bad = sanitizeObservationTiming(
      { phase: 'stop', ts: Number.NaN, doorTarget: 1, doorOpen: 4.5, stopElapsed: 999 },
      { segLen: 37, ta: 5, cruise: 26, cruiseHold: false }
    );
    expect(bad?.doorOpen).toBe(1);
    expect(bad?.departIn).toBeGreaterThanOrEqual(1.0);
    expect(sanitizeObservationTiming(undefined, { segLen: 37, ta: 5, cruise: 26, cruiseHold: false })).toBeNull();
  });
});

