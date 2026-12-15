/**
 * Game State & Engine Loop for LAST LOCAL
 * Implements the full v5.1 specification: 13-stop sequence, band-relative scoring,
 * parental gaze/masking, False Stop Trial, Restraint moment, and sensory sabotage.
 */
import * as THREE from 'three';
import {
  CALM_CHATS,
  CFG,
  CHATS,
  DRIFT,
  HEART_BPM,
  INTERCOM_FIRST,
  INTERCOM_MIN_ROOM,
  MASK_DIALOGUES,
  type MaskDialogue,
  PARANOID_UI_WORDS,
  RESTRAINT_GRACE,
  SAN,
  SEGS,
  cloneRuntimeSegment,
  SUS,
  TA,
  TD,
  TIER_NAMES,
  V,
  NIGHTMARE,
  tierOf,
  CHAPTERS,
  ChapterDef,
  chapterForStop,
  FORWARD_X,
} from '../constants';
import { recordRide, PsychLogResult, entryState } from './psychLog';
import { audioEngine } from '../audio/audioEngine';
import type { BenchSeat } from '../graphics/seatBench';
import { EarlyArrivalCue } from './earlyArrivalCue';
import { DOOR_SLIDE } from '../graphics/astraCar';
import { SubwayCarBuilder } from '../graphics/subwayCarBuilder';
import { TrialBuilder } from '../graphics/trialBuilder';
import { HollowStreet, type HollowBookmark } from './hollowStreet';
import { AnomalyManager } from './anomalyManager';
import { haptics } from './haptics';
import { settings } from '../settings';
import { polaroidManager } from './polaroidManager';
import { evp, EVP_SIGNALS } from './evpManager';
import { passengerBehavior } from './passengerBehavior';
import { carLife } from './carLife';
import { shuffle } from './shuffle';
import { deriveSeededStream, type SeededRng } from './seededRng';
import { PassingTrain } from '../graphics/passingTrain';
import { routeManager } from './routeManager';
import { routeText, fillRoute } from './routeText';
import {
  resolveEnding,
  endingSummary,
  endingText,
  recordEndingToArchive,
  loadEndingsArchive,
  ENDING_IDS,
  EndingDefinition,
  ExitChoice,
} from './endings';
import {
  ECHOES,
  ECHO_BY_ID,
  ECHO_INTERACT_DIST,
  RideEchoTracker,
  countDiscoveredEchoes,
  echoIdFromTid,
  echoTidOf,
  isEchoTid,
  loadEchoArchive,
  recordEchoDiscovery,
  type EchoDef,
} from './echoes';
import { buildRideReport, RideEventCollector, saveRideReport, type RideReport } from './rideReports';
import { buildNotebookPrintEntries, buildNotebookTapeEntries } from './serviceNotebook';
import {
  DEFAULT_STANDING_EYE_Y,
  requiredGangwayDoor,
  sanitizeObservationTiming,
  validateObservationPosition,
  type ObservationPin,
  type ObservationSeatInfo,
} from './observationDeck';
import { unlockAchievement } from './achievements';
import { setMaterialColor } from '../graphics/modelLoader';
import { pushOutOfCircles, PERSON_KEEP_OUT, type KeepOutCircle } from './personKeepOut';
import { practice, offRecord, CHAPTER_START_SEGMENT } from './practice';
import { safeReadJson, safeWriteJson } from './saveManager';
import { Tutorial, markTutorialSeen } from './tutorial';
import * as engineVitals from './engineVitals';
import * as engineTools from './engineTools';
import * as engineTrial from './engineTrial';
import * as engineMaskAndParents from './engineMaskAndParents';
import * as engineAtmosphere from './engineAtmosphere';
import {
  clearCampaignCheckpoint,
  saveCampaignCheckpoint,
  type CampaignCheckpoint,
} from './campaignCheckpoints';
import {
  getWitnessedPassengerCount,
  observePassenger,
  passengerIdForTid,
  PASSENGER_IDS,
  witnessPassengerMissable,
  type PassengerId,
} from './passengerDossier';
import { PassengerScheduler } from './passengerScheduler';
import { EncounterDirector, type ScriptedEncounterDef } from './encounterDirector';
import { EndingVignettePlayer } from './endingVignettes';
import { EasDirector, EAS_VARIANTS, type EasVariantId } from './easManager';
import {
  MIN_ANOMALY_NOTICE_SEC,
  topSpeedFor,
  cruiseDurationOf,
  segmentLengthOf,
  lastAnomalyChanceOf,
  segmentDistanceOf,
  segmentVelocityAt,
  segmentPositionAt,
} from './rideProgression';
import {
  FreePlayController,
  FREE_PLAY_LIGHTING_PROFILES,
  FREE_PLAY_AUDIO_MIX_LEVELS,
  type FreePlayLighting,
  type FreePlayWeather,
  type FreePlayCrowd,
  type FreePlayAudioMix,
  type FreePlayPhotoGuide,
} from './freePlayController';
import {
  collectStandingKeepOutCircles,
  findSeatInView as selectSeatInView,
  SEAT_EYE_HEIGHT,
  STAND_AISLE_Z,
} from './playerMovement';
import { buildCutscene, CutsceneAction, CutsceneBeat, CutsceneId, CutscenePlayer } from './cutscenes';
import { ledSignText } from '../ui/ledSignModel';
import { advanceStepCadence, computeGangwayRoar, dampSeatEase, floorSurfaceAt } from './movementFeel';
import { AmbientCarHorrorController, type AmbientCarCallbacks } from './ambientCarHorror';
export { SHUTTER_COOLDOWN } from './engineTools';

/** Foggy sodium-vapor night fog colour on the open trestle. */
const TRESTLE_FOG = new THREE.Color('#322018');
/** "The next stop is…" PA: seconds into the stretch, and how long it shows. */
const NEXT_STOP_PA_AT = 7.0;
const NEXT_STOP_PA_S = 4.5;
/** How many announcements the PA board keeps (oldest drop off). */
const PA_FEED_MAX = 12;
/** The parents' chat on a stretch: when its two lines start, and how long each shows. */
const CHAT_AT = [15.0, 18.6] as const;
const CHAT_LINE_S = 3.4;
/** How long a mask check (line, answer, reaction) keeps the subtitles busy, at most. */
const MASK_CHECK_S = 10;
/** The in-transit conductor's garbled lines (audioEngine.conductorBroadcast variants 1–3), subtitled (doc 6). */
const CONDUCTOR_LINES = ['…stand clear of the closing doors…', '…next stop… transfer available…', '…held momentarily by the dispatcher…'];
const HAPTIC_DELAY_S = 0.9; // after arrival, between the chime starting and the doors
import {
  ActiveAnomaly,
  ChoiceItem,
  ChoiceState,
  GamePhase,
  PaFeedEntry,
  PersonObject,
  RestraintState,
  RunHistoryRecord,
  SanLogEntry,
  SanSample,
  SegmentDef,
  StopLogRecord,
  SusLogEntry,
  TrialRecord,
  TrialState,
} from '../types';

export type RideRandomDomain =
  | 'anomalies'
  | 'cosmetic'
  | 'dialogue'
  | 'evp'
  | 'parents'
  | 'passengers'
  | 'trial'
  | 'vitals';

export type VisualAudioCueKind = 'essential' | 'ambient';

export class GameEngine {
  public phase: GamePhase = 'menu';
  public GT: number = 0;
  public paused: boolean = false;
  public debug: boolean = false;

  // Kinematics and position
  public segIdx: number = -1;
  public seg: SegmentDef | null = null;
  public ts: number = 0;
  public odo: number = 0;
  public speed: number = 0;
  /** Seconds into this stretch when a train passes on the other track, or null for none. */
  public passAt: number | null = null;
  /**
   * Seconds into this stretch when a third-rail gap makes one ceiling tube flicker, or null.
   * One tube only, never the whole car.
   */
  public tubeFlickerAt: number | null = null;
  /** The tube flickering now: its index in carBuilder.lightSegs and until when (game time). */
  public tubeFlicker: { i: number; until: number } | null = null;
  /** Seconds into this stretch when an in-transit conductor announcement plays, or null. */
  public conductorAt: number | null = null;
  /** Start times (s into the stretch) where the conductor fits without talking over a scripted line. */
  public conductorFree: [number, number][] = [];
  /** Game time until which the background intercom is talking. */
  public intercomUntil: number = 0;
  /** Whether the brake wheel flange squeal already played this deceleration. */
  public squealedThisBrake: boolean = false;
  /** Passenger lean and habits (src/game/carLife.ts). */
  public readonly life = carLife;
  /** Deterministic ride seed partitioned into independent subsystem PRNG streams. */
  public rideSeed: number = 0x4c415354;
  public rideId: string = '';
  /** Game time (`GT`) when the Free Play train most recently arrived at a station platform. */
  private freePlayStopArrivedAt: number = 0;
  private readonly randomStreams = new Map<RideRandomDomain, SeededRng>();

  public random(domain: RideRandomDomain): number {
    let stream = this.randomStreams.get(domain);
    if (!stream) {
      stream = deriveSeededStream(this.rideSeed, domain);
      this.randomStreams.set(domain, stream);
    }
    return stream.next();
  }
  /** Isolated ambient horror controller for Cars A & C + subtle global observational cues (Story Mode only). */
  public readonly ambientHorror = new AmbientCarHorrorController(0x4c415354);
  private carATubeIndices: number[] = [];
  private carCTubeIndices: number[] = [];
  private readonly ambientCallbacks: AmbientCarCallbacks = {
    setCabShadow: (car, visible) => {
      const cab = car === 0 ? this.carBuilder.leadCab : this.carBuilder.rearCab;
      if (cab) cab.shadowFigure.visible = visible;
    },
    playBulkheadKnock: (pan) => {
      audioEngine.bulkheadKnock(pan);
      this.emitVisualCue('[Dull knock at operator bulkhead]', 2.4);
    },
    playDistantFootstep: (pan) => {
      audioEngine.distantFootstep(pan);
      this.emitVisualCue('[Faint footsteps behind you]', 2.4);
    },
    setAdjacentShift: (car, active) => {
      const list = car === 0 ? this.carBuilder.carAPassengers : this.carBuilder.carCPassengers;
      const p = list[0];
      if (!p) return;
      p.stare = active;
    },
    playDistantGangwayRattle: (pan) => {
      audioEngine.distantGangwayRattle(pan);
      this.emitVisualCue('[Metal gangway chain rattling]', 2.4);
    },
    playUncannyPaStatic: () => {
      audioEngine.uncannyPaStatic();
      this.emitVisualCue('[Faint PA carrier static]', 2.2);
    },
  };
  public bandStop: number = 1;

  // Multi-Car Consist & Player Movement
  public moveFwd: number = 0;
  public moveRight: number = 0;
  /**
   * Walking velocity in input units (1 = full speed), in the view's forward/right frame. With
   * "Smooth walking" off it equals the input; on, it eases toward it with frame-time-scaled
   * friction (as in three.js's pointer-lock example: v -= v * 10 * dt), same top speed.
   */
  public walkVelFwd: number = 0;
  public walkVelRight: number = 0;
  public currentCarIndex: number = 1; // 0: Car A (Lead), 1: Car B (Mid), 2: Car C (Rear)
  public isCrossingGangway: boolean = false;
  public nearGangwayDoor: 'front' | 'rear' | null = null;
  public stepTimer: number = 0;
  public stepAccum: number = 0;
  /** Render-only camera damping offset for smooth sit/stand transitions without breaking synchronous eyePos contracts. */
  public seatEaseOffset = { x: 0, y: 0, z: 0 };

  // Sanity & Suspicion
  public san: number = 100;
  public sus: number = 0;
  public peak: number = 0;
  public harder: number = 0;
  public interventions: number = 0;
  public intervening: boolean = false;
  public tier: number = 0;

  public susLog: SusLogEntry[] = [];
  public sanLog: SanLogEntry[] = [];
  public sanSamples: SanSample[] = [];
  public stopLog: StopLogRecord[] = [];
  public acc = { correct: 0, fp: 0, miss: 0 };

  // Anomalies & Flags
  public active: ActiveAnomaly[] = [];
  public usedTids: Set<string> = new Set();
  public segFlags: Array<{ tid: string; gt: number }> = [];
  public segSusGain: boolean = false;

  public flagHeld: boolean = false;
  public flagProg: number = 0;
  public flagTid: string | null = null;
  public flagLock: boolean = false;
  public notedT: number = -9;

  // Camera & Gaze
  public gazeTid: string | null = null;
  public dwell: number = 0;
  public dwellReacted: boolean = false;
  public angVel: number = 0;
  public snapArc: number = 0;
  public snapPeak: number = 0;
  public snapCd: number = 0;
  public prevDir: THREE.Vector3 | null = null;

  public yaw: number = 0;
  public pitch: number = -0.05;
  public ty: number = 0;
  public tp: number = -0.05;

  // World elements
  public doorOpen: number = 1;
  private lastDoorTarget: number = 1;
  public doorTarget: number = 1;
  public flickerUntil: number = -1;
  public dim: number = 1;

  // Systems
  public restraint: RestraintState | null = null;
  public restraintDone: boolean = false;
  public restraintOK: boolean = false;
  public restraintWhy: string = '';

  public trial: TrialState | null = null;
  public trials: TrialRecord[] = [];
  private chatSwap: Record<number, [number, string][]> = {};
  public misleadUsed: boolean = false;
  public misleadStop: number = 9;

  public choice: ChoiceState | null = null;
  public keyHintShown: boolean = false;
  public passengerScheduler = new PassengerScheduler();
  public encounterDirector = new EncounterDirector();
  public easDirector = new EasDirector();
  public endingVignette = new EndingVignettePlayer();
  private observedPassengersThisRide = new Set<PassengerId>();
  private stopDwellElapsed = 0;
  private easSpeedScale = 1;
  private easBlackoutAmount = 0;
  private easSeatedTimer = 0;
  private easLastCaptionKey = '';

  // Audio & Atmosphere Timers
  public subUntil: number = 0;
  public paUntil: number = 0;
  public hintUntil: number = 0;
  public subHtml: string = '';
  public paText: string = '';
  /** The PA board's feed: every announcement setPA has made this run, oldest first, capped
   * at PA_FEED_MAX. Recorded verbatim, so a false stop's lie reads exactly as announced.
   * `paSeq` is the id of the latest one (0 if none); it resets with the feed in newGame. */
  public paFeed: PaFeedEntry[] = [];
  public paSeq: number = 0;
  public hintText: string = '';
  public visualCueText: string = '';
  public visualCueUntil: number = 0;
  public visualCueKind: VisualAudioCueKind = 'ambient';
  public clackD: number = 6;
  public whisperT: number = 20;
  public intercomT: number = INTERCOM_FIRST[0]; // ride-time countdown to the next background announcement
  public intercomCount: number = 0;
  // Screen glitch currently playing (game time), and the ride-time countdown to the next decoy.
  public glitch: { start: number; duration: number; strength: number; seed: number } | null = null;
  public glitchDecoyT: number = 30;
  public glitchLog: Array<{ gt: number; reason: 'anomaly' | 'decoy'; strength: number; duration: number }> = [];
  // Trestle (Operation Skyward, Phase 1): absolute track positions where the tunnel ends and
  // starts again. +Infinity / null mean "tunnel everywhere" (every segment but the last two).
  public trestleExitAt: number = Infinity;
  public trestleEnterAt: number | null = null;
  /** Fraction of the consist in the open (0..1), and whether any open air is in view. */
  public trestleOutside: number = 0;
  public trestleShow: boolean = false;
  private fogBase: { color: THREE.Color; near: number; far: number } | null = null;
  // Breathing: phase 0..1 through the current breath, and the eased rate and depth (degrees).
  public breathPhase: number = 0;
  public breathBpm: number = 0;
  public breathDepth: number = 0;
  // Psychological Log for the finished ride (set at the end of a run).
  public psychLog: PsychLogResult | null = null;
  // Heart clock: one source for the HUD trace and the Critical-tier thump, in game time.
  public heartBpm: number = HEART_BPM[0];
  public heartNextAt: number = 0;
  public heartBeats: number[] = []; // GT of recent beats, newest last
  public isTouch: boolean = false;
  /** The practice stretch, while it runs (src/game/tutorial.ts). */
  public tutorial: Tutorial | null = null;
  /** Active in-engine cutscene player and end callback. */
  public cutscene: CutscenePlayer | null = null;
  private cutsceneOnEnd: (() => void) | null = null;
  private dadMapLookUntil = 0;
  private momCheckIn: 'waiting' | 'pending' | 'said' = 'waiting';

  public get cutsceneActive(): boolean {
    return !!this.cutscene && !this.cutscene.finished;
  }

  // Operation Skyward Phase 3: Chapters & Multiple Escape Endings
  public currentChapter: ChapterDef = CHAPTERS[0];
  public chapterRollsign: { chapter: ChapterDef; title: string; subtitle: string; until: number } | null = null;
  public lastShownChapterIndex: number = 0;
  public finalExitChoice: ExitChoice | null = null;
  /**
   * A tape playing out loud (Evidence Log or report). During the ride it can be heard: a parent
   * watching while it plays costs Suspicion once, and it may make one look.
   */
  public tapePlaying: { signalId: string; inRide: boolean; charged: boolean; endsAt: number } | null = null;
  public tapeTimer: ReturnType<typeof setTimeout> | null = null;

  /** The trestle badge has been checked this ride. */
  private trestleBadgeChecked = false;

  /** Nightmare mode (see NIGHTMARE in constants.ts). Chosen on the start screen; kept across rides. */
  public nightmare = false;
  public freePlay = false;
  /** Isolated Free Play comfort controller (reset atomically on newGame / exit). */
  public readonly freePlayCtrl = new FreePlayController();
  /** Free Play: hold steady cruise speed without advancing toward braking. */
  public get freePlayCruiseHold(): boolean {
    return this.freePlayCtrl.cruiseHold;
  }
  public set freePlayCruiseHold(v: boolean) {
    this.freePlayCtrl.cruiseHold = v;
  }
  /** Free Play: scenic viaduct/trestle vista override (restores tunnel cleanly when toggled off). */
  public get freePlayTrestleOverride(): boolean {
    return this.freePlayCtrl.trestleOverride;
  }
  public set freePlayTrestleOverride(v: boolean) {
    this.freePlayCtrl.trestleOverride = v;
  }
  /** Free Play: hide HUD & control dock for clean viewing/photography (H key). */
  public get freePlayHudHidden(): boolean {
    return this.freePlayCtrl.hudHidden;
  }
  public set freePlayHudHidden(v: boolean) {
    this.freePlayCtrl.hudHidden = v;
  }
  /**
   * The chapter the ride starts from (the start screen's "Start from"). Chapter I is a full ride;
   * II and III are practice runs that save nothing (see practice.ts). Kept across rides.
   */
  public startChapter = 1;
  public hollow: HollowStreet | null = null;
  /** Game time until which each ceiling tube is out (Nightmare bulb flicker). */
  private bulbOut: number[] = [];

  /** This ride is a practice run (started from Chapter II or III): nothing it does is saved. */
  public get isPractice(): boolean {
    return practice.on;
  }

  /** The spoiler overlay was shown this ride, so nothing from it is saved (see practice.ts). */
  public get isDebugRun(): boolean {
    return practice.debugRun;
  }

  /** This ride began with "Get back on" after The Eternal Commute. */
  public looped: boolean = false;
  public resolvedEnding: EndingDefinition | null = null;
  /** Optional environmental discoveries (Echoes) found during the current ride. */
  public readonly rideEchoes = new RideEchoTracker();
  /** Echo currently under the reticle and within inspection reach. */
  public echoInView: EchoDef | null = null;
  /** Currently open Echo inspection card, if any. */
  public activeEcho: {
    echo: EchoDef;
    isNew: boolean;
    saved: boolean;
    offRecord?: boolean;
    discoveredCount: number;
    totalCount: number;
  } | null = null;
  /** Actual recorded decisions and chronological journey events for Story Mode Post-Ride Reports. */
  public readonly rideCollector = new RideEventCollector();
  /** Dedicated Post-Ride Report snapshot generated at the end of a Story Mode run. */
  public lastRideReport: RideReport | null = null;
  private evpWasLocked = false;

  // Subway train motion and screen shake
  public screenShake: { x: number; y: number; rot: number; intensity: number } = {
    x: 0,
    y: 0,
    rot: 0,
    intensity: 0,
  };
  private railClackT: number = 1.0;
  private railImpulse: number = 0;

  // 3D Scene Components
  public scene: THREE.Scene;
  public camera: THREE.PerspectiveCamera;
  public renderer: THREE.WebGLRenderer;
  public carBuilder: SubwayCarBuilder;
  public trialBuilder: TrialBuilder;
  public anomalyMgr: AnomalyManager;

  // Internal helpers
  private Q: Array<{ t: number; fn: () => void }> = [];
  private raycaster = new THREE.Raycaster();
  private centerVec = new THREE.Vector2(0, 0);
  private dirVec = new THREE.Vector3();
  private tmpVec1 = new THREE.Vector3();
  private tmpVec2 = new THREE.Vector3();
  private seatInView: BenchSeat | null = null;
  private standingEyeHeight: number | null = null;

  public get seatAction(): 'Sit down' | 'Stand up' | null {
    if (this.paused || this.handsBusy || this.tutorial || polaroidManager.isViewfinderOpen) return null;
    if (this.phase !== 'ride' && this.phase !== 'stop') return null;
    return this.standingEyeHeight !== null ? 'Stand up' : this.seatInView ? 'Sit down' : null;
  }

  public eyePos = new THREE.Vector3(0, 1.18, 0.4);
  // Public so engineTrial can place the camera during a trial (visibility only; no behavior change).
  public trialEyePos = new THREE.Vector3(0, 1.6, 2.2);
  private idleTime: number = 0;

  // Event callbacks for UI
  public onStateChange?: () => void;
  public onReportReady?: (runs: RunHistoryRecord[]) => void;

  private keepOutPos = new THREE.Vector3();
  private readonly tunnelLightBest: [number, number] = [1e9, 1e9];
  /** Floor circles around every standing passenger currently shown (crowds come and go). */
  private standingKeepOut(): KeepOutCircle[] {
    const cb = this.carBuilder;
    return collectStandingKeepOutCircles(
      [...cb.strangers, ...cb.crowd, ...cb.carAPassengers, ...cb.carCPassengers],
      this.keepOutPos
    );
  }

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera, renderer: THREE.WebGLRenderer, isTouch: boolean = false) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.isTouch = isTouch;

    this.carBuilder = new SubwayCarBuilder(scene);
    this.carBuilder.buildScene();
    this.carATubeIndices = this.carBuilder.lightSegs
      .map((l, i) => (l.tid.startsWith('light:a') ? i : -1))
      .filter((i) => i >= 0);
    this.carCTubeIndices = this.carBuilder.lightSegs
      .map((l, i) => (l.tid.startsWith('light:c') ? i : -1))
      .filter((i) => i >= 0);
    this.trialBuilder = new TrialBuilder(scene);
    this.anomalyMgr = new AnomalyManager(this.carBuilder, () => this.random('anomalies'));

    // Switching lines renames what's in view straight away, not at the next stretch.
    routeManager.onRouteChanged = this.handleRouteChanged;
  }

  private readonly handleRouteChanged = () => this.renameStations();
  private disposed = false;

  /** Explicit idempotent teardown releasing route hooks, timers, audio transients, and scene resources. */
  public dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (routeManager.onRouteChanged === this.handleRouteChanged) {
      routeManager.onRouteChanged = undefined;
    }
    this.onStateChange = undefined;
    this.onReportReady = undefined;
    this.Q.length = 0;
    this.cutsceneOnEnd = null;
    this.stopTape();
    evp.lower();
    polaroidManager.cancelPendingTimers();
    audioEngine.silenceRide();
    this.ambientHorror.clearActive(this.ambientCallbacks);
    for (const anomaly of this.active) anomaly.revert();
    this.active.length = 0;
    this.trialBuilder.dispose();
    this.carBuilder.dispose();
  }

  /**
   * The two platforms in view take the current line's names: the one the train left (or is
   * standing at, before a ride) and the one it's heading to. Otherwise, after a mid-ride switch,
   * the HUD and the PA would name one station and the platform you pull into another.
   */
  private renameStations() {
    const cb = this.carBuilder;
    const seg = this.seg;
    const from = seg ? (this.segIdx > 0 ? SEGS[this.segIdx - 1].stop : 1) : 1;
    const to = seg ? seg.stop : 2;
    cb.stA.setRouteTheme(routeManager.routeId);
    cb.stB.setRouteTheme(routeManager.routeId);
    cb.stA.setName(routeManager.getStopName(from));
    cb.stB.setName(routeManager.getStopName(to));
    // A chapter card still showing names the stretch's stations: follow the line too.
    const card = this.chapterRollsign;
    if (card) this.chapterRollsign = { ...card, ...this.rollsignLabels(card.chapter) };
    this.updateLedSign();
    this.notifyUI();
  }

  /**
   * Update the in-car LED strip signs across all three cars from the current stop and phase.
   * Called only on stop transitions and line switches; holds its last text during trials,
   * Safe Haven, and cutscenes.
   */
  public updateLedSign() {
    if (this.phase === 'trial' || this.phase === 'haven' || this.phase === 'menu' || this.phase === 'end') return;
    const line = routeManager.routeId;
    if (this.phase === 'ride' && this.seg) {
      this.carBuilder.setLedSign(ledSignText(line, routeManager.getStopName(this.seg.stop), 'next'));
    } else if (this.phase === 'stop' && this.seg) {
      this.carBuilder.setLedSign(ledSignText(line, routeManager.getStopName(this.seg.stop), 'at'));
    } else if (this.phase === 'intro' || (this.freePlay && this.phase === 'stop' && !this.seg)) {
      const from = this.freePlay ? 0 : CHAPTER_START_SEGMENT[this.startChapter] ?? 0;
      const boardStop = from > 0 ? SEGS[from - 1].stop : 1;
      this.carBuilder.setLedSign(ledSignText(line, routeManager.getStopName(boardStop), 'at'));
    }
  }

  private rollsignLabels(chapter: ChapterDef): { title: string; subtitle: string } {
    const route = routeManager.activeRoute;
    return {
      title: route.id !== 'G' && chapter.titleOffG ? chapter.titleOffG : chapter.title,
      subtitle: `${route.stops[chapter.startStop]} to ${route.stops[chapter.endStop]}`,
    };
  }

  public sched(delay: number, fn: () => void) {
    this.Q.push({ t: this.GT + delay, fn });
  }

  public runSched() {
    const due = this.Q.filter((e) => this.GT >= e.t).sort((a, b) => a.t - b.t);
    if (!due.length) return;
    this.Q = this.Q.filter((e) => !due.includes(e));
    due.forEach((e) => e.fn());
  }

  public setSub(html: string, dur: number) {
    this.subHtml = html;
    this.subUntil = this.GT + dur;
    this.notifyUI();
  }

  public setPA(text: string, dur: number, opts?: { speak?: boolean; chime?: boolean }) {
    this.paText = text;
    this.paUntil = this.GT + dur;
    this.paSeq += 1;
    this.paFeed.push({ text, at: this.GT, stop: this.seg ? this.seg.stop : 1, seq: this.paSeq });
    if (this.paFeed.length > PA_FEED_MAX) this.paFeed.splice(0, this.paFeed.length - PA_FEED_MAX);
    const listening = evp.raised || !!this.tapePlaying;
    if (opts?.speak !== false && !this.paused && !listening) {
      audioEngine.speakPA(text, { chime: opts?.chime });
    }
    this.notifyUI();
  }

  public setHint(text: string, dur: number) {
    this.hintText = text;
    this.hintUntil = this.GT + dur;
    this.notifyUI();
  }

  /**
   * Emits a compact non-spoilery visual audio cue when the player enables Visual audio cues in Accessibility.
   * Essential gameplay cues (arrival/trial chimes, doors, EVP lock/save, flag note) are distinguished from
   * decorative ambience and cannot be overwritten by an ambient cue while still active.
   */
  public emitVisualCue(text: string, dur: number = 2.5, kind: VisualAudioCueKind = 'ambient') {
    if (!settings.get().visualAudioCues || this.phase === 'menu' || this.phase === 'end') return;
    if (kind === 'ambient' && this.visualCueKind === 'essential' && this.GT < this.visualCueUntil) {
      return;
    }
    this.visualCueText = text;
    this.visualCueUntil = this.GT + dur;
    this.visualCueKind = kind;
    this.notifyUI();
  }

  /** Chapter card. Silent (the chime belongs to the doors), never pauses, and labels come from the route. */
  public triggerChapterRollsign(chapter: ChapterDef) {
    this.currentChapter = chapter;
    this.chapterRollsign = { chapter, ...this.rollsignLabels(chapter), until: this.GT + 4.5 };
    this.notifyUI();
  }

  public say(parentIdx: number, line: string, dur: number = 3.2) {
    const parent = this.carBuilder.parents[parentIdx];
    this.setSub(`<b>${parent.label}:</b> ${line}`, dur);
  }

  /** For the tutorial's coach card. */
  public refreshUI() {
    this.notifyUI();
  }

  /** Angle (rad) between where you're looking and an object. */
  public angleTo(obj: THREE.Object3D): number {
    obj.getWorldPosition(this.tmpVec1);
    this.tmpVec1.sub(this.camera.position).normalize();
    return this.dirVec.angleTo(this.tmpVec1);
  }

  /** The practice stretch, then the ride (the first ride, or the title screen's "Practice stretch"). */
  public startTutorial() {
    this.startChapter = 1;
    this.startIntro({ tutorial: true });
  }

  /** Done or skipped: on to the real ride, fresh. */
  public finishTutorial(_skipped: boolean) {
    this.startIntro();
  }

  public notifyUI() {
    if (this.onStateChange) this.onStateChange();
  }

  /** Head-snap tuning: on touch a snap must be faster and cover a big turn, so a quick swipe isn't a head whip. */
  public get snapThresh(): number {
    return this.isTouch ? CFG.snapThreshTouch : CFG.snapThresh;
  }
  public get snapArcMin(): number {
    return this.isTouch ? CFG.snapArcTouch : CFG.snapArc;
  }

  /**
   * Held inputs can be lost without a key/pointer-up (alt-tab, pause screen, Esc releasing the mouse).
   * Release them, and during the restraint give the player a grace period to re-hold instead of failing it.
   */
  public interruptInputs() {
    this.flagHeld = false;
    this.setMoveInput(0, 0); // stop walking: the key-ups may never arrive
    if (this.restraint) {
      this.restraint.grace = Math.max(this.restraint.grace, RESTRAINT_GRACE);
    }
  }

  public pause() {
    if (this.paused || this.phase === 'menu' || this.phase === 'end') return;
    evp.setRecording(false);
    this.stopTape();
    this.ambientHorror.clearActive(this.ambientCallbacks);
    this.paused = true;
    this.interruptInputs();
    this.notifyUI();
  }

  public resume() {
    if (!this.paused) return;
    this.paused = false;
    if (this.restraint) {
      this.restraint.grace = Math.max(this.restraint.grace, RESTRAINT_GRACE);
      this.setHint(this.isTouch ? 'Hold the button again. Don’t react.' : 'Hold Space again. Don’t react.', 3.0);
    }
    this.notifyUI();
  }

  public getBand(stop: number): [number, number] {
    return engineVitals.getBand(this, stop);
  }

  public addSanity(d: number, reason: string) {
    return engineVitals.addSanity(this, d, reason);
  }

  public addSus(n: number, reason: string, watcher?: PersonObject) {
    return engineVitals.addSus(this, n, reason, watcher);
  }

  public sampleSanity() {
    return engineVitals.sampleSanity(this);
  }

  public getSanityScore(): number {
    return engineVitals.getSanityScore(this);
  }

  private earlyArrivalCue = new EarlyArrivalCue();

  public newGame(seed?: number) {
    this.hollow = null;
    this.rideSeed = typeof seed === 'number' ? seed >>> 0 : ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0) || 0x4c415354;
    this.rideId = `ride_${Date.now()}_${(this.rideSeed >>> 0).toString(36)}`;
    this.freePlayStopArrivedAt = 0;
    this.randomStreams.clear();
    this.earlyArrivalCue.reset();
    this.ambientHorror.reset(this.ambientCallbacks, this.rideSeed);
    this.passengerScheduler.reset();
    this.encounterDirector.reset();
    this.easDirector.reset();
    this.easSpeedScale = 1;
    this.easBlackoutAmount = 0;
    this.easSeatedTimer = 0;
    this.easLastCaptionKey = '';
    this.carBuilder.setAdFlicker(0);
    this.endingVignette.stop();
    this.observedPassengersThisRide.clear();
    this.stopDwellElapsed = 0;
    this.carBuilder.floorDetails?.setAct(1);
    this.life.setSeed(this.rideSeed);
    this.freePlayCtrl.reset();
    audioEngine.stopTransients();
    audioEngine.restoreRideAmbience(0.85, 1.0, 0.2);
    this.Q = [];
    this.GT = 0;
    this.phase = 'intro';
    this.segIdx = -1;
    this.seg = null;
    this.ts = 0;
    this.odo = 0;
    this.bandStop = 1;
    this.san = 100;
    this.sus = 0;
    this.peak = 0;
    this.harder = 0;
    this.interventions = 0;
    this.intervening = false;
    this.tier = 0;
    this.susLog = [];
    this.paFeed = [];
    this.paSeq = 0;
    this.sanLog = [];
    this.sanSamples = [];
    this.stopLog = [];
    this.acc = { correct: 0, fp: 0, miss: 0 };
    this.active = [];
    this.usedTids = new Set();
    this.segFlags = [];
    this.segSusGain = false;
    this.flagHeld = false;
    this.flagProg = 0;
    this.flagTid = null;
    this.flagLock = false;
    this.notedT = -9;
    this.seatInView = null;
    this.standingEyeHeight = null;
    this.eyePos.set(0, 1.18, 0.4);
    this.currentCarIndex = 1;
    this.moveFwd = 0;
    this.moveRight = 0;
    this.walkVelFwd = 0;
    this.walkVelRight = 0;
    this.isCrossingGangway = false;
    this.nearGangwayDoor = null;
    this.stepTimer = 0;
    this.stepAccum = 0;
    this.seatEaseOffset.x = 0;
    this.seatEaseOffset.y = 0;
    this.seatEaseOffset.z = 0;
    this.gazeTid = null;
    this.dwell = 0;
    this.dwellReacted = false;
    this.angVel = 0;
    this.snapArc = 0;
    this.snapPeak = 0;
    this.snapCd = 0;
    this.yaw = 0;
    this.pitch = -0.05;
    this.ty = 0;
    this.tp = -0.05;
    this.doorOpen = 1;
    this.lastDoorTarget = 1;
    this.doorTarget = 1;
    this.flickerUntil = -1;
    this.dim = 1;
    this.restraint = null;
    this.restraintDone = false;
    this.restraintOK = false;
    this.restraintWhy = '';
    this.trial = null;
    this.trials = [];
    this.misleadUsed = false;
    this.nextShotAt = 0;
    // Swap some calm exchanges (chat slots 0-2) for extra small talk, each extra used at most once a ride.
    const extra = [...CALM_CHATS];
    this.chatSwap = {};
    for (const i of [0, 1, 2]) {
      if (extra.length && this.random('dialogue') < 0.5) {
        this.chatSwap[i] = extra.splice(Math.floor(this.random('dialogue') * extra.length), 1)[0];
      }
    }
    this.heartBpm = HEART_BPM[0];
    this.heartNextAt = 0;
    this.heartBeats = [];
    this.intercomT = INTERCOM_FIRST[0] + this.random('vitals') * (INTERCOM_FIRST[1] - INTERCOM_FIRST[0]);
    this.intercomCount = 0;
    this.intercomUntil = 0;
    this.glitch = null;
    this.glitchDecoyT = 30;
    this.glitchLog = [];
    this.breathPhase = 0;
    this.trestleExitAt = Infinity;
    this.trestleEnterAt = null;
    this.trestleOutside = 0;
    this.trestleShow = false;
    this.tubeFlickerAt = null;
    this.tubeFlicker = null;
    this.conductorAt = null;
    this.conductorFree = [];
    this.squealedThisBrake = false;
    // Put the tunnel back: the intro doesn't run the world placement that would otherwise do it.
    this.carBuilder.trestle?.reset();
    this.carBuilder.tunnelWalls.forEach((w) => (w.position.x = 0));
    this.carBuilder.resetTunnelVisibility();
    this.carBuilder.carAGroup.visible = true;
    this.carBuilder.carCGroup.visible = true;
    this.carBuilder.stA?.setOpenAir(false);
    this.carBuilder.stB?.setOpenAir(false);
    const fog = this.scene.fog as THREE.Fog | null;
    if (fog && this.fogBase) {
      fog.color.copy(this.fogBase.color);
      fog.near = this.fogBase.near;
      fog.far = this.fogBase.far;
    }
    audioEngine.setOpenAir(0);
    audioEngine.stopLastLocalAnnouncement(0.1);
    audioEngine.stopPaVoice();
    this.breathBpm = 0;
    this.breathDepth = 0;
    this.psychLog = null;
    evp.newRun(() => this.random('evp'));
    this.misleadStop = this.random('anomalies') < CFG.misleadChance ? 9 : 0;
    // Clear on-screen text too: with its timer zeroed, expiry never clears leftover text.
    this.subHtml = '';
    this.paText = '';
    this.hintText = '';
    this.visualCueText = '';
    this.subUntil = 0;
    this.paUntil = 0;
    this.hintUntil = 0;
    this.visualCueUntil = 0;
    this.visualCueKind = 'ambient';
    this.choice = null;
    this.cutscene = null;
    this.cutsceneOnEnd = null;
    this.dadMapLookUntil = 0;
    this.momCheckIn = 'waiting';
    this.paused = false;
    this.currentChapter = CHAPTERS[0];
    this.chapterRollsign = null;
    this.lastShownChapterIndex = 0;
    this.finalExitChoice = null;
    this.resolvedEnding = null;
    this.trestleBadgeChecked = false;
    this.rideEchoes.reset();
    this.echoInView = null;
    this.activeEcho = null;
    this.carBuilder.setEchoHighlight(null);
    this.rideCollector.reset(100);
    this.lastRideReport = null;
    this.evpWasLocked = false;
    this.stopTape();

    // Reset world entities
    const cb = this.carBuilder;
    cb.acrossAds.forEach((a) => {
      cb.textureGen.drawAdOnCanvas(a.canvas, a.def, a.def.h);
      a.tex.needsUpdate = true;
    });
    cb.maps.forEach((m) => {
      cb.textureGen.drawRouteMap(m.canvas, 'normal');
      m.tex.needsUpdate = true;
    });
    cb.lightSegs.forEach((l) => l.mat.color.set(0xfff4de));
    cb.panes.forEach((p) => (p.decal.visible = false));

    cb.parents.forEach((p) => {
      p.g.visible = !this.freePlay;
      p.mode = 'phone';
      p.until = 2 + this.random('parents') * 3;
      p.holdUntil = 0;
      p.force = false;
      p.frozen = false;
      p.yaw = 0;
      p.pitch = 0.5;
      p.facing = false;
      p.eyes.forEach((e) => e.scale.set(1, 1, 1));
      setMaterialColor(p.skMat, p.skin);
    });

    [...cb.strangers, cb.extraPerson, ...cb.crowd].forEach((s) => {
      s.g.position.copy(s.home);
      s.g.visible = true;
      s.stare = false;
      s.twist = false;
      s.head.rotation.set(s.pose[1], s.pose[0], 0);
      s.head.rotation.z = 0;
    });
    cb.extraPerson.g.visible = false;
    cb.crowd.forEach((c) => (c.g.visible = false));

    cb.worldGroup.visible = true;
    this.trialBuilder.group.visible = false;
    cb.stA.baseX = 0;
    cb.stA.setName(routeManager.getStopName(1));
    cb.stB.baseX = 9999;
    cb.stB.setName(routeManager.getStopName(2));

    this.notifyUI();
  }

  /**
   * A new ride. `looped` is "Get back on" after The Eternal Commute: the same ride, but you've
   * been here before (no tutorial hint, and Dad's line lands as a repeat). Nothing else carries over.
   */
  public startIntro(opts: { looped?: boolean; tutorial?: boolean; hollow?: true | HollowBookmark } = {}) {
    // Leaving the practice stretch (finished, skipped, or Restart from the pause menu).
    if (this.tutorial) {
      this.tutorial.cleanUp();
      this.tutorial = null;
      markTutorialSeen();
    }
    const retry = typeof opts.hollow === 'object' ? opts.hollow : null;
    this.newGame(retry?.seed);
    if (opts.hollow) {
      this.freePlay = this.nightmare = false;
      this.startChapter = 2;
      this.hollow = new HollowStreet(this);
    }
    this.looped = !!opts.looped;
    // Camera and route are per ride: a restart or Ride again starts with fresh film,
    // an empty album, the viewfinder down and the G route.
    polaroidManager.reset();
    routeManager.reset();
    carLife.reset(this.carBuilder.getAllPassengers(), this.GT);
    this.carBuilder.passingTrain.stop();
    this.passAt = null;
    this.phase = 'intro';
    this.doorOpen = 1;
    this.doorTarget = 1;

    // Practice run: start at the chapter's first stretch, from the station before it.
    const from = this.freePlay ? 0 : CHAPTER_START_SEGMENT[this.startChapter] ?? 0;
    practice.on = this.freePlay || from > 0;
    practice.debugRun = this.debug || settings.get().debugOverlay;
    practice.chapter = from > 0 ? this.startChapter : 1;
    if (from > 0) {
      this.carBuilder.stA.setName(routeManager.getStopName(SEGS[from - 1].stop));
      this.carBuilder.stB.setName(routeManager.getStopName(SEGS[from].stop));
      // Sanity starts where that stretch's band allows (the first drift clamps it into the band).
      this.bandStop = SEGS[from].stop;
      this.san = this.getBand(this.bandStop)[1];
      this.rideCollector.reset(this.san);
      // Dad handed you the recorder at the Stop 6 Safe Haven; by Chapter III you have it.
      if (SEGS[from].stop > 6) evp.hasRecorder = true;
    }
    this.updateLedSign();

    // The report screen drops the master level and fades the hum out, and a Trial or the
    // Stop 6 transition thins the bed. A new run (Ride again, or Restart from the pause
    // menu) must start at full ambience.
    audioEngine.restoreRideAmbience(0.85, 1.0, 0.3);
    audioEngine.resetRideMusic(); // a new ride starts at the top of the tune
    this.maskUsed.clear(); // mask lines can come back on a new ride
    this.maskLast = null;

    // The practice stretch: the train waits at the platform with the doors open; nothing counts.
    if (this.freePlay) {
      this.phase = 'stop';
      this.sched(4, () => this.departNext());
      this.notifyUI();
      return;
    }

    if (opts.tutorial) {
      practice.on = true;
      this.tutorial = new Tutorial(this);
      this.notifyUI();
      return;
    }
    if (retry && this.hollow) {
      this.hollow.restore(retry);
      evp.hasRecorder = retry.recorder;
      this.carBuilder.stA.setName(routeManager.getStopName(6));
      this.lastShownChapterIndex = 2;
      this.startSegment(5);
      this.notifyUI();
      return;
    }
    audioEngine.startLastLocalAnnouncement();
    this.startCutscene('intro', () => {
      audioEngine.stopLastLocalAnnouncement(1.2);
      if (this.hollow) {
        this.hollow.bedford(() => this.startSegment(from));
        return;
      }
      this.startSegment(from);
      if (from > 0 && evp.hasRecorder) {
        this.sched(1.0, () =>
          this.setHint(
            this.isTouch
              ? 'You have Dad\u2019s tape recorder. Tap Recorder to raise it.'
              : 'You have Dad\u2019s tape recorder. Press R to raise it.',
            5
          )
        );
      }
    });
  }

  public startCutscene(id: CutsceneId, onEnd?: () => void) {
    this.standUp();
    this.seatInView = null;
    this.activeEcho = null;
    evp.lower();
    polaroidManager.setViewfinder(false);
    this.flagHeld = false;
    this.setMoveInput(0, 0);

    const from = CHAPTER_START_SEGMENT[this.startChapter] ?? 0;
    const def = buildCutscene(id, {
      looped: this.looped,
      chapterStart: from > 0,
      isTouch: this.isTouch,
      nextStop: id === 'intro' ? routeText()[`s${SEGS[from].stop}`] : undefined,
    });
    this.cutscene = new CutscenePlayer(def);
    this.cutsceneOnEnd = onEnd ?? null;
    this.applyCutsceneBeat(this.cutscene.currentBeat);
    this.notifyUI();
  }

  public skipCutscene() {
    const cutscene = this.cutscene;
    if (!cutscene) return;
    if (cutscene.interactive) {
      // Keep the boarding PA feed and gameplay hint timers identical to the watched calm path.
      // The cutscene clock never changes GT, so replaying that text uses the same timestamps.
      for (const beat of cutscene.beats.slice(cutscene.index + 1)) {
        if (beat.pa) this.setPA(beat.pa, beat.paDur ?? 3.5, { speak: false });
        if (beat.hint) this.setHint(beat.hint, beat.hintDur ?? 5.0);
      }
    }
    const actions = cutscene.skip();
    for (const action of actions) {
      this.runCutsceneAction(action);
    }
    this.endCutscene(true);
  }

  public chooseCutsceneReply(index: number) {
    const dlg = this.cutscene?.dialogue;
    const picked = dlg?.choices?.[index];
    if (!this.freePlay && dlg && picked) {
      this.rideCollector.addDecision(
        {
          kind: 'intro',
          stop: '1',
          prompt: `${dlg.speaker}: "${dlg.line}"`,
          choice: picked.line,
          outcome: 'Family conversation before departure',
          t: this.GT,
        },
        { alsoTimeline: true, tone: 'neutral' }
      );
    }
    this.handleCutsceneAdvance(this.cutscene?.choose(index) ?? null);
  }

  public advanceCutscene() {
    this.handleCutsceneAdvance(this.cutscene?.advance() ?? null);
  }

  private handleCutsceneAdvance(result: 'beat' | 'finished' | null) {
    if (result === 'beat' && this.cutscene) {
      this.applyCutsceneBeat(this.cutscene.currentBeat);
      this.notifyUI();
    } else if (result === 'finished') {
      this.endCutscene(false);
    }
  }

  private applyCutsceneBeat(beat: CutsceneBeat) {
    this.ty = beat.shot.yaw;
    this.tp = beat.shot.pitch;
    if (settings.effectsReduced()) {
      this.yaw = this.ty;
      this.pitch = this.tp;
      if (beat.shot.eye && this.phase !== 'trial') {
        this.eyePos.set(beat.shot.eye[0], beat.shot.eye[1], beat.shot.eye[2]);
      }
    }
    if (beat.pa) {
      this.setPA(beat.pa, beat.paDur ?? 3.5, { speak: false });
    }
    if (beat.dialogue) {
      // The family panel is its own line display. GT is frozen, so the boarding subtitle
      // would otherwise still be there when the HUD comes back for the departure PA.
      this.subHtml = '';
      this.subUntil = 0;
    } else if (beat.sub) {
      this.setSub(beat.sub, beat.subDur ?? Math.max(2.0, beat.dur));
    }
    if (beat.hint) {
      this.setHint(beat.hint, beat.hintDur ?? 5.0);
    }
    if (beat.action) {
      this.runCutsceneAction(beat.action);
    }
  }

  private runCutsceneAction(action: CutsceneAction) {
    switch (action.type) {
      case 'chime':
        audioEngine.chime();
        break;
      case 'closeDoors':
        this.doorTarget = 0;
        break;
      case 'openDoors':
        this.doorTarget = 1;
        break;
      case 'giveRecorder':
        this.giveRecorder(action.where);
        break;
    }
  }

  private endCutscene(skipped: boolean) {
    const cutscene = this.cutscene;
    const onEnd = this.cutsceneOnEnd;
    this.cutscene = null;
    this.cutsceneOnEnd = null;
    if (skipped || cutscene?.interactive) {
      this.subHtml = '';
      this.subUntil = 0;
    }
    this.prevDir = null;
    this.angVel = 0;
    this.snapArc = 0;
    this.snapPeak = 0;
    this.snapCd = 1.0;
    if (cutscene?.interactive) {
      // Land on the same departure pose even if the player skipped before the doors moved.
      this.ty = this.yaw = cutscene.currentBeat.shot.yaw;
      this.tp = this.pitch = cutscene.currentBeat.shot.pitch;
      this.doorOpen = this.doorTarget;
      const dad = this.carBuilder.parents[1];
      dad.head.rotation.set(dad.pitch ?? 0.5, dad.yaw ?? 0, 0);
      if (dad.phone) dad.phone.visible = dad.mode === 'phone';
    }
    onEnd?.();
    if (cutscene?.interactive) {
      // Commit at departure, after the first stop's normal drift. skip() replaces any replies
      // picked so far with the full calm path, including the quiet reply's sanity cost.
      const outcome = cutscene.dialogueOutcome(this.sus, this.san);
      if (outcome.suspicion !== this.sus) this.addSus(outcome.suspicion - this.sus, 'Conversation before departure');
      if (outcome.sanity !== this.san) this.addSanity(outcome.sanity - this.san, 'Conversation before departure');
    }
    this.notifyUI();
  }

  public startSegment(idx: number) {
    // Jumping straight into a stretch drops any active cutscene without firing its onEnd.
    this.cutscene = null;
    this.cutsceneOnEnd = null;
    audioEngine.stopLastLocalAnnouncement(0.5);
    const prev = this.seg;
    if (prev) {
      this.sampleSanity();
      this.odo += this.segDist(prev);
    }

    this.segIdx = idx;
    const { stop, crowd, final, cruise } = SEGS[idx];
    this.seg = this.freePlay ? { stop, crowd, final, cruise, anoms: 0 } : cloneRuntimeSegment(SEGS[idx]);
    const seg = this.seg;
    this.phase = 'ride';
    this.ts = 0;
    this.segFlags = [];
    this.segSusGain = false;
    this.bandStop = seg.stop;
    this.updateLedSign();

    if (this.harder > 0) this.harder--;
    const base = DRIFT[seg.stop] ?? SAN.drift;
    const dVal = this.nightmare ? Math.min(NIGHTMARE.minDrift, base * NIGHTMARE.drift) : base;
    this.addSanity(dVal, 'Per-stop drift');

    // Chapter progression, floor newspaper edition, and analog rollsign trigger
    const targetChapter = chapterForStop(seg.stop);
    const actNum = (targetChapter.index === 1 ? 1 : targetChapter.index === 2 ? 2 : 3) as 1 | 2 | 3;
    this.carBuilder.floorDetails?.setAct(actNum);
    if (!this.freePlay && targetChapter.index !== this.lastShownChapterIndex) {
      this.lastShownChapterIndex = targetChapter.index;
      this.sched(0.6, () => this.triggerChapterRollsign(targetChapter));
    }

    // Save atomic Act III checkpoint when entering Segment 10 (Stop 11 Greenpoint Av)
    if (!this.freePlay && idx === 10 && !offRecord()) {
      saveCampaignCheckpoint({
        chapter: 3,
        segIdx: 10,
        routeId: routeManager.routeId,
        nightmare: this.nightmare,
        rideSeed: this.rideSeed,
        rideId: this.rideId,
        san: this.san,
        sus: this.sus,
        peak: this.peak,
        interventions: this.interventions,
        acc: { ...this.acc },
        trials: [...this.trials],
        stationLabel: routeManager.getStopName(10),
      });
    }

    // Slide station platforms
    const cb = this.carBuilder;
    const tmp = cb.stA;
    cb.stA = prev ? cb.stB : cb.stA;
    cb.stB = prev ? tmp : cb.stB;
    cb.stA.baseX = this.odo;
    cb.stB.baseX = this.odo + this.segDist(seg);
    cb.stB.setName(routeManager.getStopName(seg.stop));
    if (seg.stop === 9) cb.stB.setName(routeManager.getStopName(9));

    // The trestle: on the G, the train climbs out of the Newtown Creek tunnel a quarter of the
    // way to 21 St, arrives at an open-air 21 St, and drops back underground 60% of the way to
    // Court Sq. Always at Critical (Stops 11-13 are band 0-9). Interior light never changes.
    const onG = routeManager.routeId === 'G';
    this.trestleExitAt = Infinity;
    this.trestleEnterAt = null;
    if (onG && seg.stop === 12 && !seg.b) {
      this.trestleExitAt = this.odo + 0.25 * this.segDist(seg);
    } else if (onG && seg.stop === 13) {
      this.trestleExitAt = -Infinity;
      this.trestleEnterAt = this.odo + 0.6 * this.segDist(seg);
    }
    cb.stA.setOpenAir(onG && seg.stop === 13); // leaving 21 St
    cb.stB.setOpenAir(onG && seg.stop === 12 && !seg.b); // arriving at 21 St

    cb.crowd.forEach((c) => (c.g.visible = !!seg.crowd));
    this.passengerScheduler.onDepartStop(
      seg.stop,
      [...cb.crowd, ...cb.carAPassengers, ...cb.carCPassengers],
      { freePlay: this.freePlay }
    );
    this.encounterDirector.planSegment(seg, { freePlay: this.freePlay, tutorial: !!this.tutorial });
    this.easDirector.planSegment({
      stop: seg.stop,
      isB: seg.b,
      isFalseStop: seg.type === 'false',
      freePlay: this.freePlay,
      tutorial: !!this.tutorial,
      seedHash: this.rideSeed,
    });
    if (!this.freePlay && !evp.hasRecorder && (seg.stop > 6 || (seg.stop === 6 && seg.b))) {
      this.sched(6.0, () => this.giveRecorder('train'));
    }
    this.planAnomalies(seg);
    this.planPassingTrain(seg);

    // Mask checks are timed for the normal ride; a shorter Nightmare ride brings them forward too,
    // so none lands on the approach.
    const maskScale = this.nightmare ? NIGHTMARE.cruise : 1;
    seg._masks = (seg.mask || []).map((t) => ({ t: Math.max(6, t * maskScale), done: false }));
    // After the mask checks are placed: the conductor keeps clear of them.
    this.planAtmosphere(seg);
    seg._havenSaid = false;
    seg._screech = false;
    seg._mislead = false;

    audioEngine.setBedLevel(seg.thin ? 0.18 : 1.0, 1.5);
    const L = this.segLen(seg);

    if (!seg.silent) {
      this.sched(NEXT_STOP_PA_AT, () => this.setPA(`The next stop is ${routeManager.getStopName(seg.stop)}.`, NEXT_STOP_PA_S));
    }

    if (seg.chat !== undefined) {
      const c = this.tier >= 2 && seg.chat < 3 ? CHATS[3] : this.chatSwap[seg.chat] ?? CHATS[seg.chat];
      this.sched(CHAT_AT[0], () => this.chatDialogue(c[0]));
      this.sched(CHAT_AT[1], () => this.chatDialogue(c[1]));
    }

    if (seg.final) {
      this.sched(L - 9.0, () => this.setPA(fillRoute('{terminus}. This is the last stop on this train.'), 5.0));
    }

    if (!this.freePlay) {
      const stopLabel = `${seg.stop}${seg.b ? 'b' : ''}`;
      this.rideCollector.addEvent({
        kind: 'departure',
        t: this.GT,
        stop: stopLabel,
        title: `Departed toward ${routeManager.getStopName(seg.stop)}`,
        detail: `${routeManager.routeId} Line · Segment ${stopLabel}`,
        tone: 'neutral',
      });
    }

    this.notifyUI();
  }

  private chatDialogue(pair: [number, string]) {
    return engineAtmosphere.chatDialogue(this, pair);
  }

  private planPassingTrain(seg: SegmentDef) {
    return engineAtmosphere.planPassingTrain(this, seg, GameEngine.PASS_CHANCE);
  }

  private planAtmosphere(seg: SegmentDef) {
    return engineAtmosphere.planAtmosphere(this, seg, {
      tubeFlickerClear: GameEngine.TUBE_FLICKER_CLEAR,
      tubeFlickerS: GameEngine.TUBE_FLICKER_S,
      tubeFlickerChance: GameEngine.TUBE_FLICKER_CHANCE,
      conductorChance: GameEngine.CONDUCTOR_CHANCE,
      conductorS: GameEngine.CONDUCTOR_S,
      conductorGap: GameEngine.CONDUCTOR_GAP,
    });
  }

  /** In-transit conductor PA: chance per stretch, how long its subtitle shows (s), and the gap kept around other lines (s). */
  public static CONDUCTOR_CHANCE = 0.45;
  public static CONDUCTOR_S = 2.6;
  public static CONDUCTOR_GAP = 0.5;

  public conductorSlots(seg: SegmentDef): [number, number][] {
    return engineAtmosphere.conductorSlots(this, seg, GameEngine.CONDUCTOR_S, GameEngine.CONDUCTOR_GAP);
  }

  private conductorBusy(): boolean {
    return engineAtmosphere.conductorBusy(this);
  }

  private playConductor() {
    return engineAtmosphere.playConductor(this, GameEngine.CONDUCTOR_S);
  }

  private lifeRolesCache: { noHabits: Set<PersonObject>; still: Set<PersonObject> } | null = null;
  /** Parents' heads are the game; the woman on your bench owns the face-turn anomaly; the silent extra stays still. */
  private lifeRoles() {
    return (this.lifeRolesCache ??= {
      noHabits: new Set([...this.carBuilder.parents, this.carBuilder.strangers[1]]),
      still: new Set([this.carBuilder.extraPerson]),
    });
  }

  /** Share of stretches with a passing train. */
  public static PASS_CHANCE = 0.35;
  /** Chance of a single-tube flicker on a stretch, its length (s), and its minimum gap before braking (s). */
  public static TUBE_FLICKER_CHANCE = 0.5;
  public static TUBE_FLICKER_S = 0.16;
  public static TUBE_FLICKER_CLEAR = 10;

  public flickerOneTube(): number {
    return engineAtmosphere.flickerOneTube(this, GameEngine.TUBE_FLICKER_S);
  }

  /**
   * Resume an on-record Campaign Act II or Act III checkpoint saved from a prior Story Mode ride.
   * Restores route, seed, sanity, suspicion, accuracy, and trials, and keeps the ride on-record.
   */
  public resumeFromCheckpoint(cp: CampaignCheckpoint) {
    routeManager.setRoute(cp.routeId);
    this.freePlay = false;
    this.nightmare = cp.nightmare;
    this.startChapter = 1; // keep on-record (practice.chapter stays 1)
    practice.chapter = 1;
    practice.debugRun = this.debug;
    this.newGame(cp.rideSeed);
    this.rideId = cp.rideId;
    this.san = cp.san;
    this.sus = cp.sus;
    this.peak = cp.peak;
    this.interventions = cp.interventions;
    this.acc = { ...cp.acc };
    this.trials = cp.trials.map((tr) => ({ ...tr }));
    this.lastShownChapterIndex = cp.chapter - 1;
    evp.hasRecorder = true; // recorder already obtained by Act II/III
    this.startSegment(cp.segIdx);
    this.setHint(`Resumed Chapter ${cp.chapter === 2 ? 'II' : 'III'} from ${cp.stationLabel}.`, 4.0);
    this.notifyUI();
  }

  private executeScriptedEncounter(enc: ScriptedEncounterDef) {
    const reduced = settings.effectsReduced();
    if (enc.passengerMissable) {
      witnessPassengerMissable(enc.passengerMissable, { freePlay: this.freePlay });
    }
    this.emitVisualCue(enc.cue, 2.6, 'ambient');
    switch (enc.effect) {
      case 'outer_echo':
        audioEngine.distantGangwayRattle(-0.65, { x: -16, y: 1.5, z: -2.4 });
        break;
      case 'glass_hum':
        audioEngine.spatialTone(186, 1.3, 0.025, { x: 2.5, y: 1.4, z: -1.5 }, 0.35, 'sine');
        break;
      case 'mirror_pass':
        if (!reduced && !this.carBuilder.passingTrain.active) {
          this.carBuilder.passingTrain.start();
          audioEngine.passingTrain(PassingTrain.duration(this.speed || this.topSpeed));
        }
        break;
      case 'relay_chime':
        audioEngine.spatialTone(659, 0.55, 0.03, { x: -11.5, y: 2.1, z: -1.4 }, -0.6, 'triangle');
        break;
      case 'haven_fan':
        audioEngine.spatialTone(92, 1.4, 0.022, { x: 0, y: 2.4, z: -2.0 }, 0, 'sine');
        break;
      case 'unscheduled_groan':
        audioEngine.bulkheadKnock(0.45, { x: 11.2, y: 1.4, z: 0 });
        break;
      case 'blackout_footstep':
        if (!reduced) this.flickerOneTube();
        audioEngine.distantFootstep(-0.55, { x: -8.5, y: 0.2, z: 0 });
        break;
      case 'chorus_glance':
        for (const s of this.carBuilder.strangers) {
          s.twitchTimer = 0.6;
        }
        audioEngine.whisper(1.4);
        break;
      case 'metro_bleed':
        audioEngine.distantGangwayRattle(0.7, { x: 14, y: 1.6, z: -2.4 });
        break;
      case 'strap_sway':
        audioEngine.bulkheadKnock(-0.4, { x: -7.5, y: 2.0, z: 0.3 });
        break;
      case 'voicemail_cut':
        audioEngine.spatialTone(440, 0.32, 0.028, { x: 10.5, y: 1.5, z: 0.6 }, 0.5, 'sine');
        break;
      case 'trestle_parallel':
        audioEngine.distantGangwayRattle(0.0, { x: 0, y: 1.2, z: 3.4 });
        break;
    }
  }

  private planAnomalies(seg: SegmentDef) {
    this.active = [];
    this.usedTids = new Set();
    const times: number[] = [];
    const n = seg.anoms + (seg.forced ? seg.forced.length : 0);
    // Every slot is early enough to appear with time to spare before the cutoff (it waits until
    // you look away, so leave it a few seconds), instead of being dropped unseen.
    const latest = Math.max(6, this.lastChanceOf(seg) - 4);
    for (let i = 0; i < n; i++) {
      times.push(6 + this.random('anomalies') * (latest - 6));
    }
    times.sort((a, b) => a - b);

    let ti = 0;
    (seg.forced || []).forEach((f) => {
      const id =
        f === 'parent'
          ? this.random('anomalies') < 0.5 ? 'momface' : 'dadanswer'
          : f === 'crit'
          ? ['momface', 'dadanswer', 'empty'][Math.floor(this.random('anomalies') * 3)]
          : f;
      const anom = this.anomalyMgr.createAnomaly(id, times[ti++], !!this.hollow && !!seg.b);
      if (anom) {
        anom.tids.forEach((t) => this.usedTids.add(t));
        this.active.push(anom);
      }
    });

    const tier = tierOf(this.san);
    for (let i = 0; i < seg.anoms; i++) {
      // Never repeat an anomaly already planned for this stretch (e.g. Stop 10's forced parent
      // anomaly picked again from the three-anomaly Critical pool): one flag would count twice.
      // Re-rolling until it differed gave up after 7 tries, about 1 ride in 13,000.
      const id = this.anomalyMgr.pickPoolTier(tier, seg.stop, new Set(this.active.map((a) => a.id)));
      if (!id) continue;
      const anom = this.anomalyMgr.createAnomaly(id, times[ti++]);
      if (anom) {
        anom.tids.forEach((t) => this.usedTids.add(t));
        this.active.push(anom);
      }
    }
  }

  private scoreSegment(): StopLogRecord {
    const seg = this.seg!;
    const rec: StopLogRecord = {
      stop: seg.stop,
      b: !!seg.b,
      name: routeManager.getStopName(seg.stop),
      routeId: routeManager.routeId,
      t: Number(this.GT.toFixed(2)),
      anoms: [],
      fps: [],
      doors: null,
    };

    let dS = 0;
    let catches = 0;
    this.active.forEach((a) => {
      if (a.at === null) {
        a.revert();
        return;
      }
      // A photo that framed it after it appeared counts the same as a held flag.
      const byFlag = this.segFlags.some((f) => a.tids.includes(f.tid) && f.gt >= a.at!);
      const byPhoto = polaroidManager.photosCatching(this.segIdx, a.id, a.desc, a.at!).length > 0;
      const hit = byFlag || byPhoto;
      if (hit) {
        catches++;
        this.acc.correct++;
        dS += SAN.clock;
      } else {
        this.acc.miss++;
        dS += SAN.miss;
      }
      rec.anoms.push({ id: a.id, desc: a.desc, hit, via: hit ? (byFlag && byPhoto ? 'both' : byFlag ? 'flag' : 'photo') : undefined });
      a.revert();
    });

    const fps = this.segFlags.filter((f) => !this.active.some((a) => a.at !== null && a.tids.includes(f.tid) && f.gt >= a.at));
    this.acc.fp += fps.length;
    rec.fps = fps.map((f) => this.carBuilder.targetLabels[f.tid] || f.tid);
    dS += SAN.falsePos * Math.min(fps.length, 2);

    if (dS) this.addSanity(dS, `Stop ${seg.stop} anomalies`);
    if (!this.segSusGain && this.sus > 0) this.addSus(SUS.clean, 'Clean stop');

    // Haptic reward: one pulse per catch on this ride, at the same moment of every arrival,
    // so it reflects only how many you caught (never which flag, never the stop type).
    if (catches > 0) this.sched(HAPTIC_DELAY_S, () => haptics.catches(catches));

    this.active = [];
    this.usedTids = new Set();
    if (!this.restraint && !this.intervening) {
      this.carBuilder.strangers.forEach((s) => (s.g.visible = true));
    }

    this.stopLog.push(rec);
    if (!this.freePlay) {
      const stopLabel = `${seg.stop}${seg.b ? 'b' : ''}`;
      for (const a of rec.anoms) {
        this.rideCollector.addEvent({
          kind: 'anomaly',
          t: this.GT,
          stop: stopLabel,
          title: a.hit ? `Detected anomaly (${a.via === 'both' ? 'flag + photo' : a.via ?? 'flag'})` : 'Missed anomaly',
          detail: a.desc,
          tone: a.hit ? 'good' : 'bad',
        });
      }
      if (rec.fps.length > 0) {
        this.rideCollector.addEvent({
          kind: 'anomaly',
          t: this.GT,
          stop: stopLabel,
          title: `${rec.fps.length} false ${rec.fps.length === 1 ? 'flag' : 'flags'}`,
          detail: rec.fps.join(', '),
          tone: 'warn',
        });
      }
    }
    return rec;
  }

  public arrive() {
    const seg = this.seg!;
    this.phase = 'stop';
    this.updateLedSign();
    if (this.freePlay) {
      this.freePlayStopArrivedAt = this.GT;
      this.sched(0.35, () => audioEngine.chime());
      this.sched(0.9, () => this.setPA(`This is ${routeManager.getStopName(seg.stop)}.`, 3));
      this.sched(2.3, () => { this.doorTarget = 1; });
      this.sched(10, () => seg.final ? this.endGame() : this.departNext());
      this.notifyUI();
      return;
    }

    this.stopDwellElapsed = 0;
    this.passengerScheduler.onArriveStop(seg.stop);
    const rec = this.scoreSegment();

    if (seg.final) {
      this.startCutscene('arrival', () => this.presentFinalExitChoice());
      return;
    }

    if (seg.stop === 3 || seg.stop === 8) this.dadMapLookUntil = this.GT + 2.5;

    const tick = seg.type === 'false' ? seg.tick : null;
    rec.type = seg.type || 'real';
    rec.tick = tick;
    rec.mislead = !!seg._mislead;
    rec.bait = !!seg.bait;
    rec.paLie = !!seg.paLie;

    if (tick === 'flicker') this.flickerUntil = this.GT + 0.16;

    if (seg.paLie) {
      this.sched(0.2, () => this.setPA(seg.paLie!, 5.0));
    } else if (!seg.silent && seg.type !== 'false') {
      this.sched(0.9, () => this.setPA(`This is ${routeManager.getStopName(seg.stop)}.`, 3.0));
    }

    this.sched(0.35, () => {
      this.earlyArrivalCue.play(routeManager.routeId, seg.stop, (altered) => {
        const audible = audioEngine.chime(altered);
        this.emitVisualCue(
          altered ? '[Arrival chime: high → middle]' : '[Arrival chime: high → low]',
          2.2,
          'essential'
        );
        return audible || settings.get().visualAudioCues;
      });
    });
    const openAt = 0.35 + (tick === 'doors' ? 1.15 : 1.95);

    if (seg.bait) {
      this.sched(openAt - 0.05, () => this.say(0, 'This is us. Come on, get up.', 3.0));
    }

    this.sched(openAt, () => {
      this.doorTarget = 1;
    });
    this.sched(openAt + 0.9, () => this.presentDoorChoice(rec));
    this.notifyUI();
  }

  private presentDoorChoice(rec: StopLogRecord) {
    const t = tierOf(this.san);
    const win = (t >= 2 ? 4.0 : 5.0) + (this.isTouch ? 0.5 : 0);

    this.presentChoice({
      items: [
        { txt: 'Stay on', val: 'stay' },
        { txt: 'Step off', val: 'off' },
      ],
      window: this.hollow ? Infinity : win,
      glitch: [0, 0.05, 0.2, 0.35][t],
      onPick: (val) => {
        if (this.hollow && rec.b && val === 'stay') {
          this.hollow.challenge(rec, () => this.resolveDoors(rec, 'stay'));
        } else {
          this.resolveDoors(rec, val || 'stay');
        }
      },
    });
  }

  /**
   * The last choice at Court Sq: which way out. The labels never change and nothing says what's
   * open. The exit only decides which earned ending you walk into (see game/endings.ts).
   */
  private presentFinalExitChoice() {
    this.presentChoice({
      items: [
        { txt: 'Follow Mom and Dad to the escalators', val: 'escalators' },
        { txt: 'Follow the static down the side stairs', val: 'lower_level' },
        { txt: 'Push through the emergency door', val: 'surface_hatch' },
      ],
      window: 8.0,
      glitch: 0.1,
      onPick: (val) => this.resolveFinalExitChoice((val as ExitChoice) || 'escalators'),
    });
  }

  private resolveFinalExitChoice(choice: ExitChoice) {
    this.finalExitChoice = choice;
    const choiceLabel: Record<ExitChoice, string> = {
      escalators: 'Follow Mom and Dad to the escalators',
      lower_level: 'Follow the static down the side stairs',
      surface_hatch: 'Push through the emergency door',
    };
    if (!this.freePlay) {
      this.rideCollector.addDecision(
        {
          kind: 'exit',
          stop: '13',
          prompt: `Final exit at ${routeManager.getStopName(13)}`,
          choice: choiceLabel[choice],
          outcome: 'Committed to final exit path',
          t: this.GT,
        },
        { alsoTimeline: true, tone: 'neutral' }
      );
    }
    const line: Record<ExitChoice, string> = {
      escalators: '<em>You follow your parents toward the escalators.</em>',
      lower_level: '<em>You drift toward the side stairs. The hiss in your pocket gets louder.</em>',
      surface_hatch: '<em>You lean on the emergency bar. Somewhere above, the air is moving.</em>',
    };
    this.setSub(line[choice], 3.0);
    this.sched(3.6, () => this.endGame());
  }

  private resolveDoors(rec: StopLogRecord, choice: 'stay' | 'off') {
    const seg = this.seg!;
    rec.doors = choice;

    const stopLabel = `${seg.stop}${seg.b ? 'b' : ''}`;
    const stopName = routeManager.getStopName(seg.stop);
    const doorText = choice === 'stay' ? 'Stayed on' : 'Stepped off';
    let doorOutcome = '';

    if (rec.type === 'real') {
      rec.correct = choice === 'stay';
      doorOutcome = choice === 'stay' ? 'Remained aboard at real stop' : 'Stepped off early at real stop (+Suspicion, -Sanity)';
      if (choice === 'off') {
        this.addSus(SUS.falsePos, `Stepped off at ${stopName}, a real stop`, this.carBuilder.parents[0]);
        this.addSanity(SAN.falsePos, 'Stepped off at a real stop');
        this.say(0, 'Hey! Where are you going? Get back in here.', 3.0);
        this.sched(3.2, () => this.departNext());
      } else {
        this.departNext();
      }
    } else if (rec.type === 'haven') {
      rec.correct = choice === 'off';
      doorOutcome = choice === 'off' ? 'Stepped off into Safe Haven (+Sanity)' : 'Refused Safe Haven (+Suspicion)';
      if (choice === 'off') {
        this.executeSafeHaven();
      } else {
        this.addSus(SUS.refuseHaven, 'Refused to step off when your parents asked', this.carBuilder.parents[0]);
        this.say(0, 'You don\u2019t want to stretch your legs? \u2026Okay.', 3.0);
        this.sched(3.2, () => this.departNext());
      }
    } else {
      // False Stop
      rec.correct = choice === 'stay';
      doorOutcome =
        choice === 'stay'
          ? 'Avoided False Stop trap'
          : seg.forgiving
          ? 'Stepped toward False Stop; Mom pulled you back (+Suspicion)'
          : 'Stepped off into False Stop Trial';
      if (choice === 'stay') {
        this.departNext();
      } else if (seg.forgiving) {
        this.addSus(SUS.maskFail, 'Stepped off at a False Stop', this.carBuilder.parents[0]);
        this.setSub('<em>Mom grabs your sleeve.</em> <b>Mom:</b> Not this one, hon. The doors opened funny.', 3.8);
        this.sched(3.8, () => this.departNext());
      } else {
        this.startTrial();
      }
    }

    if (!this.freePlay) {
      this.rideCollector.addDecision({
        kind: 'doors',
        stop: stopLabel,
        prompt: `Doors at ${stopName}`,
        choice: doorText,
        outcome: doorOutcome,
        correct: rec.correct,
        t: this.GT,
      });
    }
  }

  // Public so engineTrial's exit can hand back to the ride (visibility only; no behavior change).
  public departNext() {
    if (this.phase === 'end') return;
    if (this.hollow && this.seg?.b) {
      const rec = this.stopLog[this.stopLog.length - 1];
      this.hollow.recap(rec, () => {
        this.hollow = null;
        this.departNext();
      });
      return;
    }
    if (this.hollow && this.seg?.type === 'haven') this.hollow.remember(evp.hasRecorder);
    this.setPA('Stand clear of the closing doors, please.', 3.0, { chime: false });
    const stop = this.seg?.stop;
    if (!this.freePlay && (stop === 3 || stop === 8) && !this.subHtml && this.currentCarIndex === 1) {
      this.say(1, fillRoute(`${13 - stop} more stops to {terminus}.`), 2.5);
    }
    audioEngine.chime();
    this.emitVisualCue('[Departure door chime]', 2.0, 'essential');
    this.sched(1.4, () => {
      this.doorTarget = 0;
    });
    let next = this.segIdx + 1;
    if (this.freePlay && SEGS[next]?.b) next++;
    this.sched(2.6, () => this.startSegment(next));
  }

  private executeSafeHaven() {
    this.phase = 'haven';
    audioEngine.setBedLevel(2.2, 0.4);
    this.sched(2.0, () => audioEngine.setBedLevel(0.18, 2.4));
    this.startCutscene('haven', () => {
      this.addSanity(SAN.haven, 'Safe Haven');
      if (!this.freePlay && !offRecord()) {
        saveCampaignCheckpoint({
          chapter: 2,
          segIdx: 5, // Stop 6b unscheduled approach into Act II
          routeId: routeManager.routeId,
          nightmare: this.nightmare,
          rideSeed: this.rideSeed,
          rideId: this.rideId,
          san: this.san,
          sus: this.sus,
          peak: this.peak,
          interventions: this.interventions,
          acc: { ...this.acc },
          trials: [...this.trials],
          stationLabel: routeManager.getStopName(6),
        });
      }
      const board = () => {
        this.setSub('<em>You get back on with them.</em>', 2.0);
        this.sched(1.0, () => {
          if (this.phase === 'end') return;
          this.phase = 'stop';
          this.departNext();
        });
      };
      if (this.hollow) this.hollow.haven(board);
      else board();
    });
  }

  /** Dad gives you his old microcassette recorder. */
  private giveRecorder(where: 'haven' | 'train') {
    return engineTools.giveRecorder(this, where);
  }

  /** Play a saved tape out loud. Playing another one, or the same one again, restarts. */
  public playTape(signalId: string) {
    return engineTools.playTape(this, signalId);
  }

  public stopTape() {
    return engineTools.stopTape(this);
  }

  /** Raise or lower the recorder. Raising lowers the camera; it can't come up during prompts. */
  public toggleRecorder(): boolean {
    return engineTools.toggleRecorder(this);
  }

  /** Mask lines already asked this ride (by text) and the last one asked; reset per ride. */
  public maskUsed = new Set<string>();
  public maskLast: string | null = null;

  /**
   * No-repeat pick (doc §7.4): a line isn't asked twice in a ride until every line in the
   * pool has been used; then that pool starts over, but never with the line just asked.
   */
  public pickMaskLine(pool: MaskDialogue[]): MaskDialogue {
    return engineMaskAndParents.pickMaskLine(this, pool);
  }

  public startMaskCheck() {
    return engineMaskAndParents.startMaskCheck(this);
  }

  private releaseParent(p: PersonObject) {
    return engineMaskAndParents.releaseParent(this, p);
  }

  private triggerConcernedIntervention() {
    return engineMaskAndParents.triggerConcernedIntervention(this);
  }

  public startRestraintMoment() {
    return engineMaskAndParents.startRestraintMoment(this);
  }

  private updateRestraint(dt: number) {
    return engineMaskAndParents.updateRestraint(this, dt);
  }

  private updateMusic(dt: number) {
    return engineAtmosphere.updateMusic(this, dt);
  }

  private endRestraint(ok: boolean, why: string) {
    return engineMaskAndParents.endRestraint(this, ok, why);
  }

  // False Stop Trial
  public startTrial() {
    return engineTrial.startTrial(this);
  }

  public beginTrial() {
    return engineTrial.beginTrial(this);
  }

  private newTrialRound() {
    return engineTrial.newTrialRound(this);
  }

  private trialCycle() {
    return engineTrial.trialCycle(this);
  }

  private updateTrial(dt: number) {
    return engineTrial.updateTrial(this, dt);
  }

  private onTrialPick(val: any) {
    return engineTrial.onTrialPick(this, val);
  }

  private exitTrial(clean: boolean) {
    return engineTrial.exitTrial(this, clean);
  }
  public presentChoice(options: {
    items: ChoiceItem[];
    window: number;
    glitch?: number;
    reshuffle?: boolean;
    onPick: (val: any, rt: number, pickedTxt?: string) => void;
  }) {
    this.activeEcho = null;
    evp.lower(); // you lower the recorder (or the camera) to answer
    polaroidManager.setViewfinder(false);
    this.choice = {
      items: options.items,
      window: options.window,
      left: options.window,
      glitch: options.glitch || 0,
      reshuffle: options.reshuffle || false,
      reshuffled: false,
      gT: 0,
      keyMap: options.items.map((_, i) => i),
      onPick: options.onPick,
    };
    this.notifyUI();
  }

  public pickChoiceIndex(i: number) {
    const C = this.choice;
    if (!C) return;
    this.choice = null;
    const rt = Number.isFinite(C.window) ? C.window - C.left : 0;
    const picked = i < 0 ? null : C.items[i];
    C.onPick(picked ? picked.val : null, rt, picked?.txt);
    this.notifyUI();
  }

  public endGame() {
    this.phase = 'end';
    this.cutscene = null;
    this.cutsceneOnEnd = null;
    this.activeEcho = null;
    this.echoInView = null;
    this.carBuilder.setEchoHighlight(null);
    this.carBuilder.passingTrain.stop();
    this.passAt = null;
    this.tubeFlickerAt = null;
    this.tubeFlicker = null;
    this.conductorAt = null;
    this.conductorFree = [];
    this.squealedThisBrake = false;
    evp.lower();
    // The report replaces the ride: put the camera down and close the evidence log, so neither
    // is left over (or covering) the report. Its prints and tapes are on the report itself.
    polaroidManager.setViewfinder(false);
    polaroidManager.setAlbum(false);
    this.stopTape();
    audioEngine.stopPaVoice();
    this.flagHeld = false;
    audioEngine.setMasterLevel(0.2, 0.8);
    audioEngine.setBedLevel(0.0001, 0.7);

    if (this.freePlay) {
      this.notifyUI();
      return;
    }

    this.sampleSanity();
    this.resolvedEnding = resolveEnding(endingSummary(this));
    recordEndingToArchive(this.resolvedEnding.id);

    // A practice run isn't added to the ride history (or anything else; see practice.ts).
    const runs = this.loadRuns();
    if (!offRecord()) runs.push({
      date: Date.now(),
      san: this.san,
      sanPct: this.getSanityScore(),
      peak: this.peak,
      acc: this.acc,
      trials: this.trials.length,
      endingId: this.resolvedEnding.id,
      nightmare: this.nightmare,
    });
    if (!offRecord()) this.saveRuns(runs);
    this.psychLog = recordRide(this.stopLog, Date.now(), routeManager.routeId);
    polaroidManager.develop(); // prints develop now, after scoring

    // Build dedicated Post-Ride Report from actual recorded Story Mode events and persist (bounded)
    const endRt = routeText();
    const endTxt = endingText(this.resolvedEnding);
    const completedAt = Date.now();
    this.rideCollector.addEvent({
      kind: 'ending',
      t: this.GT,
      stop: this.seg ? `${this.seg.stop}${this.seg.b ? 'b' : ''}` : '13',
      title: `Ending: ${this.resolvedEnding.title}`,
      detail: endTxt.summary,
      tone: this.resolvedEnding.id === 'eternal_commute' || this.resolvedEnding.id === 'exposed' || this.resolvedEnding.id === 'collapse' ? 'bad' : 'good',
    });
    const reportId = this.rideId || `ride_${completedAt}_${Math.round(this.GT * 10)}`;
    const storyRidePhotos = polaroidManager.photos.filter(
      (p) => p.source !== 'freeplay' && (!p.rideId || p.rideId === reportId)
    );
    const report = buildRideReport({
      id: reportId,
      completedAt,
      routeId: routeManager.routeId,
      routeName: routeManager.activeRoute.name,
      origin: endRt.origin,
      terminus: endRt.terminusSign,
      durationSec: this.GT,
      endingId: this.resolvedEnding.id,
      endingBadge: this.resolvedEnding.badge,
      endingTitle: this.resolvedEnding.title,
      endingSummary: endTxt.summary,
      nightmare: this.nightmare,
      filed: !offRecord(),
      startSanity: this.rideCollector.startSanity,
      finalSanity: this.san,
      sanityRetainedPct: this.getSanityScore(),
      finalBand: this.getBand(13),
      sanSamples: this.sanSamples,
      finalSuspicion: this.sus,
      peakSuspicion: this.peak,
      interventions: this.interventions,
      susLog: this.susLog,
      acc: { ...this.acc },
      stopLog: this.stopLog,
      restraintDone: this.restraintDone,
      restraintOK: this.restraintOK,
      restraintWhy: this.restraintWhy,
      trials: this.trials,
      polaroidsTaken: storyRidePhotos.length,
      polaroidsWithAnomaly: storyRidePhotos.filter((p) => p.hasAnomalyInFrustum).length,
      evpTapeTitles: evp.tapes.map((t) => t.title),
      echoes: this.rideEchoes.list(),
      decisions: this.rideCollector.decisions,
      events: this.rideCollector.events,
      notebook: {
        prints: buildNotebookPrintEntries(storyRidePhotos, reportId),
        tapes: buildNotebookTapeEntries(evp.tapes, routeManager.routeId),
      },
    });
    this.lastRideReport = report;
    saveRideReport(report);

    // Ride completed: clear any active mid-campaign checkpoint and stage 3D epilogue vignette
    if (!offRecord()) clearCampaignCheckpoint();
    this.endingVignette.start(this.resolvedEnding.id);

    // Career achievements evaluation (16 milestones)
    if (this.peak === 0) {
      unlockAchievement('iron_composure');
    }
    if (this.resolvedEnding.id !== 'civilian_extraction') {
      unlockAchievement('loop_breaker');
    }
    if (this.acc.correct > 0) {
      unlockAchievement('first_anomaly');
    }
    if (this.restraintDone && this.restraintOK) {
      unlockAchievement('restraint_iron');
    }
    if (this.nightmare) {
      unlockAchievement('nightmare_survivor');
    }
    if (this.acc.fp === 0) {
      unlockAchievement('zero_false_flags');
    }
    if (this.trials.length === 0) {
      unlockAchievement('no_traps');
    }
    if (countDiscoveredEchoes(loadEchoArchive()) >= ECHOES.length) {
      unlockAchievement('echo_collector');
    }
    if (getWitnessedPassengerCount() >= PASSENGER_IDS.length) {
      unlockAchievement('full_manifest');
    }
    // "Documented" as the Case Files count it (caught at least once), not merely seen.
    const archive = this.psychLog?.archive ?? {};
    const documentedCount = Object.values(archive).filter((rec) => entryState(rec) === 'documented').length;
    if (documentedCount >= 6) {
      unlockAchievement('master_archivist');
    }
    const routesSeen = new Set<string>();
    for (const rec of Object.values(archive)) {
      rec?.routes?.forEach((r) => routesSeen.add(r));
    }
    if (routesSeen.has('G') && routesSeen.has('L') && routesSeen.has('7')) {
      unlockAchievement('all_lines_rider');
    }
    const endingsArchive = loadEndingsArchive();
    if (ENDING_IDS.every((id) => !!endingsArchive[id])) {
      unlockAchievement('all_endings');
    }

    if (this.onReportReady) {
      this.onReportReady(runs);
    }
    this.notifyUI();
  }

  private loadRuns(): RunHistoryRecord[] {
    const raw = safeReadJson<RunHistoryRecord[]>('gtrain-runs', []);
    return Array.isArray(raw) ? raw : [];
  }

  private saveRuns(runs: RunHistoryRecord[]) {
    safeWriteJson('gtrain-runs', runs.slice(-50));
  }

  public update(dt: number) {
    if (this.cutsceneActive) {
      // While a cutscene plays, only its own clock advances; GT, scheduled queue, sanity,
      // suspicion, choice timer, and world motion all stand still.
      this.updateMusic(dt);
      const beat = this.cutscene!.currentBeat;
      const reduced = settings.effectsReduced();
      if (this.cutscene!.interactive) this.updateCutsceneDadLook(!!beat.dadChecksMap, reduced ? 1 : 1 - Math.exp(-5 * dt));
      if (reduced) {
        this.yaw = this.ty;
        this.pitch = this.tp;
        if (beat.shot.eye && this.phase !== 'trial') {
          this.eyePos.set(beat.shot.eye[0], beat.shot.eye[1], beat.shot.eye[2]);
        }
      } else {
        const k = 1 - Math.exp(-4.5 * dt);
        this.yaw += (this.ty - this.yaw) * k;
        this.pitch += (this.tp - this.pitch) * k;
        if (beat.shot.eye && this.phase !== 'trial') {
          this.eyePos.x += (beat.shot.eye[0] - this.eyePos.x) * k;
          this.eyePos.y += (beat.shot.eye[1] - this.eyePos.y) * k;
          this.eyePos.z += (beat.shot.eye[2] - this.eyePos.z) * k;
        }
      }

      if (this.phase === 'trial') {
        this.camera.position.copy(this.trialEyePos);
        if (this.camera.aspect < 1) this.camera.position.z = 3.3;
      } else {
        this.camera.position.copy(this.eyePos);
        this.doorOpen += (this.doorTarget - this.doorOpen) * (1 - Math.exp(-7 * dt));
        this.carBuilder.farLeaves.forEach((l) => {
          l.g.position.x = l.x0 + l.side * DOOR_SLIDE * this.doorOpen;
        });
        this.carBuilder.setAdjacentPlatformDoors(this.doorOpen);
      }
      this.camera.rotation.set(this.pitch, this.yaw, 0);
      this.camera.updateMatrixWorld();
      this.applyLighting();

      this.handleCutsceneAdvance(this.cutscene!.update(dt));
      return;
    }

    // A short cue can expire between HUD samples, including during stepped updates.
    const captionWasVisible = this.doorTickCaption;
    this.GT += dt;
    if (captionWasVisible && !this.doorTickCaption) this.notifyUI();
    this.runSched();
    this.updateMusic(dt);

    // Sanity tier drives visuals, audio, parent behaviour and the haven cue. Recompute it
    // every frame, and tell the UI when it changes so the tier color grading follows.
    if (this.phase !== 'menu' && this.phase !== 'end') {
      const tier = tierOf(this.san);
      if (tier !== this.tier) {
        const oldTier = this.tier;
        this.tier = tier;
        if (tier > oldTier) {
          audioEngine.tierTransitionWhisper(tier);
          if (this.momCheckIn === 'waiting' && (this.phase === 'ride' || this.phase === 'stop')) {
            this.momCheckIn = 'pending';
          }
        }
        this.notifyUI();
      }
      this.updateHeart(dt);
      this.updateBreath(dt);
    }

    if (this.phase === 'trial') {
      const k = 1 - Math.exp(-22 * dt);
      this.yaw += (this.ty - this.yaw) * k;
      this.pitch += (this.tp - this.pitch) * k;
      this.camera.rotation.set(this.pitch, this.yaw, this.camera.rotation.z);
      this.updateTrial(dt);
      this.applyLighting();
    } else if (this.phase === 'end' && !this.freePlay) {
      this.endingVignette.update(
        dt,
        this.camera,
        this.scene,
        this.carBuilder.carLights,
        settings.effectsReduced()
      );
      this.carBuilder.updateLightPool(this.camera.position, dt);
    } else if (this.phase !== 'haven' && this.phase !== 'menu') {
      this.updateCar(dt);
    } else if (this.phase === 'menu') {
      this.updateMenuIdle(dt);
    }

    this.updateChoiceTimer(dt);
    if (this.tutorial && this.phase === 'intro') {
      this.updateFlag(dt);
      this.tutorial.update(dt);
    }

    // Subtitle expiry
    if (this.subUntil && this.GT > this.subUntil) {
      this.subHtml = '';
      this.subUntil = 0;
    }
    if (this.paUntil && this.GT > this.paUntil) {
      this.paText = '';
      this.paUntil = 0;
    }
    if (this.chapterRollsign && this.GT > this.chapterRollsign.until) {
      this.chapterRollsign = null;
      this.notifyUI();
    }
    if (
      this.momCheckIn === 'pending' && this.phase === 'ride' && this.currentCarIndex === 1 &&
      !this.carBuilder.parents[0].frozen && !evp.raised && !this.tapePlaying && !this.conductorBusy()
    ) {
      this.momCheckIn = 'said';
      this.say(0, 'You okay, hon?', 2.5);
    }
  }

  /**
   * Heart rate follows the sanity tier, easing over a few seconds rather than jumping, and turns
   * irregular at low sanity. At Critical each beat is also heard (the thump stays in sync with
   * the HUD trace because both come from this clock).
   */
  private updateHeart(dt: number) {
    return engineVitals.updateHeart(this, dt);
  }

  /**
   * Anxious breathing: during rides at Medium sanity and below, the view narrows slightly on each
   * inhale. Rate and depth follow the tier, and each flag you've placed this ride deepens it.
   * Everything eases, so it fades in over a few seconds and settles back out at each station.
   */
  private updateBreath(dt: number) {
    return engineVitals.updateBreath(this, dt);
  }

  /** FOV change in degrees (at the 68° base) for this frame: 0 at rest, negative on the inhale. */
  public breathFovOffset(): number {
    return engineVitals.breathFovOffset(this);
  }

  /**
   * Background intercom: a garbled announcement every 28–55 s of riding, pitched and paced by
   * the sanity tier. It waits for a quiet moment (no real PA, dialogue, prompt, restraint or
   * intervention) and never starts near braking, so it can't mask the arrival chime or doors.
   */
  private updateIntercom(dt: number, seg: SegmentDef) {
    return engineVitals.updateIntercom(this, dt, seg);
  }

  /**
   * Start a screen glitch. Real (anomaly) and decoy glitches draw from the same per-tier ranges,
   * so strength and length never reveal which one it was. No glitches at High or Medium; a
   * Critical anomaly appearing above Low still uses the Low ranges.
   */
  public triggerGlitch(reason: 'anomaly' | 'decoy') {
    return engineVitals.triggerGlitch(this, reason);
  }

  /** Current glitch strength 0..1: fast attack, eased decay. 0 when idle or paused. */
  public glitchAmount(): number {
    return engineVitals.glitchAmount(this);
  }

  /**
   * Screen-shake triggered by the subway train's physical motion, with intensity
   * linked to the ride phase (acceleration jolt, cruising rail clatter, braking shudder)
   * and scaled by the current sanity tier.
   */
  public getScreenShake(): { x: number; y: number; rot: number; intensity: number } {
    return this.screenShake;
  }

  /** Decoy glitches at Low and Critical, at random during rides. */
  private updateGlitchDecoys(dt: number) {
    return engineVitals.updateGlitchDecoys(this, dt);
  }

  private updateChoiceTimer(dt: number) {
    const C = this.choice;
    if (!C) return;
    C.left -= dt;
    if (isFinite(C.window) && C.left <= 0) {
      this.pickChoiceIndex(-1);
      return;
    }

    if (C.glitch > 0) {
      C.gT -= dt;
      if (C.gT <= 0) {
        C.gT = 0.18;
        if (this.random('cosmetic') < C.glitch * 0.4) {
          // Trigger dynamic glitch re-render in UI
          this.notifyUI();
        }
      }
    }
  }

  private updateMenuIdle(dt: number) {
    this.idleTime += dt;
    this.camera.position.copy(this.eyePos);
    this.camera.rotation.set(-0.05 + Math.sin(this.idleTime * 0.13) * 0.03, Math.sin(this.idleTime * 0.09) * 0.35, 0);
    this.updateParents(dt, false);
    this.applyLighting();
    this.placeWorld(0, 0);
  }

  private updateCar(dt: number) {
    const seg = this.seg;
    let speed = 0;
    let pos = this.odo;

    if (this.phase === 'ride' && seg) {
      if ((this.freePlay && this.freePlayCruiseHold && this.ts >= TA) || (this.easDirector.isActive() && this.ts >= TA)) {
        speed = this.topSpeed * (this.easDirector.isActive() ? this.easSpeedScale : 1);
        const drift = speed * dt;
        this.odo += drift;
        this.carBuilder.stA.baseX += drift;
        this.carBuilder.stB.baseX += drift;
        if (Number.isFinite(this.trestleExitAt)) this.trestleExitAt += drift;
        if (this.trestleEnterAt !== null) this.trestleEnterAt += drift;
        pos = this.odo + this.segPos(seg, this.ts);
      } else {
        this.ts += dt;
        speed = this.segVel(seg, this.ts);
        pos = this.odo + this.segPos(seg, this.ts);
      }
    } else if (seg && this.phase !== 'intro') {
      pos = this.odo + this.segDist(seg);
    }

    this.speed = speed;
    const sf = speed / this.topSpeed;

    const train = this.carBuilder.passingTrain;
    if (this.phase === 'ride' && this.passAt !== null && this.ts >= this.passAt) {
      this.passAt = null;
      if (!settings.effectsReduced()) {
        train.start();
        audioEngine.passingTrain(PassingTrain.duration(speed));
        this.emitVisualCue('[Express train roaring past window]', 2.8);
      }
    }
    train.update(dt, speed, !this.trestleShow);

    // Third-rail gap: one tube flickers (planAtmosphere). Reduced can be switched on mid-ride.
    if (this.phase === 'ride' && this.tubeFlickerAt !== null && this.ts >= this.tubeFlickerAt) {
      this.tubeFlickerAt = null;
      if (!settings.effectsReduced()) this.flickerOneTube();
    }
    if (this.tubeFlicker && this.GT >= this.tubeFlicker.until) this.tubeFlicker = null;

    // In-transit garbled conductor PA (planAtmosphere). If something is talking, wait for a
    // quiet moment that's still in a free slot; give up if none is left.
    if (this.phase === 'ride' && this.conductorAt !== null && this.ts >= this.conductorAt) {
      if (!this.conductorBusy()) {
        this.conductorAt = null;
        this.playConductor();
      } else {
        const next = this.ts + 0.5;
        const slot = this.conductorFree.find(([, e]) => e >= next);
        this.conductorAt = slot ? Math.max(next, slot[0]) : null;
      }
    }

    // Train motion & screen shake calculation linked to ride phase and sanity tier
    const isRide = this.phase === 'ride' && !!seg;
    const L = seg ? this.segLen(seg) : 37;

    let phaseShakeMult = 0;
    let accelJolt = 0;
    let brakeJolt = 0;

    if (isRide && sf > 0.001) {
      if (this.ts < TA) {
        // 1. Acceleration phase: high torque inertial pull back and motor hum build-up
        const u = Math.min(1, Math.max(0, this.ts / TA));
        accelJolt = Math.sin(u * Math.PI);
        phaseShakeMult = 0.85 + 0.35 * accelJolt;
      } else if (this.ts < L - TD) {
        // 2. Cruising phase: sustained 45 mph through liminal tunnels, rail rumble
        phaseShakeMult = 1.0;
      } else {
        // 3. Deceleration / braking phase: wheel friction chatter, pitch dip, grinding steel
        const u = Math.min(1, Math.max(0, (this.ts - (L - TD)) / TD));
        brakeJolt = Math.sin(u * Math.PI);
        phaseShakeMult = 1.15 + 0.85 * brakeJolt;

        if (!this.squealedThisBrake && this.ts >= L - TD + 0.5 && speed > 2.5) {
          this.squealedThisBrake = true;
          audioEngine.wheelFlangeSqueal(2.2, 0.08);
          this.emitVisualCue('[Brakes squealing on steel rail]', 2.4);
        }
      }

      // Track joint clatter ("clack-clack" over rail seams every ~1.2s at speed)
      this.railClackT -= dt * (speed / 13);
      if (this.railClackT <= 0) {
        this.railImpulse = 1.0;
        this.railClackT = 1.0 + this.random('cosmetic') * 0.6;
      }
    } else {
      phaseShakeMult = 0;
      this.railImpulse = 0;
    }

    this.railImpulse *= Math.exp(-9 * dt);

    // Sanity tier scaling:
    // Tier 0 (High): Grounded, realistic MTA subway ride
    // Tier 1 (Medium): Sharper track vibration and tension
    // Tier 2 (Low): Unsettling rail twitches, erratic chassis jitter
    // Tier 3 (Critical): Violent liminal shuddering, nightmare rail resonance
    let tierMult = 1.0;
    if (this.tier === 1) tierMult = 1.45;
    else if (this.tier === 2) tierMult = 2.15;
    else if (this.tier === 3) tierMult = 3.25;

    // Independent camera shake & head-bob scales (both forced to 0 when Screen effects is Reduced).
    const reduced = settings.effectsReduced();
    const shakeScale = settings.effectiveShakeScale();
    const bobScale = settings.effectiveBobScale();
    const motionScale = shakeScale;
    const gentleBobY = (Math.sin(this.GT * 9.3) * 0.0035 + Math.sin(this.GT * 1.7) * 0.004) * sf * bobScale;
    const gentleRoll = Math.sin(this.GT * 0.9) * 0.006 * sf * bobScale;

    // Vibration component synthesis
    const railBounce = Math.sin(this.GT * 14.5) * 0.0032 * sf;
    const trackClatter = Math.sin(this.GT * 27.8) * 0.002 * sf;
    const brakeChatter = Math.sin(this.GT * 34.0) * 0.0035 * brakeJolt * sf;
    const jointBump = this.railImpulse * 0.006 * sf;
    const bogieSway = Math.sin(this.GT * 1.7) * 0.006 * sf;
    const lateralBuzz = Math.sin(this.GT * 21.3) * 0.0022 * sf;

    // High tier liminal distortions
    const sanityTremorX = this.tier >= 2 ? Math.sin(this.GT * 39.5) * 0.0028 * (this.tier - 1) * sf : 0;
    const sanityTremorY = this.tier >= 2 ? Math.sin(this.GT * 47.1) * 0.0032 * (this.tier - 1) * sf : 0;
    const sanityTremorRot = this.tier >= 2 ? Math.sin(this.GT * 18.4) * 0.004 * (this.tier - 1) * sf : 0;

    const totalShakeY = (railBounce + trackClatter + brakeChatter + jointBump + sanityTremorY) * phaseShakeMult * tierMult * motionScale;
    const totalShakeX = (bogieSway + lateralBuzz + sanityTremorX) * phaseShakeMult * tierMult * motionScale;
    const totalShakeZ = (accelJolt * -0.003 + brakeJolt * 0.005) * sf * motionScale;

    const pitchJerk = (accelJolt * 0.004 - brakeJolt * 0.008 + jointBump * 0.5) * sf * motionScale;
    const rollSway = (Math.sin(this.GT * 0.9) * 0.007 * sf + sanityTremorRot) * phaseShakeMult * tierMult * motionScale;
    const yawTwitch = (this.tier === 3 ? Math.sin(this.GT * 31.0) * 0.003 * sf : 0) * motionScale;

    // Update 2D screen shake (in pixels and degrees for viewport transform)
    if (isRide && sf > 0.01 && motionScale > 0.001) {
      const pxX = (totalShakeX * 420 + Math.sin(this.GT * 23.4) * 1.5 * sf * tierMult) * motionScale;
      const pxY = (totalShakeY * 540 + Math.sin(this.GT * 18.2) * 2.0 * sf * tierMult) * motionScale;
      const degRot = (rollSway * 18 + (this.tier >= 2 ? Math.sin(this.GT * 12.0) * 0.4 * sf : 0)) * motionScale;
      const rawIntensity = Math.min(1, Math.max(0, sf * (0.35 + 0.18 * this.tier + 0.25 * brakeJolt))) * motionScale;

      const sk = 1 - Math.exp(-24 * dt);
      this.screenShake.x += (pxX - this.screenShake.x) * sk;
      this.screenShake.y += (pxY - this.screenShake.y) * sk;
      this.screenShake.rot += (degRot - this.screenShake.rot) * sk;
      this.screenShake.intensity += (rawIntensity - this.screenShake.intensity) * sk;
    } else {
      const sk = 1 - Math.exp(-12 * dt);
      this.screenShake.x += (0 - this.screenShake.x) * sk;
      this.screenShake.y += (0 - this.screenShake.y) * sk;
      this.screenShake.rot += (0 - this.screenShake.rot) * sk;
      this.screenShake.intensity += (0 - this.screenShake.intensity) * sk;
    }

    // Camera look interpolation
    const k = 1 - Math.exp(-22 * dt);
    this.yaw += (this.ty - this.yaw) * k;
    this.pitch += (this.tp - this.pitch) * k;

    // Player movement kinematics (WASD / Arrows) across connected cars & gangways
    if (this.phase === 'ride' || this.phase === 'stop' || this.phase === 'haven' || this.phase === 'intro') {
      if (settings.get().smoothWalking) {
        // Friction plus a push toward the input: settles at exactly the input (full speed).
        const WALK_FRICTION = 10;
        const walkAlpha = Math.min(1, WALK_FRICTION * dt);
        this.walkVelFwd += (this.moveFwd - this.walkVelFwd) * walkAlpha;
        this.walkVelRight += (this.moveRight - this.walkVelRight) * walkAlpha;
        if (this.moveFwd === 0 && Math.abs(this.walkVelFwd) < 0.002) this.walkVelFwd = 0;
        if (this.moveRight === 0 && Math.abs(this.walkVelRight) < 0.002) this.walkVelRight = 0;
      } else {
        this.walkVelFwd = this.moveFwd;
        this.walkVelRight = this.moveRight;
      }
      const vF = this.walkVelFwd;
      const vR = this.walkVelRight;
      if ((vF !== 0 || vR !== 0) && (this.standingEyeHeight === null || !this.handsBusy)) {
        this.standUp();
        const cosY = Math.cos(this.yaw);
        const sinY = Math.sin(this.yaw);
        const fwdX = -sinY;
        const fwdZ = -cosY;
        const rgtX = cosY;
        const rgtZ = -sinY;

        const moveSpeed = 2.4;
        const dx = (fwdX * vF + rgtX * vR) * moveSpeed * dt;
        const dz = (fwdZ * vF + rgtZ * vR) * moveSpeed * dt;

        let nextX = this.eyePos.x + dx;
        let nextZ = this.eyePos.z + dz;

        const carEnd = SubwayCarBuilder.CAR_B_END;
        const walkLimit = 28 + SubwayCarBuilder.ADJACENT_SHIFT;
        const doorClearance = 0.32;
        const frontDoorClosed = this.carBuilder.gangwayDoors.frontAngle < 0.45;
        const rearDoorClosed = Math.abs(this.carBuilder.gangwayDoors.rearAngle) < 0.45;

        if (frontDoorClosed && this.eyePos.x >= -carEnd) nextX = Math.max(-carEnd + doorClearance, nextX);
        if (frontDoorClosed && this.eyePos.x < -carEnd) nextX = Math.min(-carEnd - doorClearance, nextX);
        if (rearDoorClosed && this.eyePos.x <= carEnd) nextX = Math.min(carEnd - doorClearance, nextX);
        if (rearDoorClosed && this.eyePos.x > carEnd) nextX = Math.max(carEnd + doorClearance, nextX);

        const aisleHalfWidth = (x: number) => {
          const distance = Math.abs(x);
          return distance > carEnd - 0.15 && distance < carEnd + 1.65 ? 0.36 : 0.68;
        };
        nextX = Math.max(-walkLimit, Math.min(walkLimit, nextX));
        const maxZ = aisleHalfWidth(nextX);
        nextZ = Math.max(-maxZ, Math.min(maxZ, nextZ));

        const kept = pushOutOfCircles(nextX, nextZ, this.standingKeepOut(), this.eyePos.x, this.eyePos.z);
        nextX = Math.max(-walkLimit, Math.min(walkLimit, kept.x));
        const keptMaxZ = aisleHalfWidth(nextX);
        nextZ = Math.max(-keptMaxZ, Math.min(keptMaxZ, kept.z));

        const prevX = this.eyePos.x;
        const prevZ = this.eyePos.z;
        this.eyePos.x = nextX;
        this.eyePos.z = nextZ;

        // Displacement-gated, surface-aware footsteps (no steps when blocked against a door/wall/passenger)
        const moved = Math.hypot(nextX - prevX, nextZ - prevZ);
        const cadence = advanceStepCadence(moved, this.stepAccum);
        this.stepAccum = cadence.nextAccum;
        if (cadence.triggered) {
          audioEngine.step(floorSurfaceAt(nextX, carEnd));
        }
      }

      // Check gangway door proximity
      const end = SubwayCarBuilder.CAR_B_END;
      if (this.eyePos.x < -(end - 1.4) && this.eyePos.x > -(end + 1.5)) {
        this.nearGangwayDoor = 'front';
      } else if (this.eyePos.x > end - 1.4 && this.eyePos.x < end + 1.5) {
        this.nearGangwayDoor = 'rear';
      } else {
        this.nearGangwayDoor = null;
      }

      // Current car index. The split is the middle of the gangway.
      if (this.eyePos.x < -(end + 0.75)) {
        this.currentCarIndex = 0; // Car A
      } else if (this.eyePos.x > end + 0.75) {
        this.currentCarIndex = 2; // Car C
      } else {
        this.currentCarIndex = 1; // Car B (Mid)
      }

      this.isCrossingGangway = (this.eyePos.x >= -(end + 1.7) && this.eyePos.x <= -(end - 0.2)) || (this.eyePos.x >= end - 0.2 && this.eyePos.x <= end + 1.7);
      const roar = computeGangwayRoar({
        isCrossing: this.isCrossingGangway,
        nearDoor: this.nearGangwayDoor,
        frontDoorOpen: this.carBuilder.gangwayDoors.frontAngle > 0.3,
        rearDoorOpen: Math.abs(this.carBuilder.gangwayDoors.rearAngle) > 0.3,
        speedRatio: this.speed / Math.max(1, this.topSpeed),
      });
      audioEngine.setCarEnclosure(this.currentCarIndex, this.isCrossingGangway);
      audioEngine.gangwayWind(roar);
    }

    // Smooth render-only seating transition (automatically instant under Reduced Screen Effects)
    dampSeatEase(this.seatEaseOffset, dt, settings.effectsReduced());

    // Train physical bounce, motion shake, and breathing
    const breathe = !reduced && this.tier >= 2 ? Math.sin(this.GT * 0.5) * 0.01 * (this.tier - 1) * bobScale : 0;
    const windSway =
      this.trestleOutside > 0 && !reduced
        ? (Math.sin(this.GT * 1.8) * 0.016 * this.trestleOutside + Math.cos(this.GT * 2.7) * 0.012 * this.trestleOutside) * bobScale
        : 0;
    this.camera.position.set(
      this.eyePos.x + this.seatEaseOffset.x + totalShakeX + windSway * 0.15,
      this.eyePos.y + this.seatEaseOffset.y + totalShakeY + gentleBobY,
      this.eyePos.z + this.seatEaseOffset.z + totalShakeZ
    );
    this.camera.rotation.set(
      this.pitch + pitchJerk,
      this.yaw + yawTwitch,
      rollSway + gentleRoll + breathe + windSway
    );
    this.camera.updateMatrixWorld();

    this.camera.getWorldDirection(this.dirVec);

    // Head-snap detection
    if (this.prevDir && dt > 0) {
      const da = this.dirVec.angleTo(this.prevDir);
      const a = da / dt;
      this.angVel = this.angVel * 0.55 + a * 0.45;
      if (this.angVel > this.snapThresh * 0.4) {
        this.snapArc += da;
        this.snapPeak = Math.max(this.snapPeak, this.angVel);
      } else {
        this.snapArc = 0;
        this.snapPeak = 0;
      }
    }
    this.prevDir = (this.prevDir || new THREE.Vector3()).copy(this.dirVec);

    // Center gaze raycasting (with optional accessibility aim assistance).
    // Echoes are strictly non-scorable and must never block or hijack live anomaly targets.
    const isLiveAnomalyTid = (candidate: string | null | undefined): boolean =>
      Boolean(candidate) && this.active.some((a) => a.at !== null && a.tids.includes(candidate!));

    const activeTargets = this.carBuilder.getActiveTargets();
    this.raycaster.setFromCamera(this.centerVec, this.camera);
    const hits = this.raycaster.intersectObjects(activeTargets, false);
    let hit = hits[0];
    let tid = hit && hit.distance < 14 ? (hit.object.userData.tid as string) : null;

    if (isEchoTid(tid)) {
      const behindLiveAnom = hits.find(
        (h) => h.distance < 14 && isLiveAnomalyTid(h.object.userData.tid as string | undefined)
      );
      if (behindLiveAnom) {
        hit = behindLiveAnom;
        tid = behindLiveAnom.object.userData.tid as string;
      }
    }

    if (settings.get().aimAssist && !tid) {
      const offsets: ReadonlyArray<readonly [number, number]> = [
        [0, -0.045],
        [0, 0.045],
        [-0.045, 0],
        [0.045, 0],
      ];
      const probe = new THREE.Vector2();
      let fallbackHit: THREE.Intersection | undefined;
      let fallbackTid: string | null = null;
      for (const [ox, oy] of offsets) {
        probe.set(ox, oy);
        this.raycaster.setFromCamera(probe, this.camera);
        const altHits = this.raycaster.intersectObjects(activeTargets, false);
        const liveAlt = altHits.find(
          (h) => h.distance < 14 && isLiveAnomalyTid(h.object.userData.tid as string | undefined)
        );
        if (liveAlt) {
          hit = liveAlt;
          tid = liveAlt.object.userData.tid as string;
          break;
        }
        const alt = altHits[0];
        if (!alt || alt.distance >= 14) continue;
        const altTid = alt.object.userData.tid as string | undefined;
        if (!altTid) continue;
        if (!fallbackHit) {
          if (!isEchoTid(altTid) || alt.distance <= ECHO_INTERACT_DIST) {
            fallbackHit = alt;
            fallbackTid = altTid;
          }
        }
      }
      if (!tid && fallbackHit && fallbackTid) {
        hit = fallbackHit;
        tid = fallbackTid;
      }
      // Restore center ray for seat lookup
      this.raycaster.setFromCamera(this.centerVec, this.camera);
    }

    const previousSeat = this.seatInView;
    const seatBlocker = hits.find(({ object }) => {
      const oTid = object.userData.tid as string | undefined;
      if (isEchoTid(oTid)) return false;
      if (this.freePlay && oTid === this.carBuilder.extraPerson.tid) return false;
      return true;
    });
    this.seatInView = this.findSeatInView(seatBlocker?.distance ?? Infinity);

    // Optional Echo under reticle within comfortable inspection distance
    const previousEchoId = this.echoInView?.id ?? null;
    const canInspectEcho =
      !this.handsBusy &&
      !this.tutorial &&
      !polaroidManager.isViewfinderOpen &&
      (this.phase === 'ride' || this.phase === 'stop' || this.phase === 'intro');
    const gazedEchoId = canInspectEcho && hit && hit.distance <= ECHO_INTERACT_DIST ? echoIdFromTid(tid) : null;
    this.echoInView = gazedEchoId ? ECHO_BY_ID[gazedEchoId] : null;
    this.carBuilder.setEchoHighlight(this.echoInView ? echoTidOf(this.echoInView.id) : null);

    if (!!previousSeat !== !!this.seatInView || previousEchoId !== (this.echoInView?.id ?? null)) {
      this.notifyUI();
    }

    if (tid === this.gazeTid) {
      this.dwell += dt;
    } else {
      this.gazeTid = tid;
      this.dwell = 0;
      this.dwellReacted = false;
    }

    // Car life's head habits come off before the gaze code sets the heads, and go back on after.
    const everyone = this.carBuilder.getAllPassengers();
    carLife.stripHeads(everyone);
    this.updateParents(dt, this.phase === 'ride' || this.phase === 'stop');
    this.updateStrangers();

    this.carBuilder.updateDoors(dt);
    passengerBehavior.updatePassengers(
      this.carBuilder.getAllPassengers(),
      this.camera.position,
      this.dirVec,
      this.tier,
      this.active.some((a) => a.at !== null),
      this.GT,
      dt,
      // The parents' heads and yaw/pitch belong to updateParents and the watching check.
      this.carBuilder.parents,
      () => this.random('passengers')
    );
    const approachingStation =
      this.phase === 'ride' && !!seg && this.ts >= this.segLen(seg) - TD && this.speed > 0.3;
    const easFrozen =
      this.easDirector.phase === 'phase1_interruption' ||
      this.easDirector.phase === 'phase2_broadcast' ||
      this.easDirector.phase === 'phase3_contradiction';
    carLife.update(everyone, {
      dt: easFrozen ? 0 : dt,
      gt: this.GT,
      speed: this.speed,
      topSpeed: this.topSpeed,
      reduced: settings.effectsReduced(),
      approachingStation,
      ...this.lifeRoles(),
    });

    // Isolated atmospheric horror encounters in Cars A & C + subtle global observational cues (Story Mode ride only)
    const nearArrival = !!this.seg && this.ts > this.segLen(this.seg) - TD - 8;
    const hasManifestedAnomaly = this.active.some((a) => a.at !== null);
    const allowGlobalCues =
      !this.choice &&
      !this.restraint &&
      !this.intervening &&
      !hasManifestedAnomaly &&
      this.GT > this.intercomUntil + 2;
    this.ambientHorror.update(
      {
        dt,
        gt: this.GT,
        phase: this.phase,
        freePlay: this.freePlay,
        tutorialActive: !!this.tutorial,
        cutsceneActive: this.cutsceneActive,
        paused: this.paused,
        currentCarIndex: this.currentCarIndex,
        eyeX: this.eyePos.x,
        tier: this.tier,
        chapter: chapterForStop(this.bandStop).index,
        reducedEffects: settings.effectsReduced(),
        nearArrival,
        allowGlobalCues,
        allowInFreePlay: this.freePlay && this.freePlayCtrl.ambientHorrorEnabled,
        carATubeIndices: this.carATubeIndices,
        carCTubeIndices: this.carCTubeIndices,
      },
      this.ambientCallbacks,
    );

    // Synchronize 3D Web Audio listener to the player camera pose
    audioEngine.updateListener(
      this.camera.position.x,
      this.camera.position.y,
      this.camera.position.z,
      this.yaw,
      this.pitch
    );

    // Recurring passenger observation tracking (Passenger Dossier)
    if (this.phase === 'ride' || this.phase === 'stop') {
      const pid = passengerIdForTid(this.gazeTid);
      if (pid && !this.observedPassengersThisRide.has(pid)) {
        this.observedPassengersThisRide.add(pid);
        const obs = observePassenger(pid, { freePlay: this.freePlay });
        if (obs.totalDiscovered >= PASSENGER_IDS.length) {
          unlockAchievement('full_manifest');
        }
      }
    }

    // Dynamic station dwell boarding/alighting motion for scheduled adjacent/crowd riders
    if (this.phase === 'stop' && this.doorOpen > 0.2) {
      this.stopDwellElapsed += dt;
      const emptyCarActive = this.active.some((a) => a.id === 'empty' && a.at !== null);
      this.passengerScheduler.updateDwell(
        dt,
        Math.min(1, this.stopDwellElapsed / 4.2),
        [...this.carBuilder.crowd, ...this.carBuilder.carAPassengers, ...this.carBuilder.carCPassengers],
        { freePlay: this.freePlay, emptyCarActive }
      );
    }

    // Scripted Encounter Director (12 GDD atmospheric beats with >= 8s braking clearance)
    if (this.phase === 'ride' && seg && !this.freePlay && !this.tutorial && !this.cutsceneActive) {
      const timeUntilBraking = this.segLen(seg) - TD - this.ts;
      this.encounterDirector.update(this.ts, {
        reducedEffects: settings.effectsReduced(),
        timeUntilBraking,
        onTrigger: (enc) => this.executeScriptedEncounter(enc),
      });
    }

    const watcher = this.carBuilder.parents.find((p) => p.facing);

    // Visible reactions check
    this.snapCd -= dt;
    if (this.phase === 'ride' || this.phase === 'stop') {
      if (this.snapPeak > this.snapThresh && this.snapArc >= this.snapArcMin && watcher && this.snapCd <= 0) {
        this.addSus(SUS.visible, `Snapped your head around while ${watcher.label} was watching`, watcher);
        this.snapCd = 2.5;
      }
      const real = this.active.find((a) => a.at !== null && a.tids.includes(this.gazeTid || ''));
      if (real && this.dwell > CFG.dwellReact && watcher && !this.dwellReacted) {
        this.addSus(SUS.visible, `Stared at something wrong while ${watcher.label} was watching`, watcher);
        this.dwellReacted = true;
      }
    }

    // EVP recorder: broadcasts only come through while riding. Holding it up where a parent can
    // see is a visible reaction (charged once per raise).
    if (evp.raised && watcher && !evp.watchedCharged && (this.phase === 'ride' || this.phase === 'stop')) {
      this.addSus(SUS.visible, `Held up a tape recorder while ${watcher.label} was watching`, watcher);
      evp.watchedCharged = true;
    }
    // A tape playing out loud during the ride is a visible reaction if a parent is watching.
    if (this.tapePlaying?.inRide && !this.tapePlaying.charged && watcher && (this.phase === 'ride' || this.phase === 'stop')) {
      this.addSus(SUS.visible, `Played a tape out loud while ${watcher.label} was watching`, watcher);
      this.tapePlaying.charged = true;
    }
    // Emergency Alert System (EAS) Director — 4-phase Civil Emergency & Free Play variants
    if (seg && this.phase === 'ride' && !this.cutsceneActive && !this.tutorial) {
      const eas = this.easDirector.update(dt, {
        segStop: seg.stop,
        segElapsed: this.ts,
        inCruise: this.ts >= TA && this.ts < this.segLen(seg) - TD - 6,
        carIndex: this.currentCarIndex,
        playerSeated: this.standingEyeHeight !== null,
        flashingAllowed: settings.effectiveEasFlashing(),
        freePlay: this.freePlay,
      });
      this.easSpeedScale = eas.speedScale;
      this.easBlackoutAmount = eas.blackoutAmount;

      const capKey = eas.caption ? `${eas.caption.phase}:${eas.caption.body}` : '';
      if (capKey !== this.easLastCaptionKey) {
        this.easLastCaptionKey = capKey;
        this.notifyUI();
      }

      if (eas.phoneBurstIndex >= 0) {
        const riders = everyone.filter((p) => p.g.visible);
        const rider = riders.length ? riders[eas.phoneBurstIndex % riders.length] : null;
        if (rider) {
          rider.g.getWorldPosition(this.tmpVec1);
          const pan = Math.max(-1, Math.min(1, (this.tmpVec1.x - this.camera.position.x) / 8));
          audioEngine.easPhoneAlert(
            { x: this.tmpVec1.x, y: 1.0, z: this.tmpVec1.z },
            pan,
            (eas.phoneBurstIndex - 2.5) * 0.28
          );
        } else {
          audioEngine.easPhoneAlert(undefined, (eas.phoneBurstIndex - 2.5) * 0.32, (eas.phoneBurstIndex - 2.5) * 0.25);
        }
        if (eas.phoneBurstIndex === 0) {
          this.emitVisualCue('[Emergency alerts buzzing across passenger phones]', 2.8, 'essential');
        }
      }

      if (eas.cutConductorPa) {
        audioEngine.stopPaVoice();
        this.paText = '';
        this.emitVisualCue('[Conductor PA abruptly cuts off]', 2.2, 'essential');
      }

      if (eas.playWarningTone !== 0) {
        audioEngine.easWarningTone(eas.playWarningTone, { x: this.camera.position.x, y: 2.38, z: 0 });
        if (settings.effectiveEasFlashing()) {
          this.triggerGlitch('decoy');
        }
      }

      if (eas.speakPhase > 0 && eas.variantId) {
        const vDef = EAS_VARIANTS[eas.variantId];
        const beat =
          eas.speakPhase === 2 ? vDef.phase2 : eas.speakPhase === 3 ? vDef.phase3 : vDef.phase4;
        audioEngine.easSyntheticCadence(beat.distortionTier, { x: this.camera.position.x, y: 2.38, z: 0 });
        audioEngine.speakPA(beat.lines[0]);
      }

      if (eas.blackoutEdge === 'off') {
        audioEngine.easPowerRelay(false);
        this.emitVisualCue('[Car overhead lights cut out]', 2.4, 'essential');
      } else if (eas.blackoutEdge === 'restore') {
        audioEngine.easPowerRelay(true);
        this.emitVisualCue('[Overhead lights return — one phone still glows red]', 3.0, 'essential');
      }

      if (eas.active && eas.ledText) {
        this.carBuilder.setLedSign(eas.ledText, eas.ledMode, eas.ledScrollPx);
      } else if (eas.completedNow) {
        audioEngine.easEndOfMessage({ x: this.camera.position.x, y: 2.38, z: 0 });
        this.carBuilder.setAdFlicker(0);
        this.updateLedSign();
        if (!this.freePlay && this.easDirector.ignoredEscalation) {
          this.rideCollector.addEvent({
            kind: 'evidence',
            t: this.GT,
            stop: `${seg.stop}${seg.b ? 'b' : ''}`,
            title: 'Weathered Civil Emergency without escalating',
            detail: 'Ignored contradictory directives until the broadcast cleared.',
            tone: 'good',
          });
        }
      }

      if (eas.active) {
        this.carBuilder.setAdFlicker(eas.adFlicker);
      }

      if (eas.passengersStareAtPlayer) {
        const turnRate = 1 - Math.exp(-1.8 * dt);
        for (let i = 0; i < everyone.length; i++) {
          const person = everyone[i];
          if (!person.g.visible) continue;
          const [ty, tp] = this.aimLocal(person, this.camera.position);
          const clampedY = Math.max(-1.35, Math.min(1.35, ty));
          person.head.rotation.y += (clampedY - person.head.rotation.y) * turnRate;
          person.head.rotation.x += (tp - person.head.rotation.x) * turnRate;
        }
      }

      if (eas.active) {
        if (eas.phase === 'phase2_broadcast' && this.standingEyeHeight !== null) {
          this.easSeatedTimer += dt;
          if (this.easSeatedTimer >= 4.0 && this.easDirector.notifyRemainSeated()) {
            this.sus = Math.max(0, this.sus - 4);
            this.emitVisualCue('[Remained seated — suspicion eased]', 2.4, 'essential');
          }
        } else {
          this.easSeatedTimer = 0;
        }

        if (
          (this.currentCarIndex === 0 || this.currentCarIndex === 2) &&
          this.easDirector.notifyCarChange(this.currentCarIndex, { freePlay: this.freePlay })
        ) {
          const carLabel = this.currentCarIndex === 0 ? 'Car A' : 'Car C';
          this.emitVisualCue(`[Alternate EAS broadcast detected in ${carLabel}]`, 3.0, 'essential');
          if (!this.freePlay) {
            this.rideCollector.addEvent({
              kind: 'evidence',
              t: this.GT,
              stop: `${seg.stop}${seg.b ? 'b' : ''}`,
              title: `Alternate EAS broadcast in ${carLabel}`,
              detail: 'Discovered car-isolated quarantine message.',
              tone: 'good',
            });
          }
        }

        if (
          eas.windowsBlack &&
          this.gazeTid &&
          this.gazeTid.startsWith('win:') &&
          this.dwell >= 0.65 &&
          this.easDirector.notifyWindowLook({ freePlay: this.freePlay })
        ) {
          this.san = Math.max(0, this.san - 5);
          audioEngine.uncannyPaStatic();
          this.emitVisualCue('[Something is pressed against the blackened glass]', 3.0, 'essential');
          if (!this.freePlay) {
            this.rideCollector.addEvent({
              kind: 'evidence',
              t: this.GT,
              stop: `${seg.stop}${seg.b ? 'b' : ''}`,
              title: 'Witnessed entity outside blackened window',
              detail: 'Broke the "Do not look outside" emergency directive.',
              tone: 'bad',
            });
          }
        }

        if (eas.strangerVisible && this.carBuilder.easProps) {
          this.carBuilder.easProps.strangerGroup.getWorldPosition(this.tmpVec1);
          const dist = this.camera.position.distanceTo(this.tmpVec1);
          if (dist <= 3.2 && this.easDirector.notifyApproachStranger({ freePlay: this.freePlay })) {
            this.san = Math.max(0, this.san - 6);
            audioEngine.uncannyPaStatic();
            if (settings.effectiveEasFlashing()) this.triggerGlitch('decoy');
            this.emitVisualCue('[The fourteenth passenger tilts its head silently]', 3.2, 'essential');
            if (!this.freePlay) {
              this.rideCollector.addEvent({
                kind: 'evidence',
                t: this.GT,
                stop: `${seg.stop}${seg.b ? 'b' : ''}`,
                title: 'Approached the fourteenth passenger',
                detail: 'No reflection, no ticket — triggered close-range EAS encounter.',
                tone: 'bad',
              });
            }
          }
        }
      }

      this.carBuilder.easProps?.update({
        windowsBlack: eas.windowsBlack,
        strangerVisible: eas.strangerVisible,
        strangerApproached: this.easDirector.approachedStranger,
        windowEntityVisible: eas.windowEntityVisible,
        windowEntityX: this.camera.position.x,
        lingeringPhoneAlert: eas.lingeringPhoneAlert,
        time: this.GT,
      });
    } else if (this.carBuilder.easProps) {
      this.easSpeedScale = 1;
      this.easBlackoutAmount = 0;
      this.carBuilder.easProps.update({
        windowsBlack: false,
        strangerVisible: false,
        strangerApproached: false,
        windowEntityVisible: false,
        windowEntityX: 0,
        lingeringPhoneAlert: this.easDirector.phase === 'aftermath',
        time: this.GT,
      });
    }

    const easTape =
      this.easDirector.isActive() && evp.raised && evp.recording
        ? evp.recordActiveEas(dt, this.GT, seg ? `${seg.stop}${seg.b ? 'b' : ''}` : '', seg ? seg.stop : null)
        : null;
    if (easTape) {
      this.easDirector.notifyBroadcastRecorded({ freePlay: this.freePlay });
    }
    const tape =
      easTape ??
      evp.update(dt, this.phase === 'ride' && seg ? seg.stop : null, this.GT, seg ? `${seg.stop}${seg.b ? 'b' : ''}` : '');
    const nowEvpLocked = evp.raised && !!evp.locked;
    if (nowEvpLocked && !this.evpWasLocked) {
      this.emitVisualCue('[Radio carrier signal locked]', 2.0, 'essential');
    }
    this.evpWasLocked = nowEvpLocked;
    if (tape) {
      audioEngine.blip();
      this.emitVisualCue(`[EVP tape saved: ${tape.title}]`, 2.4, 'essential');
      if (!this.freePlay) {
        this.rideCollector.addEvent({
          kind: 'evidence',
          t: this.GT,
          stop: tape.stop || String(this.bandStop),
          title: `EVP tape recorded: ${tape.title}`,
          detail: `${tape.freq}`,
          tone: 'good',
        });
      }
      this.notifyUI();
    }
    audioEngine.evpUpdate({
      raised: evp.raised,
      recording: evp.recording,
      meter: evp.meter,
      lock: evp.locked ? evp.locked.kind : null,
      voice: evp.locked?.signal?.voice ?? 1,
    });

    // Sliding doors interpolation + subtle pneumatic air-valve release when state flips
    if (this.doorTarget !== this.lastDoorTarget) {
      this.lastDoorTarget = this.doorTarget;
      const opening = this.doorTarget > 0.5;
      audioEngine.doorPneumatic(opening);
      this.emitVisualCue(
        opening ? '[Door pneumatic hiss — doors opening]' : '[Door chime — doors closing]',
        2.4,
        'essential'
      );
    }
    this.doorOpen += (this.doorTarget - this.doorOpen) * (1 - Math.exp(-7 * dt));
    this.carBuilder.farLeaves.forEach((l) => {
      l.g.position.x = l.x0 + l.side * DOOR_SLIDE * this.doorOpen;
    });
    this.carBuilder.setAdjacentPlatformDoors(this.doorOpen);

    if (this.phase === 'ride' && seg) {
      const L = this.segLen(seg);
      const ts = this.ts;
      const lastChance = this.lastChanceOf(seg);

      // Unobserved anomaly manifestation
      this.active.forEach((a) => {
        if (a.at !== null || ts < a.trigger || ts > lastChance) return;
        if (a.ready && !a.ready()) return;

        let okToSpawn = true;
        if (a.obj) {
          a.obj.getWorldPosition(this.tmpVec1);
          this.tmpVec1.sub(this.camera.position).normalize();
          const ang = this.dirVec.angleTo(this.tmpVec1);
          okToSpawn = ang > (ts > lastChance - 3 ? 0.2 : ts > a.trigger + 8 ? 0.35 : 0.7);
        }

        if (okToSpawn) {
          a.apply();
          a.at = this.GT;
          // Critical, parent-implicated anomalies tear the screen the moment they happen.
          if (a.tier >= 3) this.triggerGlitch('anomaly');
          // A spoken anomaly: the subtitle is the same line the report quotes.
          if (a.id === 'dadanswer' && a.line) {
            this.setSub(`<b>Dad:</b> ${a.line}`, 3.4);
          }
        }
      });

      // Flags
      if (!this.freePlay && !this.restraint) this.updateFlag(dt);

      // Mask check dispatch
      (seg._masks || []).forEach((m) => {
        if (!m.done && ts >= m.t) {
          if (this.choice || this.intervening || this.restraint) {
            m.t += 2.0;
            return;
          }
          m.done = true;
          this.startMaskCheck();
        }
      });

      // Safe Haven parent line
      if (seg.type === 'false' && seg.stop === this.misleadStop && !this.misleadUsed && this.tier < 3 && !seg._havenSaid) {
        this.misleadUsed = true;
        seg._mislead = true;
      }
      if ((seg.type === 'haven' || seg._mislead) && !seg._havenSaid) {
        const lead = [6.5, 4.0, 1.6, 0.4][this.tier];
        if (ts >= L - lead) {
          seg._havenSaid = true;
          this.say(
            0,
            this.tier >= 2 ? 'I think this is our\u2026 let\u2019s\u2026 stretch our legs.' : 'I think this is our transfer. Let\u2019s stretch our legs.',
            3.2
          );
        }
      }

      // Wheel curve screech into whisper at Stop 5
      if (!seg._screech && ts >= L - TD + 0.5) {
        seg._screech = true;
        audioEngine.screech(4.4, seg.whisper ? 0.14 : 0.07);
        this.emitVisualCue('[Wheels screeching on curved rail]', 2.4);
        if (seg.whisper) {
          this.sched(3.6, () => {
            audioEngine.whisper(2.8);
            this.emitVisualCue('[Faint whisper in the car]', 2.2);
          });
        }
      }

      // Restraint scripted beat at Stop 11 into Greenpoint Av
      if (seg.restraint && !this.restraintDone && !this.restraint && ts > 8.0 && !this.choice && !this.intervening) {
        this.startRestraintMoment();
      }

      // Concerned intervention
      if (this.sus >= SUS.intervene && !this.intervening && !this.choice && !this.restraint) {
        this.triggerConcernedIntervention();
      }

      // Arrival trigger
      if (ts >= L && !this.choice && !this.intervening && !this.restraint && !(seg.restraint && !this.restraintDone)) {
        this.arrive();
      }
    } else if (!this.tutorial) {
      // Off the ride, flags reset (the practice stretch flags while parked: see update()).
      this.flagProg = 0;
    }

    if (this.restraint) this.updateRestraint(dt);

    // Audio tracking
    audioEngine.updateTrainSpeed(sf);
    this.clackD -= speed * dt;
    if (this.clackD <= 0) {
      this.clackD += 13.0;
      if (speed > 2.0) audioEngine.clack();
    }
    if (this.tier >= 2) {
      this.whisperT -= dt;
      if (this.whisperT <= 0) {
        this.whisperT = 14 + this.random('cosmetic') * 12;
        audioEngine.whisper(2.4, { tier: this.tier, distant: true });
        this.emitVisualCue('[Distant whisper through tunnel static]', 2.0);
      }
    }
    if (!this.freePlay && this.phase === 'ride' && this.seg) {
      this.updateIntercom(dt, this.seg);
      this.updateGlitchDecoys(dt);
    }
    this.updateBulbs(dt);
    this.applyLighting();
    this.placeWorld(pos, speed, dt);
  }

  private updateFlag(dt: number) {
    // Hands busy: no flagging while the recorder is up.
    if (evp.raised) {
      this.flagProg = 0;
      this.flagTid = null;
      return;
    }
    // Echoes are optional environmental storytelling and strictly non-scorable: never flag them.
    if (this.flagHeld && !this.flagLock && this.gazeTid && !isEchoTid(this.gazeTid)) {
      if (this.flagTid !== this.gazeTid) {
        this.flagTid = this.gazeTid;
        this.flagProg = 0;
      }
      this.flagProg += dt;
      if (this.flagProg >= CFG.flagHold) {
        const live = this.active.find((a) => a.at !== null && a.tids.includes(this.flagTid!));
        const alreadyFlagged = this.segFlags.some((f) => f.tid === this.flagTid && (!live || f.gt >= live.at!));
        if (!alreadyFlagged) {
          this.segFlags.push({ tid: this.flagTid, gt: this.GT });
          // Same sound for every flag, so it never tells the player whether they were right.
          audioEngine.flagRegistered();
          this.emitVisualCue('[Observation noted]', 1.6, 'essential');
        }
        this.flagLock = true;
        this.notedT = this.GT;
        if (settings.get().holdInteractionMode === 'toggle') {
          // Release toggle hold once the observation locks so the player doesn't stay latched.
          this.flagHeld = false;
        }
        this.notifyUI();
      }
    } else if (!this.flagHeld) {
      this.flagProg = 0;
      this.flagLock = false;
      this.flagTid = null;
    } else if (!this.gazeTid || isEchoTid(this.gazeTid)) {
      this.flagProg = 0;
    }
  }

  private updateParents(dt: number, active: boolean) {
    return engineMaskAndParents.updateParents(this, dt, active);
  }

  private updateCutsceneDadLook(checkingMap: boolean, blend: number) {
    return engineMaskAndParents.updateCutsceneDadLook(this, checkingMap, blend);
  }

  private updateStrangers() {
    const s1 = this.carBuilder.strangers[0];
    if (s1.stare) {
      const [y, p] = this.aimLocal(s1, this.camera.position);
      s1.head.rotation.set(p, Math.max(-1.3, Math.min(1.3, y)), 0);
    }
    const s2 = this.carBuilder.strangers[1];
    if (s2.twist) {
      const [y, p] = this.aimLocal(s2, this.camera.position);
      s2.head.rotation.set(p, y * 1.25, 0.55);
    }
  }

  private aimLocal(person: PersonObject, targetPt: THREE.Vector3): [number, number] {
    person.head.getWorldPosition(this.tmpVec1);
    const dx = targetPt.x - this.tmpVec1.x;
    const dy = targetPt.y - this.tmpVec1.y;
    const dz = targetPt.z - this.tmpVec1.z;
    let yaw = Math.atan2(dx, dz) - person.g.rotation.y;
    yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    const pitch = Math.atan2(-dy, Math.hypot(dx, dz));
    return [yaw, pitch];
  }

  /**
   * Is a point `d` metres ahead of the train's middle (negative: behind) inside the tunnel, given
   * the trestle positions? Ahead is toward Car A (world x = FORWARD_X * d).
   */
  private inTunnelAt(d: number, pos: number): boolean {
    if (this.freePlay && this.freePlayTrestleOverride) return false;
    return d <= this.trestleExitAt - pos || (this.trestleEnterAt !== null && d >= this.trestleEnterAt - pos);
  }

  private placeWorld(pos: number, speed: number, dt: number = 0) {
    const cb = this.carBuilder;
    const best = this.tunnelLightBest;
    const forcedTrestle = this.freePlay && this.freePlayTrestleOverride;

    // The world streams past toward Car C: a point d metres ahead sits at world x = FORWARD_X * d.
    // Tunnel walls end at the mouth: slide them so the open stretch has none.
    const wallX = Number.isFinite(this.trestleExitAt)
      ? FORWARD_X * (this.trestleExitAt - pos - 200)
      : this.trestleEnterAt !== null
      ? FORWARD_X * (this.trestleEnterAt - pos + 200)
      : 0;
    cb.tunnelWalls.forEach((w) => {
      w.visible = !forcedTrestle;
      w.position.x = wallX;
    });

    // How much of the 57 m consist is outside, and whether open air is in view at all.
    let out = 0;
    for (let i = 0; i <= 12; i++) if (!this.inTunnelAt(FORWARD_X * (-28.5 + i * 4.75), pos)) out++;
    this.trestleOutside = out / 13;
    this.trestleShow = !(this.inTunnelAt(-110, pos) && this.inTunnelAt(110, pos));

    cb.updateTunnel(pos, (d) => this.inTunnelAt(d, pos), best);
    cb.updateCarCulling(this.eyePos.x);

    let near = false;
    [cb.stA, cb.stB].forEach((s) => {
      if (!s) return;
      const x = FORWARD_X * (s.baseX - pos);
      s.g.position.x = x;
      s.g.visible = Math.abs(x) < 60;
      if (Math.abs(x) < 30) near = true;
    });

    const fpRainLevel =
      this.freePlay && this.trestleOutside > 0.01
        ? this.freePlayCtrl.weather === 'rain'
          ? 1.0
          : this.freePlayCtrl.weather === 'fog'
          ? 0.25
          : 0
        : this.trestleOutside;
    cb.trestle.update(this.GT, dt, pos, speed, this.trestleShow, (x) => !this.inTunnelAt(FORWARD_X * x, pos), settings.effectsReduced(), fpRainLevel);
    if (!this.freePlay && this.trestleOutside > 0.4 && !this.trestleBadgeChecked) {
      this.trestleBadgeChecked = true; // once per ride, not every frame (it reads saved data)
      unlockAchievement('trestle_cross');
    }
    // Fog: black tunnel murk inside, dusk haze in the open (interior distances stay unfogged).
    const fog = this.scene.fog as THREE.Fog | null;
    if (fog) {
      if (!this.fogBase) this.fogBase = { color: fog.color.clone(), near: fog.near, far: fog.far };
      const k = this.trestleOutside;
      fog.color.lerpColors(this.fogBase.color, TRESTLE_FOG, k);
      const weatherFogScale = this.freePlay && this.freePlayCtrl.weather === 'fog' ? 0.55 : 1.0;
      fog.near = (this.fogBase.near + 5 * k) * weatherFogScale;
      fog.far = (this.fogBase.far + 55 * k) * weatherFogScale;
    }
    audioEngine.setOpenAir(this.phase === 'trial' ? 0 : this.trestleOutside);

    // Passing-train exterior car-window light sweep (reuses existing outLights; zero added PointLights)
    const passingSweep =
      cb.passingTrain.active && !settings.effectsReduced() && Math.abs(cb.passingTrain.group.position.x) < 38
        ? 0.42 * (0.5 + 0.5 * Math.sin(this.GT * 26))
        : 0;

    cb.outLights.forEach((l, i) => {
      l.position.x = best[i];
      const f = Math.max(0, Math.min(1, 1 - Math.abs(best[i]) / 3.5));
      const baseIntensity =
        cb.worldGroup.visible && !(i === 0 && near) ? 0.9 * f * Math.max(0, Math.min(1, speed / 4.0)) : 0;
      l.intensity = cb.worldGroup.visible ? Math.min(1.15, baseIntensity + (i === 1 ? passingSweep : passingSweep * 0.55)) : 0;
    });
  }

  /** Keep the tell readable without flashing or replacing the arrival chime caption. */
  public get doorTickCaption(): boolean {
    return this.flickerUntil >= 0 && this.GT < this.flickerUntil + 2 && settings.effectsReduced();
  }

  private applyLighting() {
    const cb = this.carBuilder;
    const doorTick = this.GT < this.flickerUntil && !settings.effectsReduced();
    const easBlackout = this.easBlackoutAmount || 0;
    const k = this.dim * (1 - easBlackout * 0.92);
    const mood = this.freePlay ? FREE_PLAY_LIGHTING_PROFILES[this.freePlayCtrl.lighting] : FREE_PLAY_LIGHTING_PROFILES.midnight;

    cb.carLights.forEach((l) => {
      l.intensity = 0.55 * k * (1 - this.tier * 0.08) * mood.carIntensity;
      l.color.setHex(mood.carTintHex);
    });
    cb.hemiLight.intensity = 0.65 * (0.55 + 0.45 * k) * (1 - this.tier * 0.07) * mood.hemiIntensity;
    const tube = this.tubeFlicker && this.GT < this.tubeFlicker.until ? this.tubeFlicker.i : -1;
    const ambientTube = this.ambientHorror.stutterTubeIndex;
    const easOut = easBlackout > 0.75;
    cb.lightSegs.forEach(
      (l, i) => (l.m.visible = !easOut && !(doorTick && l.doorTube) && i !== tube && i !== ambientTube && !(this.GT < (this.bulbOut[i] ?? -1))),
    );
  }

  /**
   * Nightmare: single ceiling tubes drop out for a moment, mid-ride only. Never near departure or on the approach, and not with
   * Screen effects: Reduced.
   */
  private updateBulbs(dt: number) {
    const seg = this.seg;
    const allowed =
      this.nightmare &&
      !settings.effectsReduced() &&
      this.phase === 'ride' &&
      !!seg &&
      this.ts > NIGHTMARE.bulbQuietStart &&
      this.ts < this.segLen(seg) - TD - NIGHTMARE.bulbQuietEnd;
    if (!allowed) {
      if (this.bulbOut.length) this.bulbOut = [];
      return;
    }
    if (this.random('cosmetic') >= NIGHTMARE.bulbRate * dt) return;

    const segs = this.carBuilder.lightSegs;
    const nearby = segs.map((l, i) => i).filter((i) =>
      Math.abs(segs[i].m.getWorldPosition(this.tmpVec1).x - this.camera.position.x) <= 9
    );
    if (!nearby.length) return;
    const [a, b] = NIGHTMARE.bulbOut;
    this.bulbOut[nearby[Math.floor(this.random('cosmetic') * nearby.length)]] = this.GT + a + this.random('cosmetic') * (b - a);
  }

  // Kinematic helpers (delegated to rideProgression.ts)
  /** Top speed (m/s): faster in Nightmare. */
  public get topSpeed(): number {
    return topSpeedFor(this.nightmare);
  }

  /** Seconds at top speed between stations: shorter in Nightmare. */
  public cruiseOf(s: SegmentDef): number {
    return cruiseDurationOf(s, this.nightmare);
  }

  /**
   * The latest an anomaly may appear in a stretch: it leaves at least MIN_NOTICE seconds to
   * notice it before the train arrives (and it reverts). Short stretches (6b) get what they can
   * spare, never less than the old 10 s.
   */
  public lastChanceOf(s: SegmentDef): number {
    return lastAnomalyChanceOf(s, this.nightmare, GameEngine.MIN_NOTICE);
  }

  /** Seconds an anomaly is guaranteed to stay before the doors, on a stretch long enough for it. */
  public static MIN_NOTICE = MIN_ANOMALY_NOTICE_SEC;

  public segLen(s: SegmentDef): number {
    return segmentLengthOf(s, this.nightmare);
  }

  public segDist(s: SegmentDef): number {
    return segmentDistanceOf(s, this.nightmare);
  }

  private segVel(s: SegmentDef, t: number): number {
    return segmentVelocityAt(s, t, this.nightmare);
  }

  private segPos(s: SegmentDef, t: number): number {
    return segmentPositionAt(s, t, this.nightmare);
  }

  public setMoveInput(fwd: number, right: number) {
    this.moveFwd = fwd;
    this.moveRight = right;
  }

  private findSeatInView(blockedAt: number): BenchSeat | null {
    if (this.standingEyeHeight !== null || this.tutorial || this.handsBusy) return null;
    if (this.phase !== 'ride' && this.phase !== 'stop') return null;
    const cb = this.carBuilder;
    return selectSeatInView({
      ray: this.raycaster.ray,
      seats: cb.seats[this.currentCarIndex],
      blockedAt,
      allPassengers: cb.getAllPassengers(),
      parents: cb.parents,
      extraPerson: cb.extraPerson,
      freePlay: this.freePlay,
      scratchPos: this.tmpVec1,
    });
  }

  private standUp() {
    if (this.standingEyeHeight === null) return;
    const prevX = this.eyePos.x;
    const prevY = this.eyePos.y;
    const prevZ = this.eyePos.z;
    this.eyePos.y = this.standingEyeHeight;
    this.eyePos.z = Math.sign(this.eyePos.z) * STAND_AISLE_Z;
    this.standingEyeHeight = null;
    if (settings.effectsReduced()) {
      this.seatEaseOffset.x = this.seatEaseOffset.y = this.seatEaseOffset.z = 0;
    } else {
      this.seatEaseOffset.x = prevX - this.eyePos.x;
      this.seatEaseOffset.y = prevY - this.eyePos.y;
      this.seatEaseOffset.z = prevZ - this.eyePos.z;
    }
    audioEngine.seatFoley('stand');
    if (this.easDirector.notifyContradictionFollowed()) {
      this.san = Math.max(0, this.san - 7);
      if (settings.effectiveEasFlashing()) this.triggerGlitch('decoy');
      this.emitVisualCue('[Followed contradictory directive — pulse spiking]', 2.8, 'essential');
    }
    this.notifyUI();
  }

  /** Trigger or clear any EAS broadcast variant on demand in Free Play 2.0. */
  public triggerFreePlayEas(variantId: EasVariantId | null) {
    if (!this.freePlay) return;
    if (!variantId) {
      this.easDirector.cancel();
      this.easSpeedScale = 1;
      this.easBlackoutAmount = 0;
      this.easLastCaptionKey = '';
      this.carBuilder.setAdFlicker(0);
      this.updateLedSign();
      this.notifyUI();
      return;
    }
    this.easDirector.triggerVariant(variantId, { freePlay: true });
    this.easLastCaptionKey = '';
    this.notifyUI();
  }

  public interactSeat(): boolean {
    const action = this.seatAction;
    if (!action) return false;
    if (this.standingEyeHeight !== null) {
      this.standUp();
      return true;
    }
    const seat = this.seatInView;
    if (!seat) return false;
    const prevX = this.eyePos.x;
    const prevY = this.eyePos.y;
    const prevZ = this.eyePos.z;
    this.standingEyeHeight = this.eyePos.y;
    this.eyePos.set(seat.center.x, SEAT_EYE_HEIGHT, seat.center.z);
    if (settings.effectsReduced()) {
      this.seatEaseOffset.x = this.seatEaseOffset.y = this.seatEaseOffset.z = 0;
    } else {
      this.seatEaseOffset.x = prevX - this.eyePos.x;
      this.seatEaseOffset.y = prevY - this.eyePos.y;
      this.seatEaseOffset.z = prevZ - this.eyePos.z;
    }
    this.seatInView = null;
    this.moveFwd = this.moveRight = this.walkVelFwd = this.walkVelRight = 0;
    this.stepAccum = 0;
    audioEngine.seatFoley('sit');
    this.notifyUI();
    return true;
  }

  public interactGangwayDoor(): boolean {
    return engineTools.interactGangwayDoor(this);
  }

  /**
   * Examine the Echo currently under the reticle (or a specific Echo ID when triggered directly).
   * Strictly non-scorable: never alters sanity, suspicion, anomaly flags, or endings.
   */
  public interactEcho(explicitId?: string): boolean {
    if (this.paused || this.phase === 'menu' || this.phase === 'end' || this.phase === 'trial') return false;
    if (this.handsBusy || polaroidManager.isViewfinderOpen) return false;
    const def = explicitId ? ECHO_BY_ID[explicitId] : this.echoInView;
    if (!def) return false;

    const stopLabel = this.seg ? `${this.seg.stop}${this.seg.b ? 'b' : ''}` : String(this.bandStop);
    const stopName = routeManager.getStopName(this.seg ? this.seg.stop : this.bandStop);
    const isOffRecordRide = offRecord() || this.freePlay;
    const alreadyInRide = this.rideEchoes.has(def.id);
    const existingArchive = loadEchoArchive();
    const alreadyPersisted = Boolean(existingArchive[def.id]);
    const res =
      alreadyInRide && (alreadyPersisted || isOffRecordRide)
        ? { valid: true, isNew: false, saved: alreadyPersisted && !isOffRecordRide, archive: existingArchive }
        : recordEchoDiscovery(def.id, {
            routeId: routeManager.routeId,
            stopName,
            forceOffRecord: this.freePlay,
          });

    const rideEntry = this.rideEchoes.record(def, {
      stop: stopLabel,
      t: this.GT,
      isNew: res.isNew,
      routeId: routeManager.routeId,
      stationName: stopName,
    });
    if (rideEntry.added && !this.freePlay) {
      this.rideCollector.addEvent({
        kind: 'echo',
        t: this.GT,
        stop: stopLabel,
        title: `Echo examined: ${def.title}`,
        detail: `${def.carLabel} — ${def.where}`,
        tone: 'neutral',
      });
    }

    this.activeEcho = {
      echo: def,
      isNew: res.isNew,
      saved: res.saved,
      offRecord: isOffRecordRide,
      discoveredCount: countDiscoveredEchoes(res.archive),
      totalCount: ECHOES.length,
    };
    this.notifyUI();
    return true;
  }

  public closeEcho(): void {
    if (!this.activeEcho) return;
    this.activeEcho = null;
    this.notifyUI();
  }

  /**
   * Take a Polaroid. The shot is scored with the flags at the next stop and the print develops
   * after the ride, so nothing here says whether it caught anything (no hint, no sanity change).
   * The flash is a visible reaction: if a parent is watching it raises Suspicion, and if not,
   * it can still make one of them look over.
   */
  /** Game time from which the camera can shoot again (the last print is still ejecting). */
  public nextShotAt = 0;
  public get shutterReady(): boolean {
    return this.GT >= this.nextShotAt;
  }

  /**
   * Why the camera or the recorder can't come up right now, for a hint and the buttons' labels:
   * an answer prompt or the restraint needs your attention first. Null when they can.
   */
  public get handsBusy(): string | null {
    if (this.cutsceneActive) return 'Wait a moment.';
    if (this.choice) return 'Answer first.';
    if (this.restraint) return 'Not now. Keep holding.';
    return null;
  }

  /** Raise or lower the camera (C, or the HUD button). Not while an answer or the restraint needs you. */
  public toggleCamera(): boolean {
    return engineTools.toggleCamera(this);
  }

  public takePolaroidPhoto() {
    return engineTools.takePolaroidPhoto(this);
  }

  /**
   * Free Play: jump cleanly to any non-false stop (2..N) on the active route.
   * No-op outside Free Play so Story Mode progression remains strictly protected.
   */
  public freePlayJumpToStop(stopNumber: number): boolean {
    if (!this.freePlay || this.phase === 'menu' || this.phase === 'end') return false;
    const idx = FreePlayController.findStopSegmentIndex(stopNumber);
    if (idx < 0) return false;
    this.Q = [];
    this.freePlayCtrl.cruiseHold = false;
    this.doorTarget = 0;
    this.doorOpen = 0;
    this.startSegment(idx);
    if (this.freePlayCtrl.trestleOverride) {
      this.carBuilder.stA.setOpenAir(true);
      this.carBuilder.stB.setOpenAir(true);
    }
    this.setHint(`Jumping toward ${routeManager.getStopName(stopNumber)}.`, 2.5);
    this.notifyUI();
    return true;
  }

  /** Free Play: hold steady cruising speed or resume normal station progression. */
  public toggleFreePlayCruiseHold(): boolean {
    if (!this.freePlay || this.phase === 'menu' || this.phase === 'end') return false;
    this.freePlayCtrl.cruiseHold = !this.freePlayCtrl.cruiseHold;
    if (this.freePlayCtrl.cruiseHold && this.phase === 'stop') {
      const targetIdx = FreePlayController.nextNonFalseSegmentIndex(this.segIdx);
      this.Q = [];
      this.doorTarget = 0;
      this.startSegment(targetIdx);
      this.ts = TA + 1;
    } else if (this.freePlayCtrl.cruiseHold && this.phase === 'ride' && this.seg) {
      const maxCruiseTs = TA + Math.max(1, this.cruiseOf(this.seg) - 2);
      if (this.ts < TA) this.ts = TA;
      if (this.ts > maxCruiseTs) this.ts = maxCruiseTs;
    }
    this.setHint(this.freePlayCtrl.cruiseHold ? 'Cruise hold active — endless ride.' : 'Resumed station schedule.', 2.2);
    this.notifyUI();
    return this.freePlayCtrl.cruiseHold;
  }

  /** Free Play: toggle scenic elevated trestle vista, cleanly restoring tunnel state when turned off. */
  public toggleFreePlayTrestle(): boolean {
    if (!this.freePlay || this.phase === 'menu' || this.phase === 'end') return false;
    this.freePlayCtrl.trestleOverride = !this.freePlayCtrl.trestleOverride;
    const { stationAOpenAir, stationBOpenAir } = FreePlayController.resolveOpenAirState(
      routeManager.routeId,
      this.seg,
      this.freePlayCtrl.trestleOverride
    );
    this.carBuilder.stA.setOpenAir(stationAOpenAir);
    this.carBuilder.stB.setOpenAir(stationBOpenAir);
    this.setHint(
      this.freePlayCtrl.trestleOverride ? 'Scenic trestle vista enabled.' : 'Returned to subterranean tunnel.',
      2.2,
    );
    this.notifyUI();
    return this.freePlayCtrl.trestleOverride;
  }

  /** Free Play: toggle HUD & dock visibility for uncluttered viewing/photos (H key). */
  public toggleFreePlayHud(): boolean {
    if (!this.freePlay || this.phase === 'menu' || this.phase === 'end') return false;
    this.freePlayCtrl.hudHidden = !this.freePlayCtrl.hudHidden;
    this.notifyUI();
    return this.freePlayCtrl.hudHidden;
  }

  /** Free Play 2.0: switch interior & trestle sky lighting mood (strictly no-op in Story Mode). */
  public setFreePlayLighting(preset: FreePlayLighting): boolean {
    if (!this.freePlay || this.phase === 'menu' || this.phase === 'end') return false;
    this.freePlayCtrl.lighting = preset;
    const profile = FREE_PLAY_LIGHTING_PROFILES[preset];
    this.carBuilder.trestle.setSkyTheme(profile.skyViolet, profile.skyNavy, profile.skyHaze);
    this.applyLighting();
    this.setHint(`Lighting: ${profile.label}.`, 1.8);
    this.notifyUI();
    return true;
  }

  /** Free Play 2.0: switch exterior weather (clear / rain / fog; strictly no-op in Story Mode). */
  public setFreePlayWeather(preset: FreePlayWeather): boolean {
    if (!this.freePlay || this.phase === 'menu' || this.phase === 'end') return false;
    this.freePlayCtrl.weather = preset;
    const labels: Record<FreePlayWeather, string> = { clear: 'Clear night', rain: 'Steady rain', fog: 'Heavy mist' };
    this.setHint(`Weather: ${labels[preset]}.`, 1.8);
    this.notifyUI();
    return true;
  }

  /** Free Play 2.0: control commuter crowd density without touching Story Mode characters. */
  public setFreePlayCrowd(preset: FreePlayCrowd): boolean {
    if (!this.freePlay || this.phase === 'menu' || this.phase === 'end') return false;
    this.freePlayCtrl.crowd = preset;
    const cb = this.carBuilder;
    if (preset === 'empty') {
      cb.strangers.forEach((p) => (p.g.visible = false));
      cb.crowd.forEach((p) => (p.g.visible = false));
      cb.carAPassengers.forEach((p) => (p.g.visible = false));
      cb.carCPassengers.forEach((p) => (p.g.visible = false));
    } else if (preset === 'normal') {
      cb.strangers.forEach((p) => (p.g.visible = true));
      cb.crowd.forEach((p, idx) => (p.g.visible = idx < 2));
      cb.carAPassengers.forEach((p) => (p.g.visible = true));
      cb.carCPassengers.forEach((p) => (p.g.visible = true));
    } else {
      cb.strangers.forEach((p) => (p.g.visible = true));
      cb.crowd.forEach((p) => (p.g.visible = true));
      cb.carAPassengers.forEach((p) => (p.g.visible = true));
      cb.carCPassengers.forEach((p) => (p.g.visible = true));
    }
    this.setHint(`Crowd density: ${preset}.`, 1.8);
    this.notifyUI();
    return true;
  }

  /** Free Play 2.0: adjust ambient train audio mix (restored to 1.0 on ride exit). */
  public setFreePlayAudioMix(mix: FreePlayAudioMix): boolean {
    if (!this.freePlay || this.phase === 'menu' || this.phase === 'end') return false;
    this.freePlayCtrl.audioMix = mix;
    audioEngine.setBedLevel(FREE_PLAY_AUDIO_MIX_LEVELS[mix], 0.25);
    this.notifyUI();
    return true;
  }

  /** Free Play 2.0: toggle optional Polaroid composition guides (rule of thirds / center). */
  public setFreePlayPhotoGuide(guide: FreePlayPhotoGuide): boolean {
    if (!this.freePlay || this.phase === 'menu' || this.phase === 'end') return false;
    this.freePlayCtrl.photoGuide = guide;
    this.notifyUI();
    return true;
  }

  /** Free Play 2.0: opt-in to strictly observational ambient horror encounters (san=100, sus=0, off-record). */
  public toggleFreePlayAmbientHorror(): boolean {
    if (!this.freePlay || this.phase === 'menu' || this.phase === 'end') return false;
    this.freePlayCtrl.ambientHorrorEnabled = !this.freePlayCtrl.ambientHorrorEnabled;
    if (!this.freePlayCtrl.ambientHorrorEnabled) {
      this.ambientHorror.clearActive(this.ambientCallbacks);
    }
    this.setHint(
      this.freePlayCtrl.ambientHorrorEnabled
        ? 'Ambient encounters enabled (observational only).'
        : 'Ambient encounters disabled.',
      2.2
    );
    this.notifyUI();
    return this.freePlayCtrl.ambientHorrorEnabled;
  }

  /**
   * Free Play Observation Deck: pin the complete current viewpoint, sandbox settings,
   * and temporal station/transit timing in memory (strictly off-record; never writes to Story archives).
   */
  public pinObservationScene(): ObservationPin | null {
    if (!this.freePlay || this.phase === 'menu' || this.phase === 'end') return null;
    const stop = this.seg?.stop ?? 2;
    const carIndex: 0 | 1 | 2 =
      this.currentCarIndex === 0 || this.currentCarIndex === 2 ? this.currentCarIndex : 1;
    const timingPhase: 'ride' | 'stop' = this.phase === 'stop' ? 'stop' : 'ride';
    const stopElapsed =
      timingPhase === 'stop'
        ? Math.max(0, Number((this.GT - this.freePlayStopArrivedAt).toFixed(2)))
        : 0;
    const pin: ObservationPin = {
      route: routeManager.routeId,
      stop,
      segIdx: this.segIdx,
      name: routeManager.getStopName(stop),
      position: { x: this.eyePos.x, y: this.eyePos.y, z: this.eyePos.z },
      seated: this.standingEyeHeight !== null,
      standingEyeHeight:
        this.standingEyeHeight !== null
          ? this.standingEyeHeight
          : Number.isFinite(this.eyePos.y)
            ? this.eyePos.y
            : DEFAULT_STANDING_EYE_Y,
      yaw: this.yaw,
      pitch: this.pitch,
      carIndex,
      lighting: this.freePlayCtrl.lighting,
      weather: this.freePlayCtrl.weather,
      crowd: this.freePlayCtrl.crowd,
      cruiseHold: this.freePlayCtrl.cruiseHold,
      trestleOverride: this.freePlayCtrl.trestleOverride,
      audioMix: this.freePlayCtrl.audioMix,
      photoGuide: this.freePlayCtrl.photoGuide,
      ambientHorrorEnabled: this.freePlayCtrl.ambientHorrorEnabled,
      timing: {
        phase: timingPhase,
        ts: Number(Math.max(0, this.ts).toFixed(2)),
        doorTarget: this.doorTarget >= 0.5 ? 1 : 0,
        doorOpen: Number(Math.max(0, Math.min(1, this.doorOpen)).toFixed(3)),
        stopElapsed,
      },
    };
    this.freePlayCtrl.observationPin = pin;
    this.freePlayCtrl.lastRecallNotice = '';
    this.setHint(`Pinned ${pin.route} Line — ${pin.name}.`, 2.2);
    this.notifyUI();
    return pin;
  }

  /**
   * Free Play Observation Deck: restore the pinned route, stop, temporal scene timing
   * (arrival/transit phase, segment progress, platform door openness without replaying
   * audio cues or Story events), sandbox controls, gangway door, camera orientation,
   * and validated player position (with safe fallback & notice if obstructed or a pinned
   * seat is occupied). Strictly off-record.
   */
  public recallObservationScene(): { ok: boolean; adjusted: boolean; notice: string } {
    if (!this.freePlay || this.phase === 'menu' || this.phase === 'end') {
      return { ok: false, adjusted: false, notice: 'Observation Deck recall is available in Free Play only.' };
    }
    const pin = this.freePlayCtrl.observationPin;
    if (!pin) {
      return { ok: false, adjusted: false, notice: 'No scene pinned.' };
    }

    // 1. Restore transit route & destination stop first (startSegment resets crowd & audio mix)
    if (routeManager.routeId !== pin.route) {
      routeManager.setRoute(pin.route);
    }
    this.freePlayJumpToStop(pin.stop);

    // 2. Re-apply every Free Play sandbox control cleanly
    if (this.freePlayCtrl.trestleOverride !== pin.trestleOverride) {
      this.toggleFreePlayTrestle();
    }
    this.setFreePlayLighting(pin.lighting);
    this.setFreePlayWeather(pin.weather);
    this.setFreePlayCrowd(pin.crowd);
    this.setFreePlayAudioMix(pin.audioMix);
    this.setFreePlayPhotoGuide(pin.photoGuide);
    if (this.freePlayCtrl.ambientHorrorEnabled !== pin.ambientHorrorEnabled) {
      this.toggleFreePlayAmbientHorror();
    }
    if (pin.cruiseHold && !this.freePlayCtrl.cruiseHold) {
      this.toggleFreePlayCruiseHold();
    }

    // 2b. Safely restore Free Play temporal scene state (arrival/transit phase, segment progress,
    //     platform doors, and world alignment) without replaying Story events or duplicating audio cues.
    const cb = this.carBuilder;
    if (pin.timing && this.seg) {
      const seg = this.seg;
      const segLen = this.segLen(seg);
      const timing = sanitizeObservationTiming(pin.timing, {
        segLen,
        ta: TA,
        cruise: this.cruiseOf(seg),
        cruiseHold: this.freePlayCtrl.cruiseHold,
      });
      if (timing) {
        this.Q = [];
        this.phase = timing.phase;
        this.ts = timing.ts;
        this.doorTarget = timing.doorTarget;
        this.doorOpen = timing.doorOpen;
        // Sync lastDoorTarget so update() never replays pneumatic door audio/visual cues on recall
        this.lastDoorTarget = timing.doorTarget;
        cb.farLeaves.forEach((l) => {
          l.g.position.x = l.x0 + l.side * DOOR_SLIDE * this.doorOpen;
        });
        cb.setAdjacentPlatformDoors(this.doorOpen);

        if (timing.phase === 'stop') {
          this.speed = 0;
          this.freePlayStopArrivedAt = this.GT - timing.stopElapsed;
          // Suppress in-transit one-shot cues cleanly
          this.passAt = null;
          this.tubeFlickerAt = null;
          this.conductorAt = null;
          this.squealedThisBrake = true;
          seg._screech = true;
          const stopPos = this.odo + this.segDist(seg);
          this.placeWorld(stopPos, 0, 0);
          audioEngine.updateTrainSpeed(0);
          if (timing.openDoorsIn !== null) {
            this.sched(timing.openDoorsIn, () => {
              this.doorTarget = 1;
            });
          }
          if (timing.departIn !== null) {
            this.sched(timing.departIn, () => (seg.final ? this.endGame() : this.departNext()));
          }
        } else {
          this.speed = this.freePlayCtrl.cruiseHold && this.ts >= TA ? this.topSpeed : this.segVel(seg, this.ts);
          // Suppress segment cues whose trigger times have already passed
          if (this.passAt !== null && this.passAt <= this.ts) this.passAt = null;
          if (this.tubeFlickerAt !== null && this.tubeFlickerAt <= this.ts) this.tubeFlickerAt = null;
          if (this.conductorAt !== null && this.conductorAt <= this.ts) this.conductorAt = null;
          if (this.ts >= segLen - TD + 0.5) {
            this.squealedThisBrake = true;
            seg._screech = true;
          }
          const ridePos = this.odo + this.segPos(seg, this.ts);
          this.placeWorld(ridePos, this.speed, 0);
          audioEngine.updateTrainSpeed(this.speed / Math.max(1, this.topSpeed));
        }
        this.updateLedSign();
      }
    }

    // 3. Pre-open required gangway door BEFORE inspecting standing keep-out circles / seat occupancy
    //    so Car A / Car C groups are visible and world matrices are current.
    const carEnd = SubwayCarBuilder.CAR_B_END;
    const walkLimit = 28 + SubwayCarBuilder.ADJACENT_SHIFT;
    const openDoorImmediate = (door: 'front' | 'rear' | null) => {
      if (door === 'front') {
        cb.gangwayDoors.frontTarget = 1.35;
        cb.gangwayDoors.frontAngle = 1.35;
      } else if (door === 'rear') {
        cb.gangwayDoors.rearTarget = -1.35;
        cb.gangwayDoors.rearAngle = -1.35;
      }
    };
    const targetCar: 0 | 1 | 2 = Number.isFinite(pin.position.x)
      ? pin.position.x < -(carEnd + 0.75)
        ? 0
        : pin.position.x > carEnd + 0.75
          ? 2
          : 1
      : pin.carIndex === 0 || pin.carIndex === 2
        ? pin.carIndex
        : 1;
    openDoorImmediate(requiredGangwayDoor(pin.position.x, carEnd) ?? (targetCar === 0 ? 'front' : targetCar === 2 ? 'rear' : null));
    cb.updateDoors(0);
    cb.updateCarCulling(Number.isFinite(pin.position.x) ? pin.position.x : 0);
    this.scene.updateMatrixWorld(true);

    // 4. Validate saved coordinates against walkable bounds, standing passengers, and bench seat occupancy
    const keepOutCircles = this.standingKeepOut();
    const allPassengers = cb.getAllPassengers();
    const isObjectShown = (obj: THREE.Object3D): boolean => {
      for (let o: THREE.Object3D | null = obj; o; o = o.parent) {
        if (!o.visible) return false;
      }
      return true;
    };
    const seatsInCar: ObservationSeatInfo[] = (cb.seats[targetCar] ?? []).map((seat) => {
      const occupied = allPassengers.some((p) => {
        if (p.standing || cb.parents.includes(p) || p === cb.extraPerson) return false;
        if (!isObjectShown(p.g)) return false;
        const pos = p.g.getWorldPosition(this.tmpVec1);
        return Math.abs(pos.x - seat.center.x) < seat.halfWidth && Math.sign(pos.z) === Math.sign(seat.center.z);
      });
      return {
        center: { x: seat.center.x, y: seat.center.y, z: seat.center.z },
        halfWidth: seat.halfWidth,
        occupied,
      };
    });

    const validated = validateObservationPosition({
      position: pin.position,
      seated: pin.seated,
      standingEyeHeight: pin.standingEyeHeight,
      targetCarIndex: targetCar,
      carEnd,
      walkLimit,
      keepOutCircles,
      seatsInCar,
    });

    if (validated.openDoor) {
      openDoorImmediate(validated.openDoor);
      cb.updateDoors(0);
    }
    cb.updateCarCulling(validated.x);

    // 5. Apply validated player viewpoint, posture, car enclosure, and camera angles
    this.eyePos.set(validated.x, validated.y, validated.z);
    this.standingEyeHeight = validated.seated ? validated.standingEyeHeight : null;
    this.seatEaseOffset.x = 0;
    this.seatEaseOffset.y = 0;
    this.seatEaseOffset.z = 0;
    this.seatInView = null;
    this.currentCarIndex = validated.carIndex;
    const absX = Math.abs(validated.x);
    this.isCrossingGangway = absX > carEnd - 0.15 && absX < carEnd + 1.65;
    this.yaw = this.ty = Number.isFinite(pin.yaw) ? pin.yaw : 0;
    this.pitch = this.tp = Math.max(-0.6, Math.min(0.72, Number.isFinite(pin.pitch) ? pin.pitch : 0));
    this.moveFwd = this.moveRight = this.walkVelFwd = this.walkVelRight = 0;
    this.stepAccum = 0;

    this.camera.position.copy(this.eyePos);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = 0;
    this.camera.updateMatrixWorld();
    audioEngine.setCarEnclosure(this.currentCarIndex, this.isCrossingGangway);

    this.freePlayCtrl.lastRecallNotice = validated.notice;
    this.setHint(validated.notice, 3.0);
    this.notifyUI();
    return { ok: true, adjusted: validated.adjusted, notice: validated.notice };
  }
}
