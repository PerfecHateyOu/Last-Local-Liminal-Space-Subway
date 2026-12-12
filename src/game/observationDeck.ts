/**
 * Observation Deck presets, complete Free Play scene bookmarks (viewpoint + atmosphere +
 * temporal train/station timing), and safe player-position & timing validation for LAST LOCAL.
 *
 * Strictly Free Play & off-record: never writes to Story archives, never triggers Story
 * events/achievements, and safely restores segment progress (`ts`), arrival/transit phase,
 * and platform door state (`doorTarget`, `doorOpen`) without replaying audio cues.
 */
import type { TransitLineRoute } from '../types';
import type {
  FreePlayAudioMix,
  FreePlayCrowd,
  FreePlayLighting,
  FreePlayPhotoGuide,
  FreePlayWeather,
} from './freePlayController';
import { pushOutOfCircles, type KeepOutCircle } from './personKeepOut';
import { SEAT_EYE_HEIGHT, STAND_AISLE_Z } from './playerMovement';

export type ObservationPresetId = 'last_service' | 'rain_on_steel' | 'first_light';

export interface ObservationPreset {
  id: ObservationPresetId;
  label: string;
  lighting: FreePlayLighting;
  weather: FreePlayWeather;
  crowd: FreePlayCrowd;
}

export const OBSERVATION_PRESETS: readonly ObservationPreset[] = [
  { id: 'last_service', label: 'Last Service', lighting: 'midnight', weather: 'clear', crowd: 'normal' },
  { id: 'rain_on_steel', label: 'Rain on Steel', lighting: 'dusk', weather: 'rain', crowd: 'empty' },
  { id: 'first_light', label: 'First Light', lighting: 'dawn', weather: 'fog', crowd: 'busy' },
];

export function matchObservationPreset(
  lighting: FreePlayLighting,
  weather: FreePlayWeather,
  crowd: FreePlayCrowd
): ObservationPresetId | null {
  const match = OBSERVATION_PRESETS.find(
    (p) => p.lighting === lighting && p.weather === weather && p.crowd === crowd
  );
  return match ? match.id : null;
}

/**
 * Serializable Free Play temporal snapshot so recalling a pinned scene restores
 * whether the train was stopped at the platform (with exact door openness & remaining dwell)
 * or at a specific point in transit along the segment (`ts`).
 */
export interface ObservationTiming {
  phase: 'ride' | 'stop';
  /** Elapsed time inside the current segment (seconds, clamped to `[0, segLen]`). */
  ts: number;
  /** Target platform door state (`0` closed, `1` open). */
  doorTarget: 0 | 1;
  /** Current sliding door leaf progress (`0..1`, e.g. `0.96` when doors are open at platform). */
  doorOpen: number;
  /** Elapsed dwell seconds since arriving at the Free Play platform (`0..10`), when `phase === 'stop'`. */
  stopElapsed: number;
}

export interface ObservationPin {
  route: TransitLineRoute['id'];
  stop: number;
  segIdx: number;
  name: string;
  position: { x: number; y: number; z: number };
  seated: boolean;
  standingEyeHeight: number;
  yaw: number;
  pitch: number;
  carIndex: 0 | 1 | 2;
  lighting: FreePlayLighting;
  weather: FreePlayWeather;
  crowd: FreePlayCrowd;
  cruiseHold: boolean;
  trestleOverride: boolean;
  audioMix: FreePlayAudioMix;
  photoGuide: FreePlayPhotoGuide;
  ambientHorrorEnabled: boolean;
  /** Optional temporal scene snapshot (backward compatible with older viewpoint-only pins). */
  timing?: ObservationTiming;
}

export interface SanitizedObservationTiming {
  phase: 'ride' | 'stop';
  ts: number;
  doorTarget: 0 | 1;
  doorOpen: number;
  stopElapsed: number;
  /** Remaining seconds until Free Play auto-departure when `phase === 'stop'` (or `null` when riding). */
  departIn: number | null;
  /** Remaining seconds until doors should open when `phase === 'stop'` and doors not yet open (or `null`). */
  openDoorsIn: number | null;
}

export const FREE_PLAY_STOP_DWELL_SEC = 10;
export const FREE_PLAY_DOOR_OPEN_AT_SEC = 2.3;

/**
 * Validates and clamps a pinned temporal snapshot against the target segment length and
 * cruise-hold constraints. Guarantees finite, in-range values and never schedules negative delays.
 */
export function sanitizeObservationTiming(
  timing: ObservationTiming | undefined,
  opts: {
    segLen: number;
    ta: number;
    cruise: number;
    cruiseHold: boolean;
  }
): SanitizedObservationTiming | null {
  if (!timing) return null;
  const safeLen = Number.isFinite(opts.segLen) && opts.segLen > 0 ? opts.segLen : 37;
  const rawDoorTarget: 0 | 1 = timing.doorTarget >= 0.5 ? 1 : 0;
  const rawDoorOpen = Number.isFinite(timing.doorOpen)
    ? Math.max(0, Math.min(1, timing.doorOpen))
    : rawDoorTarget;

  // Cruise hold forces active cruising rather than parked dwell
  if (timing.phase === 'stop' && !opts.cruiseHold) {
    const stopElapsed = Number.isFinite(timing.stopElapsed)
      ? Math.max(0, Math.min(FREE_PLAY_STOP_DWELL_SEC - 1.0, timing.stopElapsed))
      : FREE_PLAY_DOOR_OPEN_AT_SEC + 1.0;
    const departIn = Math.max(1.0, Number((FREE_PLAY_STOP_DWELL_SEC - stopElapsed).toFixed(2)));
    const openDoorsIn =
      rawDoorTarget < 0.5 && stopElapsed < FREE_PLAY_DOOR_OPEN_AT_SEC
        ? Math.max(0.05, Number((FREE_PLAY_DOOR_OPEN_AT_SEC - stopElapsed).toFixed(2)))
        : null;
    return {
      phase: 'stop',
      ts: safeLen,
      doorTarget: rawDoorTarget,
      doorOpen: rawDoorOpen,
      stopElapsed,
      departIn,
      openDoorsIn,
    };
  }

  let ts = Number.isFinite(timing.ts) ? Math.max(0, Math.min(Math.max(0, safeLen - 0.25), timing.ts)) : 0;
  if (opts.cruiseHold) {
    const minCruise = Math.max(0, opts.ta);
    const maxCruise = Math.max(minCruise, opts.ta + Math.max(1, opts.cruise - 2));
    ts = Math.max(minCruise, Math.min(maxCruise, ts));
  }
  return {
    phase: 'ride',
    ts,
    doorTarget: rawDoorTarget,
    doorOpen: rawDoorOpen,
    stopElapsed: 0,
    departIn: null,
    openDoorsIn: null,
  };
}

export interface ObservationSeatInfo {
  center: { x: number; y: number; z: number };
  halfWidth: number;
  occupied: boolean;
}

export interface ValidateObservationPositionParams {
  position: { x: number; y: number; z: number };
  seated: boolean;
  standingEyeHeight: number;
  targetCarIndex: 0 | 1 | 2;
  carEnd: number;
  walkLimit: number;
  keepOutCircles: readonly KeepOutCircle[];
  seatsInCar: readonly ObservationSeatInfo[];
}

export type PositionAdjustmentReason =
  | null
  | 'invalid_coordinates'
  | 'seat_occupied'
  | 'seat_unavailable'
  | 'out_of_bounds'
  | 'obstructed';

export interface ValidatedObservationPosition {
  x: number;
  y: number;
  z: number;
  seated: boolean;
  standingEyeHeight: number;
  carIndex: 0 | 1 | 2;
  openDoor: 'front' | 'rear' | null;
  adjusted: boolean;
  reason: PositionAdjustmentReason;
  notice: string;
}

export const DEFAULT_STANDING_EYE_Y = 1.18;
const MIN_STANDING_EYE_Y = 0.85;
const MAX_STANDING_EYE_Y = 1.75;

/** Matches GameEngine.updateCar's exact walkable aisle half-width (narrower across gangways). */
export function aisleHalfWidthAt(x: number, carEnd: number): number {
  const distance = Math.abs(x);
  return distance > carEnd - 0.15 && distance < carEnd + 1.65 ? 0.36 : 0.68;
}

/** Matches GameEngine.updateCar's exact car-index split at the midpoint of each gangway. */
export function carIndexAtX(x: number, carEnd: number): 0 | 1 | 2 {
  if (x < -(carEnd + 0.75)) return 0;
  if (x > carEnd + 0.75) return 2;
  return 1;
}

/** Required gangway door to ensure the recalled player is never sealed behind a closed door. */
export function requiredGangwayDoor(x: number, carEnd: number): 'front' | 'rear' | null {
  if (x < -(carEnd - 0.32)) return 'front';
  if (x > carEnd - 0.32) return 'rear';
  return null;
}

function defaultCarCenterX(carIndex: 0 | 1 | 2, carEnd: number): number {
  if (carIndex === 0) return -(carEnd + 6.0);
  if (carIndex === 2) return carEnd + 6.0;
  return 0;
}

function isInsideKeepOut(x: number, z: number, circles: readonly KeepOutCircle[]): boolean {
  for (let i = 0; i < circles.length; i++) {
    const c = circles[i];
    if (Math.hypot(x - c.x, z - c.z) < c.r - 1e-3) return true;
  }
  return false;
}

function findClearAisleSpot(
  preferredX: number,
  preferredZ: number,
  carEnd: number,
  walkLimit: number,
  circles: readonly KeepOutCircle[]
): { x: number; z: number } {
  const clampPoint = (px: number, pz: number) => {
    const cx = Math.max(-walkLimit, Math.min(walkLimit, px));
    const maxZ = aisleHalfWidthAt(cx, carEnd);
    const cz = Math.max(-maxZ, Math.min(maxZ, pz));
    return { x: cx, z: cz };
  };

  // First try direct pushOutOfCircles + re-clamp (standard collision solver)
  const clamped = clampPoint(preferredX, preferredZ);
  const pushed = pushOutOfCircles(clamped.x, clamped.z, circles, clamped.x, clamped.z);
  const settled = clampPoint(pushed.x, pushed.z);
  if (!isInsideKeepOut(settled.x, settled.z, circles)) {
    return settled;
  }

  // Fallback search over nearby aisle candidates within the same car / neighborhood
  const dxSteps = [0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6, 2.4, -2.4, 3.5, -3.5, 5.0, -5.0];
  const dzSteps = [0, 0.3, -0.3, 0.55, -0.55];
  for (const dx of dxSteps) {
    for (const dz of dzSteps) {
      const cand = clampPoint(clamped.x + dx, clamped.z + dz);
      if (!isInsideKeepOut(cand.x, cand.z, circles)) {
        return cand;
      }
    }
  }

  return settled;
}

/**
 * Validates a saved Observation Deck player viewpoint against train bounds, standing passenger
 * keep-out circles, and bench seat occupancy. Never returns non-finite or out-of-bounds coordinates;
 * when adjusted, reports a clear human-readable notice.
 */
export function validateObservationPosition(
  params: ValidateObservationPositionParams
): ValidatedObservationPosition {
  const { position, seated, targetCarIndex, carEnd, walkLimit, keepOutCircles, seatsInCar } = params;
  const safeStandY =
    Number.isFinite(params.standingEyeHeight) &&
    params.standingEyeHeight >= MIN_STANDING_EYE_Y &&
    params.standingEyeHeight <= MAX_STANDING_EYE_Y
      ? params.standingEyeHeight
      : DEFAULT_STANDING_EYE_Y;

  const coordsFinite =
    Number.isFinite(position.x) && Number.isFinite(position.y) && Number.isFinite(position.z);
  if (!coordsFinite) {
    const safeCar: 0 | 1 | 2 = targetCarIndex === 0 || targetCarIndex === 2 ? targetCarIndex : 1;
    const spot = findClearAisleSpot(defaultCarCenterX(safeCar, carEnd), 0, carEnd, walkLimit, keepOutCircles);
    return {
      x: spot.x,
      y: safeStandY,
      z: spot.z,
      seated: false,
      standingEyeHeight: safeStandY,
      carIndex: carIndexAtX(spot.x, carEnd),
      openDoor: requiredGangwayDoor(spot.x, carEnd),
      adjusted: true,
      reason: 'invalid_coordinates',
      notice: 'Pinned viewpoint was outside valid coordinates; moved to a safe aisle spot.',
    };
  }

  // Seated restoration path: validate the matching bench seat in the target car
  if (seated) {
    const matchedSeat = seatsInCar.find(
      (s) =>
        Math.abs(position.x - s.center.x) <= s.halfWidth + 0.15 &&
        Math.sign(position.z) === Math.sign(s.center.z)
    );
    if (matchedSeat && !matchedSeat.occupied) {
      return {
        x: matchedSeat.center.x,
        y: SEAT_EYE_HEIGHT,
        z: matchedSeat.center.z,
        seated: true,
        standingEyeHeight: safeStandY,
        carIndex: carIndexAtX(matchedSeat.center.x, carEnd),
        openDoor: requiredGangwayDoor(matchedSeat.center.x, carEnd),
        adjusted: false,
        reason: null,
        notice: 'Viewpoint recalled.',
      };
    }

    const aisleZ = (position.z >= 0 ? 1 : -1) * STAND_AISLE_Z;
    const fallback = findClearAisleSpot(position.x, aisleZ, carEnd, walkLimit, keepOutCircles);
    const reason: PositionAdjustmentReason = matchedSeat ? 'seat_occupied' : 'seat_unavailable';
    return {
      x: fallback.x,
      y: safeStandY,
      z: fallback.z,
      seated: false,
      standingEyeHeight: safeStandY,
      carIndex: carIndexAtX(fallback.x, carEnd),
      openDoor: requiredGangwayDoor(fallback.x, carEnd),
      adjusted: true,
      reason,
      notice:
        reason === 'seat_occupied'
          ? 'Pinned seat is now occupied; restored standing nearby in the aisle.'
          : 'Pinned seat is unavailable; restored standing nearby in the aisle.',
    };
  }

  // Standing restoration path: check bounds + height + standing passenger keep-out circles
  const clampedX = Math.max(-walkLimit, Math.min(walkLimit, position.x));
  const maxZ = aisleHalfWidthAt(clampedX, carEnd);
  const clampedZ = Math.max(-maxZ, Math.min(maxZ, position.z));
  const clampedY = Math.max(MIN_STANDING_EYE_Y, Math.min(MAX_STANDING_EYE_Y, position.y));
  const outOfBounds =
    Math.abs(clampedX - position.x) > 0.02 ||
    Math.abs(clampedZ - position.z) > 0.02 ||
    Math.abs(clampedY - position.y) > 0.02;

  const clear = findClearAisleSpot(clampedX, clampedZ, carEnd, walkLimit, keepOutCircles);
  const obstructed = Math.hypot(clear.x - clampedX, clear.z - clampedZ) > 0.02;

  if (obstructed) {
    return {
      x: clear.x,
      y: clampedY,
      z: clear.z,
      seated: false,
      standingEyeHeight: clampedY,
      carIndex: carIndexAtX(clear.x, carEnd),
      openDoor: requiredGangwayDoor(clear.x, carEnd),
      adjusted: true,
      reason: 'obstructed',
      notice: 'Pinned spot was obstructed by a passenger; adjusted to a nearby clear aisle spot.',
    };
  }

  if (outOfBounds) {
    return {
      x: clear.x,
      y: clampedY,
      z: clear.z,
      seated: false,
      standingEyeHeight: clampedY,
      carIndex: carIndexAtX(clear.x, carEnd),
      openDoor: requiredGangwayDoor(clear.x, carEnd),
      adjusted: true,
      reason: 'out_of_bounds',
      notice: 'Pinned position was outside walkable bounds; adjusted to the nearest safe spot.',
    };
  }

  return {
    x: clear.x,
    y: clampedY,
    z: clear.z,
    seated: false,
    standingEyeHeight: clampedY,
    carIndex: carIndexAtX(clear.x, carEnd),
    openDoor: requiredGangwayDoor(clear.x, carEnd),
    adjusted: false,
    reason: null,
    notice: 'Viewpoint recalled.',
  };
}
