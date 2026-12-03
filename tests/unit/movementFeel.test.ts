import { describe, expect, test } from 'bun:test';
import {
  FOOTSTEP_STRIDE_M,
  advanceStepCadence,
  computeGangwayRoar,
  dampSeatEase,
  floorSurfaceAt,
} from '../../src/game/movementFeel';
import { SubwayCarBuilder } from '../../src/graphics/subwayCarBuilder';

describe('Phase 3 movement feel, footsteps, gangway roar, and seating ease', () => {
  test('never triggers footsteps when blocked (zero or tiny displacement)', () => {
    const blocked = advanceStepCadence(0, 0.85);
    expect(blocked.triggered).toBe(false);
    expect(blocked.nextAccum).toBe(0.85);

    const microJitter = advanceStepCadence(0.0005, 0.87);
    expect(microJitter.triggered).toBe(false);
  });

  test('triggers footsteps reliably once real displacement crosses one stride', () => {
    let accum = 0;
    let steps = 0;
    for (let i = 0; i < 20; i++) {
      const r = advanceStepCadence(0.2, accum);
      accum = r.nextAccum;
      if (r.triggered) steps++;
    }
    expect(steps).toBe(Math.floor((20 * 0.2) / FOOTSTEP_STRIDE_M));
  });

  test('distinguishes interior vinyl car floors from inter-car gangway steel bridge plates', () => {
    const end = SubwayCarBuilder.CAR_B_END; // 11.9
    expect(floorSurfaceAt(0, end)).toBe('car');
    expect(floorSurfaceAt(-22.4, end)).toBe('car');
    expect(floorSurfaceAt(22.4, end)).toBe('car');
    expect(floorSurfaceAt(-12.5, end)).toBe('gangway');
    expect(floorSurfaceAt(12.5, end)).toBe('gangway');
  });

  test('scales gangway roar by crossing, open doors, and train speed', () => {
    const inside = computeGangwayRoar({
      isCrossing: false,
      nearDoor: null,
      frontDoorOpen: false,
      rearDoorOpen: false,
      speedRatio: 1,
    });
    const closedDoor = computeGangwayRoar({
      isCrossing: false,
      nearDoor: 'front',
      frontDoorOpen: false,
      rearDoorOpen: false,
      speedRatio: 1,
    });
    const openDoor = computeGangwayRoar({
      isCrossing: false,
      nearDoor: 'front',
      frontDoorOpen: true,
      rearDoorOpen: false,
      speedRatio: 1,
    });
    const crossingFull = computeGangwayRoar({
      isCrossing: true,
      nearDoor: 'front',
      frontDoorOpen: true,
      rearDoorOpen: false,
      speedRatio: 1,
    });
    const crossingStopped = computeGangwayRoar({
      isCrossing: true,
      nearDoor: 'front',
      frontDoorOpen: true,
      rearDoorOpen: false,
      speedRatio: 0,
    });

    expect(inside).toBe(0);
    expect(closedDoor).toBeGreaterThan(0);
    expect(openDoor).toBeGreaterThan(closedDoor);
    expect(crossingFull).toBeGreaterThan(openDoor);
    expect(crossingFull).toBeGreaterThan(crossingStopped);
  });

  test('damps render-only seat ease smoothly and snaps instantly under reduced effects', () => {
    const offset = { x: 0.4, y: 0.1, z: -0.7 };
    dampSeatEase(offset, 0.1, false);
    expect(Math.abs(offset.z)).toBeLessThan(0.7);
    expect(Math.abs(offset.z)).toBeGreaterThan(0.05);

    dampSeatEase(offset, 0.016, true);
    expect(offset).toEqual({ x: 0, y: 0, z: 0 });
  });
});
