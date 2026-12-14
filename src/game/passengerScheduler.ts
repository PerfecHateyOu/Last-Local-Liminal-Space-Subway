/**
 * Dynamic Station Boarding & Alighting Scheduler for Last Local.
 *
 * Gives the subway consist living stop-to-stop rhythm by smoothly moving
 * scheduled background commuters (`crowd`, `carAPassengers`, `carCPassengers`)
 * through the platform doors during station dwell without ever hiding or
 * interfering with Car B's core anomaly targets (`s1`, `s2`, `s3`, `seat6`).
 */
import type { PersonObject } from '../types';

export interface ScheduledRider {
  tid: string;
  boardStop: number;
  exitStop: number;
  /** Door X coordinate this rider walks toward when boarding/alighting. */
  doorX: number;
}

export const RIDER_SCHEDULES: readonly ScheduledRider[] = [
  // Car B crowd riders (only visible on crowd segments; shift subtly at station dwell)
  { tid: 'c1', boardStop: 1, exitStop: 6, doorX: -5.4 },
  { tid: 'c2', boardStop: 2, exitStop: 12, doorX: 5.4 },
  { tid: 'c3', boardStop: 5, exitStop: 13, doorX: 5.4 },
  // Car A recurring riders (Arthur Kowalski & late-shift commuters)
  { tid: 'pa1', boardStop: 1, exitStop: 8, doorX: -19.5 },
  { tid: 'pa2', boardStop: 5, exitStop: 13, doorX: -15.2 },
  // Car C recurring riders (Mei Lin & rear-car riders)
  { tid: 'pc1', boardStop: 7, exitStop: 12, doorX: 15.2 },
  { tid: 'pc2', boardStop: 1, exitStop: 10, doorX: 23.0 },
];

export interface BoardingTransition {
  tid: string;
  action: 'board' | 'exit';
  /** 0..1 progress across station open-door dwell. */
  progress: number;
}

export class PassengerScheduler {
  private lastStop = 1;
  private activeTransitions: BoardingTransition[] = [];

  public reset(): void {
    this.lastStop = 1;
    this.activeTransitions = [];
  }

  /**
   * Plan boarding/alighting transitions when arriving at `stopNum`.
   * Pure deterministic schedule — zero RNG side effects on other subsystems.
   */
  public onArriveStop(stopNum: number): BoardingTransition[] {
    this.lastStop = stopNum;
    this.activeTransitions = [];
    for (const sched of RIDER_SCHEDULES) {
      if (sched.boardStop === stopNum) {
        this.activeTransitions.push({ tid: sched.tid, action: 'board', progress: 0 });
      } else if (sched.exitStop === stopNum) {
        this.activeTransitions.push({ tid: sched.tid, action: 'exit', progress: 0 });
      }
    }
    return this.activeTransitions;
  }

  public getTransitions(): readonly BoardingTransition[] {
    return this.activeTransitions;
  }

  /**
   * Apply smooth, allocation-free door-dwell motion to scheduled adjacent/crowd riders.
   * Never touches Car B's core anomaly targets (`parents`, `strangers`, `extraPerson`).
   */
  public updateDwell(
    dt: number,
    dwellFraction: number,
    riders: readonly PersonObject[],
    opts?: { freePlay?: boolean; emptyCarActive?: boolean }
  ): void {
    if (opts?.emptyCarActive || !this.activeTransitions.length) return;
    const t = Math.max(0, Math.min(1, dwellFraction));
    const smooth = t * t * (3 - 2 * t);

    for (const tr of this.activeTransitions) {
      tr.progress = Math.min(1, tr.progress + dt * 0.45);
      const person = riders.find((p) => p.tid === tr.tid);
      if (!person || !person.home) continue;

      // Subtle step toward/from the near platform door side (-Z) during open doors
      const offsetZ = tr.action === 'board' ? -0.45 * (1 - smooth) : -0.55 * smooth;
      person.g.position.z = person.home.z + offsetZ;

      // Only toggle visibility for Car A/C ambient riders; Car B crowd obeys segment flags
      if (person.carIndex === 0 || person.carIndex === 2) {
        if (tr.action === 'board') {
          person.g.visible = true;
        } else if (tr.action === 'exit' && smooth > 0.92 && !opts?.freePlay) {
          person.g.visible = false;
        }
      }
    }
  }

  /** Restore scheduled home positions once doors close and the train departs. */
  public onDepartStop(
    stopNum: number,
    riders: readonly PersonObject[],
    opts?: { freePlay?: boolean; emptyCarActive?: boolean }
  ): void {
    this.activeTransitions = [];
    for (const sched of RIDER_SCHEDULES) {
      const person = riders.find((p) => p.tid === sched.tid);
      if (!person || !person.home) continue;
      person.g.position.copy(person.home);
      if (!opts?.emptyCarActive && (person.carIndex === 0 || person.carIndex === 2) && !opts?.freePlay) {
        const present = stopNum >= sched.boardStop && stopNum < sched.exitStop;
        person.g.visible = present;
      }
    }
  }

  public getLastStop(): number {
    return this.lastStop;
  }
}
