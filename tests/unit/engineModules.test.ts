import { describe, expect, it } from 'bun:test';
import * as THREE from 'three';
import { SEGS, TA, TD } from '../../src/constants';
import {
  cruiseDurationOf,
  lastAnomalyChanceOf,
  segmentDistanceOf,
  segmentLengthOf,
  segmentPositionAt,
  segmentVelocityAt,
  topSpeedFor,
} from '../../src/game/rideProgression';
import { FreePlayController } from '../../src/game/freePlayController';
import { collectStandingKeepOutCircles, findSeatInView } from '../../src/game/playerMovement';
import type { BenchSeat } from '../../src/graphics/seatBench';
import type { PersonObject } from '../../src/types';

function makePerson(x: number, z: number, standing: boolean, visible = true): PersonObject {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.visible = visible;
  g.updateMatrixWorld(true);
  return {
    g,
    head: new THREE.Group(),
    lEye: new THREE.Mesh(),
    rEye: new THREE.Mesh(),
    lArm: new THREE.Group(),
    rArm: new THREE.Group(),
    torso: new THREE.Group(),
    tid: `p-${x}-${z}`,
    label: 'commuter',
    baseY: 0,
    baseHeadY: 1.5,
    baseRY: 0,
    standing,
    skinMat: new THREE.MeshBasicMaterial(),
    shirtMat: new THREE.MeshBasicMaterial(),
  };
}

describe('Checkpoint A3: Extracted engine modules', () => {
  it('rideProgression maintains continuous velocity and monotonically increasing position across every segment', () => {
    for (const nightmare of [false, true]) {
      const seg = SEGS[0];
      const len = segmentLengthOf(seg, nightmare);
      const dist = segmentDistanceOf(seg, nightmare);
      expect(len).toBeCloseTo(TA + cruiseDurationOf(seg, nightmare) + TD, 5);
      expect(segmentVelocityAt(seg, 0, nightmare)).toBe(0);
      expect(segmentVelocityAt(seg, TA, nightmare)).toBeCloseTo(topSpeedFor(nightmare), 5);
      expect(segmentVelocityAt(seg, len, nightmare)).toBe(0);
      expect(segmentPositionAt(seg, 0, nightmare)).toBe(0);
      expect(segmentPositionAt(seg, len, nightmare)).toBeCloseTo(dist, 3);
      expect(lastAnomalyChanceOf(seg, nightmare)).toBeLessThan(len);

      let prevPos = -1;
      for (let t = 0; t <= len; t += 0.5) {
        const pos = segmentPositionAt(seg, t, nightmare);
        expect(pos).toBeGreaterThanOrEqual(prevPos);
        prevPos = pos;
      }
    }
  });

  it('FreePlayController resets cleanly and resolves station open-air states without leaking Story Mode rules', () => {
    const ctrl = new FreePlayController();
    ctrl.cruiseHold = true;
    ctrl.trestleOverride = true;
    ctrl.hudHidden = true;
    ctrl.reset();
    expect(ctrl.cruiseHold).toBe(false);
    expect(ctrl.trestleOverride).toBe(false);
    expect(ctrl.hudHidden).toBe(false);

    const stopIdx = FreePlayController.findStopSegmentIndex(6);
    expect(stopIdx).toBeGreaterThanOrEqual(0);
    expect(SEGS[stopIdx].b).toBeFalsy();

    // Verify natural Smith-9th open-air on G vs subterranean on L
    const smithSeg = SEGS.find((s) => s.stop === 12 && !s.b) || null;
    expect(FreePlayController.resolveOpenAirState('G', smithSeg, false)).toEqual({
      stationAOpenAir: false,
      stationBOpenAir: true,
    });
    expect(FreePlayController.resolveOpenAirState('L', smithSeg, false)).toEqual({
      stationAOpenAir: false,
      stationBOpenAir: false,
    });
    expect(FreePlayController.resolveOpenAirState('L', smithSeg, true)).toEqual({
      stationAOpenAir: true,
      stationBOpenAir: true,
    });
  });

  it('playerMovement filters visible standing keep-outs and respects seat reservations', () => {
    const scratch = new THREE.Vector3();
    const standingVis = makePerson(2, 0.2, true, true);
    const standingHidden = makePerson(4, 0.2, true, false);
    const seatedParent = makePerson(0, -1.1, false, true);
    const extra = makePerson(5, -1.1, false, true);

    const circles = collectStandingKeepOutCircles([standingVis, standingHidden, seatedParent], scratch);
    expect(circles.length).toBe(1);
    expect(circles[0].x).toBe(2);

    const seat: BenchSeat = { center: new THREE.Vector3(0, 0.45, -1.1), halfWidth: 0.45 };
    const ray = new THREE.Ray(new THREE.Vector3(0, 1.18, 0), new THREE.Vector3(0, -0.5, -1).normalize());

    // Story mode: seat reserved by seated parent
    expect(
      findSeatInView({
        ray,
        seats: [seat],
        blockedAt: Infinity,
        allPassengers: [seatedParent, extra],
        parents: [seatedParent],
        extraPerson: extra,
        freePlay: false,
        scratchPos: scratch,
      })
    ).toBeNull();

    // Free Play: parent is absent, seat is selectable
    expect(
      findSeatInView({
        ray,
        seats: [seat],
        blockedAt: Infinity,
        allPassengers: [seatedParent, extra],
        parents: [seatedParent],
        extraPerson: extra,
        freePlay: true,
        scratchPos: scratch,
      })
    ).toBe(seat);
  });
});
