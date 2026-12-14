/**
 * Scripted Encounter Director (12 GDD Set-Pieces) for Last Local.
 *
 * Orchestrates deterministic, non-scorable atmospheric beats anchored to
 * specific segments across Acts I–III:
 * - Never alters anomaly counts, targets, or False Stop tells
 * - Always finishes with >= 8 seconds clearance before braking/arrival
 * - Gracefully degrades under Screen Effects: Reduced (no flickers/shakes)
 * - Uses its own isolated deterministic PRNG stream (`encounters`)
 */
import { t } from '../i18n';
import type { SegmentDef } from '../types';

export type ScriptedEncounterId =
  | 'e01_hoyt_departure'
  | 'e02_first_reflection'
  | 'e03_mirror_express'
  | 'e04_bedford_relay'
  | 'e05_haven_breathing'
  | 'e06_unscheduled_halt'
  | 'e07_blackout_turn'
  | 'e08_chorus_glance'
  | 'e09_metro_bleed'
  | 'e10_nassau_count'
  | 'e11_greenpoint_voicemail'
  | 'e12_trestle_third_track';

export interface ScriptedEncounterDef {
  id: ScriptedEncounterId;
  /** Segment stop number this encounter anchors to. */
  stop: number;
  /** True only for unscheduled 6b segment. */
  b?: boolean;
  /** Seconds after segment departure to trigger (always safely mid-cruise). */
  triggerAt: number;
  /** Which audio/world effect kind the engine executes. */
  effect:
    | 'outer_echo'
    | 'glass_hum'
    | 'mirror_pass'
    | 'relay_chime'
    | 'haven_fan'
    | 'unscheduled_groan'
    | 'blackout_footstep'
    | 'chorus_glance'
    | 'metro_bleed'
    | 'strap_sway'
    | 'voicemail_cut'
    | 'trestle_parallel';
  /** Optional recurring passenger whose missable note is linked to this beat. */
  passengerMissable?:
    | 'elena_reyes'
    | 'martin_reyes'
    | 'hector_alvarez'
    | 'nadia_okafor'
    | 'devon_park'
    | 'arthur_kowalski'
    | 'mei_lin'
    | 'ninth_rider';
  readonly title: string;
  readonly cue: string;
}

function defEncounter(
  id: ScriptedEncounterId,
  stop: number,
  triggerAt: number,
  effect: ScriptedEncounterDef['effect'],
  opts?: { b?: boolean; passengerMissable?: ScriptedEncounterDef['passengerMissable'] }
): ScriptedEncounterDef {
  return {
    id,
    stop,
    b: opts?.b,
    triggerAt,
    effect,
    passengerMissable: opts?.passengerMissable,
    get title() {
      return t(`encounters.${id}.title`);
    },
    get cue() {
      return t(`encounters.${id}.cue`);
    },
  };
}

export const SCRIPTED_ENCOUNTERS: readonly ScriptedEncounterDef[] = [
  defEncounter('e01_hoyt_departure', 2, 11, 'outer_echo', { passengerMissable: 'elena_reyes' }),
  defEncounter('e02_first_reflection', 3, 13, 'glass_hum', { passengerMissable: 'devon_park' }),
  defEncounter('e03_mirror_express', 4, 15, 'mirror_pass', { passengerMissable: 'nadia_okafor' }),
  defEncounter('e04_bedford_relay', 5, 14, 'relay_chime', { passengerMissable: 'arthur_kowalski' }),
  defEncounter('e05_haven_breathing', 6, 12, 'haven_fan', { passengerMissable: 'hector_alvarez' }),
  defEncounter('e06_unscheduled_halt', 6, 9, 'unscheduled_groan', { b: true }),
  defEncounter('e07_blackout_turn', 7, 15, 'blackout_footstep', { passengerMissable: 'ninth_rider' }),
  defEncounter('e08_chorus_glance', 8, 16, 'chorus_glance', { passengerMissable: 'mei_lin' }),
  defEncounter('e09_metro_bleed', 9, 14, 'metro_bleed', { passengerMissable: 'hector_alvarez' }),
  defEncounter('e10_nassau_count', 10, 13, 'strap_sway', { passengerMissable: 'martin_reyes' }),
  defEncounter('e11_greenpoint_voicemail', 11, 10, 'voicemail_cut', { passengerMissable: 'elena_reyes' }),
  defEncounter('e12_trestle_third_track', 12, 14, 'trestle_parallel', { passengerMissable: 'martin_reyes' }),
];

export interface EncounterExecutionContext {
  reducedEffects: boolean;
  /** Seconds remaining until braking begins on this stretch. */
  timeUntilBraking: number;
  /** Play a 3D-positioned or panned sound cue. */
  onTrigger: (enc: ScriptedEncounterDef) => void;
}

export class EncounterDirector {
  private planned: ScriptedEncounterDef | null = null;
  private firedThisSeg = false;
  private firedIds = new Set<ScriptedEncounterId>();

  public reset(): void {
    this.planned = null;
    this.firedThisSeg = false;
    this.firedIds.clear();
  }

  public planSegment(seg: SegmentDef, opts?: { freePlay?: boolean; tutorial?: boolean }): ScriptedEncounterDef | null {
    this.planned = null;
    this.firedThisSeg = false;
    if (opts?.freePlay || opts?.tutorial) return null;
    const match = SCRIPTED_ENCOUNTERS.find(
      (e) => e.stop === seg.stop && Boolean(e.b) === Boolean(seg.b) && !this.firedIds.has(e.id)
    );
    this.planned = match ?? null;
    return this.planned;
  }

  /**
   * Poll during segment cruise. Guarantees >= 8 s clearance before braking so
   * arrival flicker / door tells remain 100% isolated.
   */
  public update(segTime: number, ctx: EncounterExecutionContext): ScriptedEncounterDef | null {
    if (!this.planned || this.firedThisSeg) return null;
    if (segTime < this.planned.triggerAt) return null;
    if (ctx.timeUntilBraking < 8) {
      // Missed safe mid-cruise window; skip cleanly rather than crowd braking cues
      this.firedThisSeg = true;
      return null;
    }
    const enc = this.planned;
    this.firedThisSeg = true;
    this.firedIds.add(enc.id);
    ctx.onTrigger(enc);
    return enc;
  }

  public getFiredIds(): ScriptedEncounterId[] {
    return Array.from(this.firedIds);
  }

  public getPlanned(): ScriptedEncounterDef | null {
    return this.planned;
  }
}
