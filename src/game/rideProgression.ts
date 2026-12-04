import { NIGHTMARE, TA, TD, V } from '../constants';
import type { SegmentDef } from '../types';

/** Seconds an anomaly is guaranteed to remain before station doors open, on stretches long enough for it. */
export const MIN_ANOMALY_NOTICE_SEC = 15;
/** Default cruise seconds when a segment definition omits an explicit cruise duration. */
export const DEFAULT_CRUISE_SEC = 26;
/** Minimum notice buffer before deceleration end for short segments. */
export const MIN_DECEL_BUFFER_SEC = 4;
/** Minimum initial stretch elapsed time before an anomaly can close out on very short stretches. */
export const SHORT_STRETCH_FLOOR_SEC = 12;

export function smoothstep01(x: number): number {
  const clamped = Math.max(0, Math.min(1, x));
  return clamped * clamped * (3 - 2 * clamped);
}

/** Top train speed (m/s), scaled for Nightmare mode. */
export function topSpeedFor(nightmare: boolean): number {
  return V * (nightmare ? NIGHTMARE.speed : 1);
}

/** Seconds at top speed between stations, shortened in Nightmare mode. */
export function cruiseDurationOf(seg: SegmentDef, nightmare: boolean): number {
  return (seg.cruise || DEFAULT_CRUISE_SEC) * (nightmare ? NIGHTMARE.cruise : 1);
}

/** Total travel duration (accel + cruise + decel) for a segment in seconds. */
export function segmentLengthOf(seg: SegmentDef, nightmare: boolean): number {
  return TA + cruiseDurationOf(seg, nightmare) + TD;
}

/**
 * Latest time an anomaly may appear in a stretch while leaving at least MIN_ANOMALY_NOTICE_SEC
 * before station arrival (or whatever shorter stretches like 6b can spare).
 */
export function lastAnomalyChanceOf(seg: SegmentDef, nightmare: boolean, minNotice = MIN_ANOMALY_NOTICE_SEC): number {
  const length = segmentLengthOf(seg, nightmare);
  return length - Math.max(TD + MIN_DECEL_BUFFER_SEC, Math.min(minNotice, length - SHORT_STRETCH_FLOOR_SEC));
}

/** Total track distance (meters) covered by a segment. */
export function segmentDistanceOf(seg: SegmentDef, nightmare: boolean): number {
  const v = topSpeedFor(nightmare);
  return v * (TA / 2 + cruiseDurationOf(seg, nightmare) + TD / 2);
}

/** Instantaneous train velocity (m/s) at time t (seconds) within a segment. */
export function segmentVelocityAt(seg: SegmentDef, t: number, nightmare: boolean): number {
  const v = topSpeedFor(nightmare);
  const c = cruiseDurationOf(seg, nightmare);
  if (t < TA) return v * smoothstep01(t / TA);
  if (t < TA + c) return v;
  if (t < TA + c + TD) return v * (1 - smoothstep01((t - TA - c) / TD));
  return 0;
}

/** Cumulative distance (meters) traveled along a segment at time t (seconds). */
export function segmentPositionAt(seg: SegmentDef, t: number, nightmare: boolean): number {
  const v = topSpeedFor(nightmare);
  const c = cruiseDurationOf(seg, nightmare);
  if (t <= TA) {
    const u = Math.max(0, t) / TA;
    return v * TA * (u * u * u - (u * u * u * u) / 2);
  }
  let pos = (v * TA) / 2;
  if (t <= TA + c) return pos + v * (t - TA);
  pos += v * c;
  const u = Math.min(1, (t - TA - c) / TD);
  return pos + v * TD * (u - (u * u * u - (u * u * u * u) / 2));
}
