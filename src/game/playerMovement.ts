import * as THREE from 'three';
import { PERSON_KEEP_OUT, type KeepOutCircle } from './personKeepOut';
import type { BenchSeat } from '../graphics/seatBench';
import type { PersonObject } from '../types';

export const SEAT_INTERACT_MAX_DIST = 1.7;
export const SEAT_RAY_MIN_Z_DIR = 0.1;
export const SEAT_RAY_MIN_Y = 0.35;
export const SEAT_RAY_MAX_Y = 1.02;
export const SEAT_EYE_HEIGHT = 1.08;
export const STAND_AISLE_Z = 0.58;

/**
 * Collect floor keep-out circles around every currently visible standing passenger.
 * Reuses a caller-supplied Vector3 scratch buffer to avoid per-frame allocations.
 */
export function collectStandingKeepOutCircles(
  passengers: readonly PersonObject[],
  scratchPos: THREE.Vector3
): KeepOutCircle[] {
  const out: KeepOutCircle[] = [];
  for (let i = 0; i < passengers.length; i++) {
    const p = passengers[i];
    if (!p.standing) continue;
    let shown = true;
    for (let o: THREE.Object3D | null = p.g; o; o = o.parent) {
      if (!o.visible) {
        shown = false;
        break;
      }
    }
    if (!shown) continue;
    p.g.getWorldPosition(scratchPos);
    out.push({ x: scratchPos.x, z: scratchPos.z, r: PERSON_KEEP_OUT });
  }
  return out;
}

export interface FindSeatInViewParams {
  ray: THREE.Ray;
  seats: readonly BenchSeat[];
  blockedAt: number;
  allPassengers: readonly PersonObject[];
  parents: readonly PersonObject[];
  extraPerson: PersonObject;
  freePlay: boolean;
  scratchPos: THREE.Vector3;
}

/**
 * Ray-intersect the active car's bench seats while respecting occlusion distance and scripted
 * passenger reservations (so spawning commuters never overlap a seated player).
 */
export function findSeatInView(params: FindSeatInViewParams): BenchSeat | null {
  const { ray, seats, blockedAt, allPassengers, parents, extraPerson, freePlay, scratchPos } = params;
  const { origin, direction } = ray;
  if (Math.abs(direction.z) < SEAT_RAY_MIN_Z_DIR) return null;

  const seat = seats.find(({ center, halfWidth }) => {
    const distance = (center.z - origin.z) / direction.z;
    if (distance <= 0 || distance > SEAT_INTERACT_MAX_DIST || distance > blockedAt) return false;
    const y = origin.y + distance * direction.y;
    const x = origin.x + distance * direction.x;
    return y >= SEAT_RAY_MIN_Y && y <= SEAT_RAY_MAX_Y && Math.abs(x - center.x) < halfWidth;
  });
  if (!seat) return null;

  const reserved = allPassengers.some((p) => {
    if (p.standing || (freePlay && (parents.includes(p) || p === extraPerson))) return false;
    const pos = p.g.getWorldPosition(scratchPos);
    return Math.abs(pos.x - seat.center.x) < seat.halfWidth && Math.sign(pos.z) === Math.sign(seat.center.z);
  });
  return reserved ? null : seat;
}
