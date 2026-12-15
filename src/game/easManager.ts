/**
 * Emergency Alert System (EAS) Narrative Subsystem for Last Local.
 *
 * Reusable fictional transit emergency broadcast engine anchored by the signature
 * 4-phase "Civil Emergency" encounter, with 7 additional variant templates for
 * Free Play sandboxing and future campaign expansion.
 *
 * Design invariants:
 * - Player retains full movement, camera, Polaroid, EVP, and seating control throughout.
 * - Never alters Story Mode anomaly counts, targets, or False Stop Trial tells.
 * - Uses its own isolated deterministic stream and gracefully degrades under
 *   Reduced Screen Effects / Flashing Lights Off.
 */
import { offRecord } from './practice';
import { safeReadJson, safeWriteJson } from './saveManager';
import { routeManager } from './routeManager';
import { fillRoute } from './routeText';

export type EasVariantId =
  | 'civil_emergency'
  | 'missing_person'
  | 'shelter_in_place'
  | 'service_suspension'
  | 'evacuation_order'
  | 'required_weekly_test'
  | 'all_clear'
  | 'presidential_override';

export type EasPhase =
  | 'idle'
  | 'phase1_interruption'
  | 'phase2_broadcast'
  | 'phase3_contradiction'
  | 'phase4_realization'
  | 'aftermath';

export type EasLedMode = 'normal' | 'eas_red' | 'eas_amber';

export type EasFragmentId =
  | 'eas_display_photo'
  | 'eas_corrupted_evp'
  | 'eas_alternate_car'
  | 'eas_fourteenth_rider'
  | 'eas_window_entity';

export interface EasBroadcastBeat {
  /** Short classification banner on the LED display & caption header. */
  header: string;
  /** Transit authority / timestamp line. */
  meta: string;
  /** Full readable broadcast body (shown in complete captions and PA voice). */
  lines: readonly string[];
  /** Concise marquee string scrolled across the 3D LED destination signs. */
  ledMarquee: string;
  /** LED display color mode. */
  ledMode: EasLedMode;
  /** PA audio degradation tier (0 official -> 3 severe distortion). */
  distortionTier: 0 | 1 | 2 | 3;
}

export interface EasVariantDef {
  id: EasVariantId;
  title: string;
  classification: string;
  rarity: 'Rare' | 'Very Rare' | 'Uncommon';
  severity: 'High' | 'Critical' | 'Moderate';
  concept: string;
  timestamp: string;
  /** Total duration in seconds (90-180s design range; 112s default for Civil Emergency). */
  durationSec: number;
  phase2: EasBroadcastBeat;
  phase3: EasBroadcastBeat;
  phase4: EasBroadcastBeat;
  /** Alternate broadcast heard/seen if the player changes subway cars during EAS. */
  carAMarquee: string;
  carACaption: string;
  carCMarquee: string;
  carCCaption: string;
}

export const EAS_VARIANTS: Record<EasVariantId, EasVariantDef> = {
  civil_emergency: {
    id: 'civil_emergency',
    title: 'Civil Emergency',
    classification: 'Environmental / Psychological',
    rarity: 'Rare',
    severity: 'High',
    concept: 'An unauthorized passenger is aboard.',
    timestamp: '02:47 AM',
    durationSec: 112,
    phase2: {
      header: 'CIVIL EMERGENCY MESSAGE',
      meta: 'NEW YORK CITY TRANSIT AUTHORITY · 02:47 AM',
      lines: [
        'An unidentified condition has been reported aboard select overnight subway services.',
        'Passengers are advised to remain seated.',
        'Do not acknowledge individuals standing between subway cars.',
        'Do not respond to announcements made using your name.',
        'Transit personnel will arrive shortly. THIS MESSAGE WILL REPEAT.',
      ],
      ledMarquee:
        'CIVIL EMERGENCY MESSAGE *** NYCT 02:47 AM *** REMAIN SEATED *** DO NOT ACKNOWLEDGE INDIVIDUALS BETWEEN CARS *** DO NOT RESPOND TO YOUR NAME *** THIS MESSAGE WILL REPEAT *** ',
      ledMode: 'eas_red',
      distortionTier: 1,
    },
    phase3: {
      header: 'EMERGENCY MESSAGE UPDATE',
      meta: 'NEW YORK CITY TRANSIT AUTHORITY · 02:47 AM (UPDATED)',
      lines: [
        'Disregard the previous instructions.',
        'Transit personnel are already aboard.',
        'Please identify any passenger who has not acknowledged this message.',
        'Remain standing. Do not look outside.',
      ],
      ledMarquee:
        'EMERGENCY MESSAGE UPDATE *** DISREGARD PREVIOUS INSTRUCTIONS *** TRANSIT PERSONNEL ARE ALREADY ABOARD *** REMAIN STANDING *** DO NOT LOOK OUTSIDE *** ',
      ledMode: 'eas_amber',
      distortionTier: 2,
    },
    phase4: {
      header: 'FINAL SERVICE ADVISORY',
      meta: 'TRANSIT CONTAINMENT CHANNEL · 02:47 AM',
      lines: [
        'There are currently 14 passengers aboard this train.',
        'There should be 13.',
        'Please remain calm while we determine which of you does not belong.',
        '… We have identified you.',
      ],
      ledMarquee:
        'FINAL SERVICE ADVISORY *** 14 PASSENGERS ABOARD *** THERE SHOULD BE 13 *** REMAIN CALM *** WE HAVE IDENTIFIED YOU *** ',
      ledMode: 'eas_red',
      distortionTier: 3,
    },
    carAMarquee: 'CAR A OVERRIDE *** DO NOT RETURN TO CAR B *** CAB SEALED UNTIL HEADCOUNT COMPLETE *** ',
    carACaption: 'CAR A ADVISORY: Do not return to Car B. Headcount discrepancy isolated to mid-train consist.',
    carCMarquee: 'CAR C OVERRIDE *** 14 SIGNATURES DETECTED *** REMAIN BEHIND BULKHEAD DOOR *** ',
    carCCaption: 'CAR C ADVISORY: Passenger manifest mismatch detected in Car B. Do not open connecting door.',
  },
  missing_person: {
    id: 'missing_person',
    title: 'Missing Person',
    classification: 'Regional Transit Bulletin',
    rarity: 'Rare',
    severity: 'High',
    concept: 'The description matches the protagonist.',
    timestamp: '02:51 AM',
    durationSec: 98,
    phase2: {
      header: 'MISSING PERSON ADVISORY',
      meta: 'NYC EMERGENCY MANAGEMENT · 02:51 AM',
      lines: [
        'Authorities are seeking a lone overnight commuter last seen boarding the {line} local.',
        'Individual was carrying a dark coat, an instant camera, and an unmarked transit card.',
        'If spotted aboard this train, do not approach directly.',
      ],
      ledMarquee:
        'MISSING PERSON ADVISORY *** LAST SEEN BOARDING {line} LOCAL *** CARRYING INSTANT CAMERA *** DO NOT APPROACH *** ',
      ledMode: 'eas_amber',
      distortionTier: 1,
    },
    phase3: {
      header: 'BULLETIN CORRECTION',
      meta: 'NYC EMERGENCY MANAGEMENT · 02:51 AM',
      lines: [
        'Disregard prior travel time. Subject never exited {originShort}.',
        'Subject appears unaware the search concluded hours ago.',
        'Do not inform the subject that they are already listed.',
      ],
      ledMarquee:
        'CORRECTION *** SUBJECT NEVER EXITED {originShort} *** DO NOT INFORM SUBJECT *** REMAIN STILL *** ',
      ledMode: 'eas_red',
      distortionTier: 2,
    },
    phase4: {
      header: 'CASE CLOSED — LOCATED',
      meta: 'TRANSIT CONTROL · 02:51 AM',
      lines: [
        'Missing commuter confirmed seated in Car B.',
        'Thank you for keeping your eyes forward.',
        'No further search is required.',
      ],
      ledMarquee:
        'LOCATED *** MISSING COMMUTER CONFIRMED IN CAR B *** NO FURTHER SEARCH REQUIRED *** ',
      ledMode: 'eas_red',
      distortionTier: 3,
    },
    carAMarquee: 'MISSING PERSON UPDATE *** SUBJECT MOVED FORWARD INTO CAR A *** ',
    carACaption: 'CAR A BULLETIN: Subject has left their assigned seat and moved forward toward the lead cab.',
    carCMarquee: 'MISSING PERSON UPDATE *** SUBJECT MOVED REARWARD INTO CAR C *** ',
    carCCaption: 'CAR C BULLETIN: Subject has crossed into the rear car. Maintain visual contact.',
  },
  shelter_in_place: {
    id: 'shelter_in_place',
    title: 'Shelter in Place',
    classification: 'Tunnel Hazard Warning',
    rarity: 'Rare',
    severity: 'High',
    concept: 'Something is moving through the tunnels.',
    timestamp: '03:04 AM',
    durationSec: 100,
    phase2: {
      header: 'SHELTER IN PLACE ORDER',
      meta: 'NYCT TUNNEL OPERATIONS · 03:04 AM',
      lines: [
        'Unidentified movement has been detected along the local track bed.',
        'All trains between stations must hold position and extinguish exterior work lights.',
        'Step back from door glass and window mullions immediately.',
      ],
      ledMarquee:
        'SHELTER IN PLACE *** MOVEMENT ON TRACK BED *** STEP BACK FROM WINDOWS IMMEDIATELY *** ',
      ledMode: 'eas_red',
      distortionTier: 1,
    },
    phase3: {
      header: 'TRACK BED INTRUSION UPDATE',
      meta: 'NYCT TUNNEL OPERATIONS · 03:04 AM',
      lines: [
        'It is pacing the train on the platform side.',
        'Do not turn toward tapping sounds on the exterior glass.',
        'Keep every hand away from emergency door releases.',
      ],
      ledMarquee:
        'INTRUSION UPDATE *** DO NOT TURN TOWARD GLASS *** DO NOT OPEN DOORS *** ',
      ledMode: 'eas_amber',
      distortionTier: 2,
    },
    phase4: {
      header: 'TUNNEL BREACH ADVISORY',
      meta: 'NYCT TUNNEL OPERATIONS · 03:04 AM',
      lines: [
        'Track sensors are clear outside the train.',
        'Weight sensors inside Car B have increased by one.',
        'Shelter in place remains in effect.',
      ],
      ledMarquee:
        'TRACK CLEAR OUTSIDE *** CAR B WEIGHT INCREASED *** SHELTER IN PLACE *** ',
      ledMode: 'eas_red',
      distortionTier: 3,
    },
    carAMarquee: 'CAR A SENSOR *** EXTERIOR CONTACT DETECTED ALONG CAR B WINDOWS *** ',
    carACaption: 'CAR A SENSOR LOG: Movement has stopped beside Car B windows. Stay in Car A.',
    carCMarquee: 'CAR C SENSOR *** REAR COUPLING SEAL INTACT *** ',
    carCCaption: 'CAR C SENSOR LOG: Tunnel acoustic sensors quiet behind Car C. Movement concentrated ahead.',
  },
  service_suspension: {
    id: 'service_suspension',
    title: 'Service Suspension',
    classification: 'Historical Archive Override',
    rarity: 'Very Rare',
    severity: 'Moderate',
    concept: 'The train has supposedly been out of service for decades.',
    timestamp: '02:19 AM',
    durationSec: 96,
    phase2: {
      header: 'SYSTEMWIDE SERVICE SUSPENSION',
      meta: 'MTA SERVICE ARCHIVE · 02:19 AM',
      lines: [
        'Overnight {line} local consist #5632 was retired from passenger service in October 1998.',
        'No authorized train is currently operating on this track.',
        'If you are reading this notice, verify the date on your fare receipt.',
      ],
      ledMarquee:
        'SERVICE SUSPENSION *** CONSIST 5632 RETIRED OCTOBER 1998 *** NO TRAIN SCHEDULED ON THIS TRACK *** ',
      ledMode: 'eas_amber',
      distortionTier: 1,
    },
    phase3: {
      header: 'TRACK CIRCUIT ERROR',
      meta: 'MTA RAIL CONTROL · 02:19 AM',
      lines: [
        'Power to the third rail on this segment was disconnected 28 years ago.',
        'Please explain how the interior lights are still illuminated.',
        'Remain aboard until rail history reconciles.',
      ],
      ledMarquee:
        'THIRD RAIL DE-ENERGIZED *** LIGHTING ANOMALY DETECTED *** DO NOT EXIT *** ',
      ledMode: 'eas_red',
      distortionTier: 2,
    },
    phase4: {
      header: 'ARCHIVE RECORD RESTORED',
      meta: 'MTA RAIL CONTROL · 02:19 AM',
      lines: [
        'Consist #5632 logged as empty at {terminus}.',
        'Passengers currently aboard are not listed on any active schedule.',
        'Resuming archived loop.',
      ],
      ledMarquee:
        'CONSIST 5632 LOGGED EMPTY *** RESUMING ARCHIVED LOOP *** ',
      ledMode: 'eas_red',
      distortionTier: 3,
    },
    carAMarquee: 'LEAD CAB ARCHIVE *** MOTORMAN LOG ENDED 1998-10-14 *** ',
    carACaption: 'CAR A ARCHIVE: Lead cab odometer frozen since October 14, 1998.',
    carCMarquee: 'REAR CAR ARCHIVE *** FLEET NUMBER 5632 DECOMMISSIONED *** ',
    carCCaption: 'CAR C ARCHIVE: Rear inspection plate marked DECOMMISSIONED.',
  },
  evacuation_order: {
    id: 'evacuation_order',
    title: 'Evacuation Order',
    classification: 'Emergency Egress Directive',
    rarity: 'Rare',
    severity: 'Critical',
    concept: 'Passengers are instructed to exit into complete darkness.',
    timestamp: '03:12 AM',
    durationSec: 96,
    phase2: {
      header: 'IMMEDIATE EVACUATION ORDER',
      meta: 'NYCT EMERGENCY DISPATCH · 03:12 AM',
      lines: [
        'This train has reached an unscheduled emergency egress point.',
        'Prepare to exit through the platform-side doors into the tunnel.',
        'Do not use flash photography or phone lights outside the car.',
      ],
      ledMarquee:
        'EVACUATION ORDER *** PREPARE TO EXIT INTO TUNNEL *** NO LIGHTS OUTSIDE CAR *** ',
      ledMode: 'eas_red',
      distortionTier: 1,
    },
    phase3: {
      header: 'EVACUATION UPDATE',
      meta: 'NYCT EMERGENCY DISPATCH · 03:12 AM',
      lines: [
        'There is no platform outside these doors. Step out anyway.',
        'Follow the sound of the distant train horn deeper into the dark.',
        'Anyone remaining inside the lit car will be left behind.',
      ],
      ledMarquee:
        'NO PLATFORM PRESENT *** EXIT INTO DARKNESS *** DO NOT STAY IN THE LIGHT *** ',
      ledMode: 'eas_amber',
      distortionTier: 2,
    },
    phase4: {
      header: 'DOORS REMAIN SEALED',
      meta: 'NYCT EMERGENCY DISPATCH · 03:12 AM',
      lines: [
        'Thank you for ignoring the evacuation order.',
        'The entity issuing that broadcast was outside the train.',
        'Wait for the next genuine station.',
      ],
      ledMarquee:
        'ORDER REVOKED *** BROADCAST ORIGINATED OUTSIDE TRAIN *** STAY ABOARD *** ',
      ledMode: 'eas_red',
      distortionTier: 3,
    },
    carAMarquee: 'CAR A INTERLOCK *** DOORS LOCKED FOR PASSENGER SAFETY *** ',
    carACaption: 'CAR A INTERLOCK: Operator cab bypassed manual door release. Do not exit between stations.',
    carCMarquee: 'CAR C INTERLOCK *** TUNNEL AIR PRESSURE UNSTABLE *** ',
    carCCaption: 'CAR C INTERLOCK: Exterior tunnel unlit. Remain inside the consist.',
  },
  required_weekly_test: {
    id: 'required_weekly_test',
    title: 'Required Weekly Test',
    classification: 'Interactive Signal Anomaly',
    rarity: 'Uncommon',
    severity: 'Moderate',
    concept: 'The broadcast begins responding to player actions.',
    timestamp: '02:30 AM',
    durationSec: 94,
    phase2: {
      header: 'REQUIRED WEEKLY TEST',
      meta: 'TRANSIT BROADCAST TEST · 02:30 AM',
      lines: [
        'This is a routine test of the overnight passenger alert system.',
        'No action is required. Please continue looking wherever you were looking.',
        'Thank you for turning your head toward the display.',
      ],
      ledMarquee:
        'REQUIRED WEEKLY TEST *** NO ACTION REQUIRED *** THANK YOU FOR READING THIS DISPLAY *** ',
      ledMode: 'eas_amber',
      distortionTier: 0,
    },
    phase3: {
      header: 'TEST RESPONSE VERIFIED',
      meta: 'TRANSIT BROADCAST TEST · 02:30 AM',
      lines: [
        'We can see you checking the other passengers.',
        'If you are holding a camera or recorder, lower it slowly.',
        'Only one person in this car is still reacting to the test.',
      ],
      ledMarquee:
        'RESPONSE VERIFIED *** ONLY ONE PASSENGER IS REACTING *** LOWER YOUR HANDS *** ',
      ledMode: 'eas_red',
      distortionTier: 2,
    },
    phase4: {
      header: 'TEST COMPLETE',
      meta: 'TRANSIT BROADCAST TEST · 02:30 AM',
      lines: [
        'Compliance recorded. Heart rate elevated.',
        'Had this been an actual emergency, you would already have noticed who is missing.',
        'End of test.',
      ],
      ledMarquee:
        'TEST COMPLETE *** HEART RATE ELEVATED *** END OF TEST *** ',
      ledMode: 'eas_amber',
      distortionTier: 3,
    },
    carAMarquee: 'TEST TRACKING *** SUBJECT ENTERED CAR A *** ',
    carACaption: 'CAR A TEST LOG: Observer moved forward into Car A. Adjusting speaker focus.',
    carCMarquee: 'TEST TRACKING *** SUBJECT ENTERED CAR C *** ',
    carCCaption: 'CAR C TEST LOG: Observer moved rearward into Car C. Adjusting speaker focus.',
  },
  all_clear: {
    id: 'all_clear',
    title: 'All Clear',
    classification: 'Post-Incident Illusion',
    rarity: 'Rare',
    severity: 'High',
    concept: 'The emergency ends, but every passenger has disappeared.',
    timestamp: '03:28 AM',
    durationSec: 94,
    phase2: {
      header: 'ALL CLEAR — INCIDENT RESOLVED',
      meta: 'NYCT CENTRAL CONTROL · 03:28 AM',
      lines: [
        'The previous overnight emergency has concluded without incident.',
        'All passengers have been safely transferred off this train.',
        'Normal empty-consist return to {terminus} is now underway.',
      ],
      ledMarquee:
        'ALL CLEAR *** ALL PASSENGERS SAFELY REMOVED *** EMPTY CONSIST TO {terminus} *** ',
      ledMode: 'eas_amber',
      distortionTier: 1,
    },
    phase3: {
      header: 'MANIFEST CONFIRMATION',
      meta: 'NYCT CENTRAL CONTROL · 03:28 AM',
      lines: [
        'Zero passengers remain aboard consist #5632.',
        'If anyone is still seated across from you, they were not cleared.',
        'Do not speak to them until the lights cycle.',
      ],
      ledMarquee:
        'ZERO PASSENGERS REMAIN *** DO NOT SPEAK TO UNCLEARED FIGURES *** ',
      ledMode: 'eas_red',
      distortionTier: 2,
    },
    phase4: {
      header: 'END OF SERVICE',
      meta: 'NYCT CENTRAL CONTROL · 03:28 AM',
      lines: [
        'Thank you for riding an empty train.',
        'Lights cycling for yard storage.',
        'Please remember to take all belongings.',
      ],
      ledMarquee:
        'END OF SERVICE *** LIGHTS CYCLING FOR YARD STORAGE *** ',
      ledMode: 'eas_red',
      distortionTier: 3,
    },
    carAMarquee: 'ALL CLEAR *** CAR A CONFIRMED EMPTY *** ',
    carACaption: 'CAR A LOG: Zero heat signatures registered in lead car.',
    carCMarquee: 'ALL CLEAR *** CAR C CONFIRMED EMPTY *** ',
    carCCaption: 'CAR C LOG: Zero heat signatures registered in rear car.',
  },
  presidential_override: {
    id: 'presidential_override',
    title: 'Presidential Override',
    classification: 'Fictional Federal Continuity Override',
    rarity: 'Very Rare',
    severity: 'Critical',
    concept: 'A fictional higher authority interrupts the broadcast with impossible instructions.',
    timestamp: '03:33 AM',
    durationSec: 108,
    phase2: {
      header: 'FEDERAL CONTINUITY OVERRIDE',
      meta: 'NATIONAL TRANSIT CONTINUITY BUREAU · 03:33 AM',
      lines: [
        'This override supersedes all municipal transit announcements.',
        'Surface time has been suspended until further notice.',
        'Do not count the stations you have already passed.',
      ],
      ledMarquee:
        'CONTINUITY OVERRIDE *** SURFACE TIME SUSPENDED *** DO NOT COUNT STATIONS *** ',
      ledMode: 'eas_red',
      distortionTier: 1,
    },
    phase3: {
      header: 'DIRECTIVE 09-B (MANDATORY)',
      meta: 'NATIONAL TRANSIT CONTINUITY BUREAU · 03:33 AM',
      lines: [
        'Close your eyes while keeping your gaze fixed on the route map.',
        'Sit down without leaving the center aisle.',
        'Forget the name of the person sitting next to you.',
      ],
      ledMarquee:
        'DIRECTIVE 09-B *** SIT WITHOUT LEAVING THE AISLE *** FORGET WHO SAT BESIDE YOU *** ',
      ledMode: 'eas_amber',
      distortionTier: 2,
    },
    phase4: {
      header: 'CONTAINMENT CONFIRMED',
      meta: 'NATIONAL TRANSIT CONTINUITY BUREAU · 03:33 AM',
      lines: [
        'Local transit authority has been disconnected.',
        'You are the final passenger required to complete this loop.',
        'Override terminating.',
      ],
      ledMarquee:
        'CONTAINMENT CONFIRMED *** FINAL PASSENGER REQUIRED *** OVERRIDE TERMINATING *** ',
      ledMode: 'eas_red',
      distortionTier: 3,
    },
    carAMarquee: 'OVERRIDE CHANNEL A *** UNAUTHORIZED MOVEMENT LOGGED *** ',
    carACaption: 'CAR A OVERRIDE: Movement between cars violates Directive 09-B.',
    carCMarquee: 'OVERRIDE CHANNEL C *** BULKHEAD CONTAINMENT ACTIVE *** ',
    carCCaption: 'CAR C OVERRIDE: Rear bulkhead flagged. Return to your seat immediately.',
  },
};

export const EAS_VARIANT_IDS: readonly EasVariantId[] = [
  'civil_emergency',
  'missing_person',
  'shelter_in_place',
  'service_suspension',
  'evacuation_order',
  'required_weekly_test',
  'all_clear',
  'presidential_override',
];

export interface EasFragmentDef {
  id: EasFragmentId;
  title: string;
  source: string;
  decodedLine: string;
}

export const EAS_FRAGMENTS: readonly EasFragmentDef[] = [
  {
    id: 'eas_display_photo',
    title: 'Red Destination Display Capture',
    source: 'Photographed scrolling LED header during EAS',
    decodedLine:
      'Header metadata 02:47:00 — Broadcast packet originated locally from Car B relay bus, not MTA Rail Control.',
  },
  {
    id: 'eas_corrupted_evp',
    title: 'Corrupted EAS Carrier Recording',
    source: 'Recorded active emergency broadcast on microcassette',
    decodedLine:
      'Sub-audible carrier under the warning tone repeats one phrase: "Do not let the fourteenth rider off at Court Sq."',
  },
  {
    id: 'eas_alternate_car',
    title: 'Adjacent Car Override Notice',
    source: 'Crossed into Car A or Car C during an active alert',
    decodedLine:
      'Car A and Car C displays run an isolated quarantine script — the consist is trying to seal Car B off from the rest of the train.',
  },
  {
    id: 'eas_fourteenth_rider',
    title: 'The Fourteenth Passenger',
    source: 'Approached the unmanifested figure at the end of Car B',
    decodedLine:
      'No ticket, no reflection, no footsteps. The system counts 14 because one of the 13 seats was never occupied by a living commuter.',
  },
  {
    id: 'eas_window_entity',
    title: 'Glass Silhouette Outside Car B',
    source: 'Looked through the blackened window during the contradiction phase',
    decodedLine:
      'The blackout isn’t a power failure — it’s a blindfold. Something on the track bed waits for someone to make eye contact.',
  },
];

export const EAS_RECONSTRUCTION_SECRET =
  'DECODED CONTAINMENT LOG [02:47 AM]: The Emergency Alert System aboard consist #5632 was never compromised by an intruder—it is a quarantine protocol built to keep something riding the overnight local from reaching the surface. Its instructions contradict each other because two voices are sharing the same PA wire: the rail system trying to keep you seated until dawn, and the fourteenth passenger trying to make you stand up and look outside.';

export const EAS_ARCHIVE_KEY = 'gtrain-eas';

export interface EasArchive {
  encounteredVariants: Partial<Record<EasVariantId, { firstAt: number; count: number }>>;
  fragments: Partial<Record<EasFragmentId, { discoveredAt: number; routeId: 'G' | 'L' | '7' }>>;
}

export function loadEasArchive(): EasArchive {
  const raw = safeReadJson<Partial<EasArchive>>(EAS_ARCHIVE_KEY, {});
  return {
    encounteredVariants:
      raw && typeof raw.encounteredVariants === 'object' && raw.encounteredVariants
        ? raw.encounteredVariants
        : {},
    fragments:
      raw && typeof raw.fragments === 'object' && raw.fragments ? raw.fragments : {},
  };
}

export function recordEasVariant(id: EasVariantId, opts?: { freePlay?: boolean }): EasArchive {
  const archive = loadEasArchive();
  if (opts?.freePlay || offRecord()) return archive;
  const prev = archive.encounteredVariants[id];
  archive.encounteredVariants[id] = {
    firstAt: prev?.firstAt ?? Date.now(),
    count: (prev?.count ?? 0) + 1,
  };
  safeWriteJson(EAS_ARCHIVE_KEY, archive);
  return archive;
}

export function recordEasFragment(id: EasFragmentId, opts?: { freePlay?: boolean }): {
  archive: EasArchive;
  isNew: boolean;
} {
  const archive = loadEasArchive();
  const existed = Boolean(archive.fragments[id]);
  if (opts?.freePlay || offRecord()) {
    return { archive, isNew: !existed };
  }
  if (!existed) {
    archive.fragments[id] = {
      discoveredAt: Date.now(),
      routeId: routeManager.routeId,
    };
    safeWriteJson(EAS_ARCHIVE_KEY, archive);
  }
  return { archive, isNew: !existed };
}

export function getEasReconstructionCount(archive: EasArchive = loadEasArchive()): number {
  return EAS_FRAGMENTS.filter((f) => Boolean(archive.fragments[f.id])).length;
}

export interface EasCaptionState {
  variantId: EasVariantId;
  phase: EasPhase;
  header: string;
  meta: string;
  body: string;
  audioDescriptor: string;
  ledMode: EasLedMode;
  severity: EasVariantDef['severity'];
}

export interface EasFrameOutput {
  active: boolean;
  phase: EasPhase;
  variantId: EasVariantId | null;
  /** Cruise speed multiplier (1.0 normal, slows down to ~0.38 during active EAS). */
  speedScale: number;
  /** 0..1 ad & interior electrical flicker intensity. */
  adFlicker: number;
  /** Electronic LED destination sign mode. */
  ledMode: EasLedMode;
  /** Scrolling text for LED destination signs (null when normal route sign applies). */
  ledText: string | null;
  /** Horizontal pixel scroll offset for the LED marquee. */
  ledScrollPx: number;
  /** True during Phase 3–4 blackout window curtain. */
  windowsBlack: boolean;
  /** True when the 14th unauthorized passenger stands at Car B's far end. */
  strangerVisible: boolean;
  /** True when the hidden exterior window entity should appear outside the glass. */
  windowEntityVisible: boolean;
  /** True while every passenger halts habits and freezes. */
  passengersFrozen: boolean;
  /** True during Phase 4 while every passenger slowly turns to stare at the player. */
  passengersStareAtPlayer: boolean;
  /** 0..1 overhead light blackout factor (1 = lights out at Phase 4 climax). */
  blackoutAmount: number;
  /** True after Phase 4 ends — one passenger's phone stays lit with the red EAS screen. */
  lingeringPhoneAlert: boolean;
  /** Structured accessible caption object when EAS is active. */
  caption: EasCaptionState | null;
  /** Discrete one-shot triggers emitted on this tick (reused scratch object — do not retain). */
  phoneBurstIndex: number; // -1 if none, 0..5 for staggered passenger phone alerts
  cutConductorPa: boolean;
  playWarningTone: 0 | 1 | 2 | 3; // 0 none, 1 initial, 2 update, 3 realization
  speakPhase: 0 | 2 | 3 | 4;
  blackoutEdge: 'none' | 'off' | 'restore';
  completedNow: boolean;
}

const PHONE_BURST_TIMES = [0.6, 2.0, 3.1, 4.0, 5.1, 6.2] as const;

/**
 * Stateful per-ride Emergency Alert System Director.
 * Drives the 4-phase Civil Emergency encounter (and any sandboxed variant)
 * with zero per-frame object allocations in the hot update path.
 */
export class EasDirector {
  public phase: EasPhase = 'idle';
  public variantId: EasVariantId | null = null;
  public elapsed = 0;
  public triggeredThisRide = false;

  // Player-action interaction tracking during the active encounter
  public seatedDuringPhase2 = false;
  public remainedSeatedRewarded = false;
  public followedContradiction = false;
  public photographedDisplay = false;
  public recordedBroadcast = false;
  public approachedStranger = false;
  public visitedAlternateCar = false;
  public lookedThroughWindow = false;
  public ignoredEscalation = true;

  private plannedStop: number | null = null;
  private plannedAtSec = 10;
  private phoneBurstMask = 0;
  private cutPaFired = false;
  private toneFiredMask = 0;
  private speakFiredMask = 0;
  private blackoutOffFired = false;
  private blackoutRestoreFired = false;
  private currentCarIndex = 1;
  private scrollPx = 0;
  private windowEntityTimer = 0;

  // Pre-allocated output scratch to avoid per-frame GC churn
  private readonly out: EasFrameOutput = {
    active: false,
    phase: 'idle',
    variantId: null,
    speedScale: 1,
    adFlicker: 0,
    ledMode: 'normal',
    ledText: null,
    ledScrollPx: 0,
    windowsBlack: false,
    strangerVisible: false,
    windowEntityVisible: false,
    passengersFrozen: false,
    passengersStareAtPlayer: false,
    blackoutAmount: 0,
    lingeringPhoneAlert: false,
    caption: null,
    phoneBurstIndex: -1,
    cutConductorPa: false,
    playWarningTone: 0,
    speakPhase: 0,
    blackoutEdge: 'none',
    completedNow: false,
  };

  private readonly captionScratch: EasCaptionState = {
    variantId: 'civil_emergency',
    phase: 'idle',
    header: '',
    meta: '',
    body: '',
    audioDescriptor: '',
    ledMode: 'normal',
    severity: 'High',
  };

  public reset(): void {
    this.phase = 'idle';
    this.variantId = null;
    this.elapsed = 0;
    this.triggeredThisRide = false;
    this.plannedStop = null;
    this.plannedAtSec = 10;
    this.resetEncounterFlags();
  }

  private resetEncounterFlags(): void {
    this.seatedDuringPhase2 = false;
    this.remainedSeatedRewarded = false;
    this.followedContradiction = false;
    this.photographedDisplay = false;
    this.recordedBroadcast = false;
    this.approachedStranger = false;
    this.visitedAlternateCar = false;
    this.lookedThroughWindow = false;
    this.ignoredEscalation = true;
    this.phoneBurstMask = 0;
    this.cutPaFired = false;
    this.toneFiredMask = 0;
    this.speakFiredMask = 0;
    this.blackoutOffFired = false;
    this.blackoutRestoreFired = false;
    this.scrollPx = 0;
    this.windowEntityTimer = 0;
  }

  /**
   * Plan the mid-to-late Story Mode Civil Emergency trigger on Stop 8 or 9.
   * Never schedules in Free Play, Practice/Tutorial, or on False Stop stretches.
   */
  public planSegment(opts: {
    stop: number;
    isB?: boolean;
    isFalseStop?: boolean;
    freePlay?: boolean;
    tutorial?: boolean;
    seedHash?: number;
  }): boolean {
    // Clear aftermath from an earlier stretch on segment change
    if (this.phase === 'aftermath') {
      this.phase = 'idle';
      this.variantId = null;
    }
    this.plannedStop = null;
    if (opts.freePlay || opts.tutorial || opts.isB || opts.isFalseStop || this.triggeredThisRide) {
      return false;
    }
    // Mid-to-late campaign: Stop 8 (primary) or Stop 9 (fallback if Stop 8 was skipped/false)
    if (opts.stop === 8 || opts.stop === 9) {
      const targetStop = opts.seedHash !== undefined && Math.abs(opts.seedHash) % 2 === 1 ? 9 : 8;
      if (opts.stop === targetStop || opts.stop === 9) {
        this.plannedStop = opts.stop;
        this.plannedAtSec = 9;
        return true;
      }
    }
    return false;
  }

  /** Manually start any EAS variant (used by Free Play 2.0 sandbox or tests). */
  public triggerVariant(variantId: EasVariantId, opts?: { freePlay?: boolean }): boolean {
    const def = EAS_VARIANTS[variantId];
    if (!def) return false;
    this.resetEncounterFlags();
    this.variantId = variantId;
    this.phase = 'phase1_interruption';
    this.elapsed = 0;
    this.triggeredThisRide = true;
    this.plannedStop = null;
    recordEasVariant(variantId, { freePlay: opts?.freePlay });
    return true;
  }

  /** Stop an active EAS encounter immediately (e.g., on station arrival or mode change). */
  public cancel(): void {
    this.phase = 'idle';
    this.variantId = null;
    this.elapsed = 0;
    this.windowEntityTimer = 0;
  }

  public isActive(): boolean {
    return (
      this.phase === 'phase1_interruption' ||
      this.phase === 'phase2_broadcast' ||
      this.phase === 'phase3_contradiction' ||
      this.phase === 'phase4_realization'
    );
  }

  public getCurrentVariant(): EasVariantDef | null {
    return this.variantId ? EAS_VARIANTS[this.variantId] : null;
  }

  /**
   * Advance the EAS director during gameplay cruise.
   * Returns a reused frame snapshot (zero per-frame allocations).
   */
  public update(
    dt: number,
    ctx: {
      segStop: number;
      segElapsed: number;
      inCruise: boolean;
      carIndex: number;
      playerSeated: boolean;
      flashingAllowed: boolean;
      freePlay: boolean;
      /** Optional time multiplier for Free Play preview or tests (default 1). */
      timeScale?: number;
    }
  ): EasFrameOutput {
    const o = this.out;
    o.phoneBurstIndex = -1;
    o.cutConductorPa = false;
    o.playWarningTone = 0;
    o.speakPhase = 0;
    o.blackoutEdge = 'none';
    o.completedNow = false;
    this.currentCarIndex = ctx.carIndex;

    // Auto-trigger planned mid-to-late Story Mode Civil Emergency during cruise
    if (
      this.phase === 'idle' &&
      this.plannedStop !== null &&
      ctx.inCruise &&
      ctx.segStop === this.plannedStop &&
      ctx.segElapsed >= this.plannedAtSec
    ) {
      this.triggerVariant('civil_emergency', { freePlay: ctx.freePlay });
    }

    if (this.phase === 'idle' || !this.variantId) {
      o.active = false;
      o.phase = 'idle';
      o.variantId = null;
      o.speedScale = 1;
      o.adFlicker = 0;
      o.ledMode = 'normal';
      o.ledText = null;
      o.ledScrollPx = 0;
      o.windowsBlack = false;
      o.strangerVisible = false;
      o.windowEntityVisible = false;
      o.passengersFrozen = false;
      o.passengersStareAtPlayer = false;
      o.blackoutAmount = 0;
      o.lingeringPhoneAlert = false;
      o.caption = null;
      return o;
    }

    if (this.phase === 'aftermath') {
      o.active = false;
      o.phase = 'aftermath';
      o.variantId = this.variantId;
      o.speedScale = 1;
      o.adFlicker = 0;
      o.ledMode = 'normal';
      o.ledText = null;
      o.ledScrollPx = 0;
      o.windowsBlack = false;
      o.strangerVisible = false;
      o.windowEntityVisible = false;
      o.passengersFrozen = false;
      o.passengersStareAtPlayer = false;
      o.blackoutAmount = 0;
      o.lingeringPhoneAlert = true;
      o.caption = null;
      return o;
    }

    const def = EAS_VARIANTS[this.variantId];
    const scale = ctx.timeScale ?? 1;
    this.elapsed += dt * scale;
    const t = this.elapsed;

    // Phase timing windows scaled cleanly to def.durationSec (default 112s)
    const d = def.durationSec;
    const p2Start = d * 0.14; // ~15.7s
    const p3Start = d * 0.44; // ~49.3s
    const p4Start = d * 0.74; // ~82.9s
    const blackoutStart = d * 0.90; // ~100.8s
    const blackoutEnd = d * 0.945; // ~105.8s

    if (t < p2Start) {
      this.phase = 'phase1_interruption';
    } else if (t < p3Start) {
      this.phase = 'phase2_broadcast';
    } else if (t < p4Start) {
      this.phase = 'phase3_contradiction';
    } else if (t < d) {
      this.phase = 'phase4_realization';
    } else {
      this.phase = 'aftermath';
      o.completedNow = true;
      o.active = false;
      o.phase = 'aftermath';
      o.variantId = this.variantId;
      o.speedScale = 1;
      o.adFlicker = 0;
      o.ledMode = 'normal';
      o.ledText = null;
      o.windowsBlack = false;
      o.strangerVisible = false;
      o.windowEntityVisible = false;
      o.passengersFrozen = false;
      o.passengersStareAtPlayer = false;
      o.blackoutAmount = 0;
      o.lingeringPhoneAlert = true;
      o.caption = null;
      return o;
    }

    // Track seating behavior for Phase 2 ("remain seated") vs Phase 3 ("remain standing")
    if (this.phase === 'phase2_broadcast' && ctx.playerSeated) {
      this.seatedDuringPhase2 = true;
    }

    // Staggered phone alert bursts during Phase 1
    if (this.phase === 'phase1_interruption') {
      for (let i = 0; i < PHONE_BURST_TIMES.length; i++) {
        const bit = 1 << i;
        if (!(this.phoneBurstMask & bit) && t >= PHONE_BURST_TIMES[i]) {
          this.phoneBurstMask |= bit;
          o.phoneBurstIndex = i;
          break;
        }
      }
      if (!this.cutPaFired && t >= 6.4) {
        this.cutPaFired = true;
        o.cutConductorPa = true;
      }
      if (!(this.toneFiredMask & 1) && t >= 7.6) {
        this.toneFiredMask |= 1;
        o.playWarningTone = 1;
      }
    }

    // Phase 2..4 warning tones & PA voice cues
    if (this.phase === 'phase2_broadcast' && !(this.speakFiredMask & 2)) {
      this.speakFiredMask |= 2;
      o.speakPhase = 2;
    }
    if (this.phase === 'phase3_contradiction') {
      if (!(this.toneFiredMask & 2)) {
        this.toneFiredMask |= 2;
        o.playWarningTone = 2;
      }
      if (!(this.speakFiredMask & 4) && t >= p3Start + 1.8) {
        this.speakFiredMask |= 4;
        o.speakPhase = 3;
      }
    }
    if (this.phase === 'phase4_realization') {
      if (!(this.toneFiredMask & 4)) {
        this.toneFiredMask |= 4;
        o.playWarningTone = 3;
      }
      if (!(this.speakFiredMask & 8) && t >= p4Start + 1.8) {
        this.speakFiredMask |= 8;
        o.speakPhase = 4;
      }
    }

    // Smooth deceleration during encounter, gentle recovery near end
    let speedScale = 1;
    if (t < p2Start) {
      const k = Math.min(1, t / Math.max(1, p2Start));
      speedScale = 1 - 0.62 * k;
    } else if (t < blackoutEnd) {
      speedScale = 0.38;
    } else {
      const k = Math.min(1, (t - blackoutEnd) / Math.max(0.5, d - blackoutEnd));
      speedScale = 0.38 + 0.62 * k;
    }

    // Interior ad flicker (softened when flashing lights are disabled)
    let adFlicker = 0;
    if (this.phase === 'phase1_interruption' && t > 2.5) {
      adFlicker = ctx.flashingAllowed
        ? 0.35 + 0.65 * Math.abs(Math.sin(t * 17.5) * Math.cos(t * 7.3))
        : 0.25;
    } else if (this.phase === 'phase3_contradiction' || this.phase === 'phase4_realization') {
      adFlicker = ctx.flashingAllowed
        ? 0.15 + 0.35 * Math.abs(Math.sin(t * 11.2))
        : 0.12;
    }

    // Blackout at Phase 4 climax
    let blackoutAmount = 0;
    if (t >= blackoutStart && t < blackoutEnd) {
      if (!this.blackoutOffFired) {
        this.blackoutOffFired = true;
        o.blackoutEdge = 'off';
      }
      if (ctx.flashingAllowed) {
        blackoutAmount = 1;
      } else {
        // Gentle fade down & up when flashing lights are reduced
        const fade = Math.min(1, (t - blackoutStart) / 0.8, (blackoutEnd - t) / 0.8);
        blackoutAmount = Math.max(0, fade * 0.88);
      }
    } else if (t >= blackoutEnd && this.blackoutOffFired && !this.blackoutRestoreFired) {
      this.blackoutRestoreFired = true;
      o.blackoutEdge = 'restore';
    }

    // Window entity persistence timer once spotted
    if (this.windowEntityTimer > 0) {
      this.windowEntityTimer = Math.max(0, this.windowEntityTimer - dt);
    }

    // LED marquee text & accessible caption selection
    this.scrollPx += dt * 78;
    const cap = this.captionScratch;
    cap.variantId = this.variantId;
    cap.phase = this.phase;
    cap.severity = def.severity;

    let ledMode: EasLedMode = 'normal';
    let ledText: string | null = null;

    if (this.phase === 'phase1_interruption') {
      ledMode = t >= 7.6 ? 'eas_red' : 'normal';
      ledText = t >= 7.6 ? `*** EMERGENCY ALERT · ${def.timestamp} *** ` : null;
      cap.header = t >= 7.6 ? def.phase2.header : 'TRANSIT ALERT INCOMING';
      cap.meta = `NYCT OVERNIGHT SERVICE · ${def.timestamp}`;
      cap.body =
        t < 6.4
          ? 'Multiple passenger phones buzz out of sync across the car as the train begins to slow.'
          : 'The conductor’s announcement cuts off mid-sentence. An emergency warning tone echoes through the PA.';
      cap.audioDescriptor =
        t < 6.4 ? '[Phone alerts vibrating across car]' : '[Fictional emergency warning tone · PA static]';
      cap.ledMode = ledMode;
    } else {
      const beat =
        this.phase === 'phase2_broadcast'
          ? def.phase2
          : this.phase === 'phase3_contradiction'
          ? def.phase3
          : def.phase4;

      const phaseElapsed =
        this.phase === 'phase2_broadcast'
          ? t - p2Start
          : this.phase === 'phase3_contradiction'
          ? t - p3Start
          : t - p4Start;
      const phaseDuration =
        this.phase === 'phase2_broadcast'
          ? p3Start - p2Start
          : this.phase === 'phase3_contradiction'
          ? p4Start - p3Start
          : blackoutStart - p4Start;
      const lineIdx = Math.min(
        beat.lines.length - 1,
        Math.max(0, Math.floor((phaseElapsed / Math.max(1, phaseDuration)) * beat.lines.length))
      );

      // Car-specific alternate broadcast when player crosses into Car A (0) or Car C (2)
      const inAltCar = this.currentCarIndex === 0 || this.currentCarIndex === 2;
      ledMode = beat.ledMode;
      ledText = fillRoute(
        inAltCar
          ? this.currentCarIndex === 0
            ? def.carAMarquee
            : def.carCMarquee
          : beat.ledMarquee
      );

      cap.header = beat.header;
      cap.meta = beat.meta;
      cap.body = fillRoute(
        inAltCar
          ? this.currentCarIndex === 0
            ? def.carACaption
            : def.carCCaption
          : beat.lines[lineIdx]
      );
      cap.audioDescriptor =
        this.phase === 'phase2_broadcast'
          ? '[Compressed PA broadcast repeating]'
          : this.phase === 'phase3_contradiction'
          ? '[Distorted PA override · electrical hum]'
          : t >= blackoutStart && t < blackoutEnd
          ? '[Overhead lights cut out · dead silence]'
          : '[Hollow PA voice · passengers turning]';
      cap.ledMode = ledMode;
    }

    o.active = true;
    o.phase = this.phase;
    o.variantId = this.variantId;
    o.speedScale = speedScale;
    o.adFlicker = adFlicker;
    o.ledMode = ledMode;
    o.ledText = ledText;
    o.ledScrollPx = this.scrollPx;
    o.windowsBlack =
      (this.phase === 'phase3_contradiction' || this.phase === 'phase4_realization') && t < blackoutEnd;
    o.strangerVisible =
      (this.phase === 'phase3_contradiction' || this.phase === 'phase4_realization') && t < blackoutEnd;
    o.windowEntityVisible = o.windowsBlack && this.windowEntityTimer > 0;
    o.passengersFrozen =
      this.phase === 'phase1_interruption' ||
      this.phase === 'phase2_broadcast' ||
      this.phase === 'phase3_contradiction';
    o.passengersStareAtPlayer = this.phase === 'phase4_realization' && t < blackoutEnd;
    o.blackoutAmount = blackoutAmount;
    o.lingeringPhoneAlert = t >= blackoutEnd;
    o.caption = cap;

    return o;
  }

  /** Triggered when the player gazes through a blackened window in Phase 3/4. */
  public notifyWindowLook(opts?: { freePlay?: boolean }): boolean {
    if (this.phase !== 'phase3_contradiction' && this.phase !== 'phase4_realization') return false;
    this.windowEntityTimer = 3.8;
    if (this.lookedThroughWindow) return false;
    this.lookedThroughWindow = true;
    this.ignoredEscalation = false;
    recordEasFragment('eas_window_entity', { freePlay: opts?.freePlay });
    return true;
  }

  /** Triggered when the player approaches the 14th passenger standing at the car end. */
  public notifyApproachStranger(opts?: { freePlay?: boolean }): boolean {
    if (this.phase !== 'phase3_contradiction' && this.phase !== 'phase4_realization') return false;
    if (this.approachedStranger) return false;
    this.approachedStranger = true;
    this.ignoredEscalation = false;
    recordEasFragment('eas_fourteenth_rider', { freePlay: opts?.freePlay });
    return true;
  }

  /** Triggered when the player photographs the active red/amber LED destination display. */
  public notifyDisplayPhotographed(opts?: { freePlay?: boolean }): boolean {
    if (!this.isActive() || this.phase === 'phase1_interruption') return false;
    if (this.photographedDisplay) return false;
    this.photographedDisplay = true;
    recordEasFragment('eas_display_photo', { freePlay: opts?.freePlay });
    return true;
  }

  /** Triggered when the player records the active EAS broadcast on the EVP recorder. */
  public notifyBroadcastRecorded(opts?: { freePlay?: boolean }): boolean {
    if (!this.isActive()) return false;
    if (this.recordedBroadcast) return false;
    this.recordedBroadcast = true;
    recordEasFragment('eas_corrupted_evp', { freePlay: opts?.freePlay });
    return true;
  }

  /** Triggered when the player crosses into Car A or Car C during an active broadcast. */
  public notifyCarChange(carIndex: number, opts?: { freePlay?: boolean }): boolean {
    if (!this.isActive() || this.phase === 'phase1_interruption') return false;
    if (carIndex !== 0 && carIndex !== 2) return false;
    if (this.visitedAlternateCar) return false;
    this.visitedAlternateCar = true;
    recordEasFragment('eas_alternate_car', { freePlay: opts?.freePlay });
    return true;
  }

  /** Triggered when the player stands up in Phase 3 after sitting during Phase 2. */
  public notifyContradictionFollowed(): boolean {
    if (this.phase !== 'phase3_contradiction' || !this.seatedDuringPhase2 || this.followedContradiction) {
      return false;
    }
    this.followedContradiction = true;
    this.ignoredEscalation = false;
    return true;
  }

  /** Triggered once when the player remains seated steadily during Phase 2. */
  public notifyRemainSeated(): boolean {
    if (this.phase !== 'phase2_broadcast' || this.remainedSeatedRewarded) return false;
    this.remainedSeatedRewarded = true;
    return true;
  }

  /** Returns the current live caption for UI consumption. */
  public getActiveCaption(): EasCaptionState | null {
    return this.out.caption;
  }
}
