/**
 * Recurring Cast & Passenger Dossier (8 Characters) for Last Local.
 *
 * Maps the 8 GDD characters onto the existing 3-car consist without disturbing
 * core Car B anomaly target IDs (mom, dad, s1, s2, s3, seat6) or E2E contracts.
 * Persists observed passengers and missable witness beats in `gtrain-passengers`
 * (off-record safe during Practice / Debug / Free Play).
 */
import { t } from '../i18n';
import { offRecord } from './practice';
import { safeReadJson, safeWriteJson } from './saveManager';

export const PASSENGERS_STORAGE_KEY = 'gtrain-passengers';

export type PassengerId =
  | 'elena_reyes'
  | 'martin_reyes'
  | 'hector_alvarez'
  | 'nadia_okafor'
  | 'devon_park'
  | 'arthur_kowalski'
  | 'mei_lin'
  | 'ninth_rider';

export interface PassengerDef {
  id: PassengerId;
  /** Target IDs in the 3D scene that represent this recurring passenger. */
  tids: readonly string[];
  carIndex: 0 | 1 | 2;
  boardStop: number;
  exitStop: number;
  readonly name: string;
  readonly role: string;
  readonly schedule: string;
  readonly routine: string;
  readonly missable: string;
}

export interface PassengerArchiveEntry {
  firstSeen: number;
  ridesSeen: number;
  missableWitnessed?: boolean;
}

export type PassengerArchive = Partial<Record<PassengerId, PassengerArchiveEntry>>;

function defPassenger(
  id: PassengerId,
  tids: readonly string[],
  carIndex: 0 | 1 | 2,
  boardStop: number,
  exitStop: number
): PassengerDef {
  return {
    id,
    tids,
    carIndex,
    boardStop,
    exitStop,
    get name() {
      return t(`passengers.${id}.name`);
    },
    get role() {
      return t(`passengers.${id}.role`);
    },
    get schedule() {
      return t(`passengers.${id}.schedule`);
    },
    get routine() {
      return t(`passengers.${id}.routine`);
    },
    get missable() {
      return t(`passengers.${id}.missable`);
    },
  };
}

export const PASSENGERS: Record<PassengerId, PassengerDef> = {
  elena_reyes: defPassenger('elena_reyes', ['mom'], 1, 1, 13),
  martin_reyes: defPassenger('martin_reyes', ['dad'], 1, 1, 13),
  hector_alvarez: defPassenger('hector_alvarez', ['s1'], 1, 1, 9),
  nadia_okafor: defPassenger('nadia_okafor', ['s2'], 1, 2, 10),
  devon_park: defPassenger('devon_park', ['s3'], 1, 3, 11),
  arthur_kowalski: defPassenger('arthur_kowalski', ['pa2', 'c3'], 0, 5, 13),
  mei_lin: defPassenger('mei_lin', ['pc1', 'c2'], 2, 7, 12),
  ninth_rider: defPassenger('ninth_rider', ['seat6'], 1, 7, 13),
};

export const PASSENGER_IDS = Object.keys(PASSENGERS) as PassengerId[];

const TID_TO_PASSENGER = new Map<string, PassengerId>();
for (const id of PASSENGER_IDS) {
  for (const tid of PASSENGERS[id].tids) {
    TID_TO_PASSENGER.set(tid, id);
  }
}

export function passengerIdForTid(tid: string | null | undefined): PassengerId | null {
  if (!tid) return null;
  return TID_TO_PASSENGER.get(tid) ?? null;
}

export function loadPassengerArchive(): PassengerArchive {
  const raw = safeReadJson<PassengerArchive>(PASSENGERS_STORAGE_KEY, {});
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}

export function getWitnessedPassengerCount(archive: PassengerArchive = loadPassengerArchive()): number {
  return PASSENGER_IDS.filter((id) => !!archive[id]).length;
}

/**
 * Records that the player observed a recurring passenger on this ride.
 * Returns true if this is a brand-new discovery in the persistent archive.
 */
export function observePassenger(
  id: PassengerId,
  opts?: { freePlay?: boolean; missable?: boolean }
): { newlyDiscovered: boolean; totalDiscovered: number } {
  const current = loadPassengerArchive();
  if (opts?.freePlay || offRecord()) {
    return { newlyDiscovered: false, totalDiscovered: getWitnessedPassengerCount(current) };
  }
  const existing = current[id];
  const newlyDiscovered = !existing;
  const now = Date.now();
  current[id] = {
    firstSeen: existing?.firstSeen ?? now,
    ridesSeen: (existing?.ridesSeen ?? 0) + 1,
    missableWitnessed: Boolean(existing?.missableWitnessed || opts?.missable),
  };
  safeWriteJson(PASSENGERS_STORAGE_KEY, current);
  return { newlyDiscovered, totalDiscovered: getWitnessedPassengerCount(current) };
}

export function witnessPassengerMissable(
  id: PassengerId,
  opts?: { freePlay?: boolean }
): boolean {
  if (opts?.freePlay || offRecord()) return false;
  const current = loadPassengerArchive();
  const existing = current[id];
  if (existing?.missableWitnessed) return false;
  current[id] = {
    firstSeen: existing?.firstSeen ?? Date.now(),
    ridesSeen: Math.max(1, existing?.ridesSeen ?? 1),
    missableWitnessed: true,
  };
  return safeWriteJson(PASSENGERS_STORAGE_KEY, current).ok;
}
