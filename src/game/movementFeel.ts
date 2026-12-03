/**
 * Pure movement, footstep cadence, and seating transition helpers.
 * Keeps camera easing render-only so authoritative `eyePos` updates stay synchronous.
 */

export type FloorSurface = 'car' | 'gangway';

export interface EaseOffset {
  x: number;
  y: number;
  z: number;
}

/** Average stride distance (metres) between footsteps. */
export const FOOTSTEP_STRIDE_M = 0.88;
/** Minimum movement delta (metres) in a tick to count as real displacement (not blocked). */
export const MIN_STEP_DISPLACEMENT_M = 0.002;

/**
 * Returns 'gangway' when the player is standing on either metallic inter-car coupling plate,
 * otherwise 'car' for the non-slip vinyl interior floor.
 */
export function floorSurfaceAt(x: number, carBEnd: number): FloorSurface {
  const ax = Math.abs(x);
  return ax >= carBEnd - 0.12 && ax <= carBEnd + 1.65 ? 'gangway' : 'car';
}

/**
 * Advances footstep distance accumulator from actual post-collision displacement.
 * Prevents phantom footsteps when pushing against a closed door, bulkhead, or passenger.
 */
export function advanceStepCadence(
  movedMeters: number,
  accum: number,
  strideMeters: number = FOOTSTEP_STRIDE_M,
): { triggered: boolean; nextAccum: number } {
  if (movedMeters < MIN_STEP_DISPLACEMENT_M) {
    return { triggered: false, nextAccum: accum };
  }
  const total = accum + movedMeters;
  if (total >= strideMeters) {
    return { triggered: true, nextAccum: total % strideMeters };
  }
  return { triggered: false, nextAccum: total };
}

/**
 * Computes the exterior tunnel roar intensity heard in or near an inter-car gangway,
 * factoring in whether the player is crossing, standing near an open gangway door, and train speed.
 */
export function computeGangwayRoar(params: {
  isCrossing: boolean;
  nearDoor: 'front' | 'rear' | null;
  frontDoorOpen: boolean;
  rearDoorOpen: boolean;
  speedRatio: number;
}): number {
  const { isCrossing, nearDoor, frontDoorOpen, rearDoorOpen, speedRatio } = params;
  const speedScale = 0.28 + 0.72 * Math.max(0, Math.min(1, speedRatio));
  if (isCrossing) return Math.min(1, 1.0 * speedScale);
  if (nearDoor === 'front' && frontDoorOpen) return Math.min(1, 0.68 * speedScale);
  if (nearDoor === 'rear' && rearDoorOpen) return Math.min(1, 0.68 * speedScale);
  if (nearDoor !== null) return Math.min(1, 0.22 * speedScale);
  return 0;
}

/**
 * Damps the render-only seating camera offset smoothly back to (0, 0, 0).
 * Immediately zeroes the offset when Reduced Screen Effects is enabled.
 */
export function dampSeatEase(offset: EaseOffset, dt: number, reducedEffects: boolean): void {
  if (reducedEffects || dt <= 0) {
    if (reducedEffects) {
      offset.x = 0;
      offset.y = 0;
      offset.z = 0;
    }
    return;
  }
  const decay = Math.exp(-13.5 * dt);
  offset.x *= decay;
  offset.y *= decay;
  offset.z *= decay;
  if (Math.abs(offset.x) < 0.0005) offset.x = 0;
  if (Math.abs(offset.y) < 0.0005) offset.y = 0;
  if (Math.abs(offset.z) < 0.0005) offset.z = 0;
}
