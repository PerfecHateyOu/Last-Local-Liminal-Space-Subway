/**
 * Deterministic, isolated atmospheric horror controller for Cars A (lead), C (rear),
 * and subtle non-interfering global transit cues (distant gangway rattles & faint PA carrier static).
 *
 * Strictly observational and ambient:
 * - Uses its own independent derived PRNG stream ('horror') so passenger/environment randomness
 *   can NEVER perturb the ambient horror sequence.
 * - Never fires in Free Play, Practice Stretch/tutorial, cutscenes, trials, stops, dialogue/restraint,
 *   or Safe Haven.
 * - Global Car B cues additionally require quiet intercom AND zero active Car B anomalies.
 * - Never mutates sanity, suspicion, Car B anomalies, flags, scoring, or ending state.
 * - Enforces long cooldowns (36–58s car encounters; 55–85s global cues), anti-repetition,
 *   max 1 active cue at a time, and immediate cleanup on exit/stop/pause.
 * - Respects Reduced Screen Effects (never flickers ceiling bulbs when reduced).
 */
import { deriveSeededStream, type SeededRng } from './seededRng';

export type AmbientCarEventKind =
  | 'cab_shadow'
  | 'bulkhead_knock'
  | 'trailing_steps'
  | 'ballast_stutter'
  | 'revisited_shift'
  | 'distant_gangway_rattle'
  | 'uncanny_pa_static';

export interface AmbientCarContext {
  dt: number;
  gt: number;
  phase: string;
  freePlay: boolean;
  tutorialActive: boolean;
  cutsceneActive: boolean;
  paused: boolean;
  currentCarIndex: number; // 0: Car A, 1: Car B, 2: Car C
  eyeX: number;
  tier: number; // 0..3 sanity tier
  chapter?: number; // 1..3 story chapter
  reducedEffects: boolean;
  nearArrival: boolean;
  /** True when global observational audio cues are safe (outside dialogue/restraint/intercom/Car B anomalies). */
  allowGlobalCues?: boolean;
  /** True only when the player explicitly opts into observational ambient encounters in Free Play 2.0. */
  allowInFreePlay?: boolean;
  /** Indices in `carBuilder.lightSegs` belonging to Car A and Car C respectively. */
  carATubeIndices: readonly number[];
  carCTubeIndices: readonly number[];
}

export interface AmbientCarCallbacks {
  setCabShadow: (car: 0 | 2, visible: boolean) => void;
  playBulkheadKnock: (pan: number) => void;
  playDistantFootstep: (pan: number) => void;
  /** Optional: brief uncanny head turn on an adjacent-car passenger, restored cleanly on false. */
  setAdjacentShift?: (car: 0 | 2, active: boolean) => void;
  /** Optional: faint distant steel gangway chain rattle from an adjacent car. */
  playDistantGangwayRattle?: (pan: number) => void;
  /** Optional: brief faint intercom carrier static hiss when PA is idle. */
  playUncannyPaStatic?: () => void;
}

export class AmbientCarHorrorController {
  public cooldown = 14;
  public globalCooldown = 48;
  public activeKind: AmbientCarEventKind | null = null;
  public activeCar: 0 | 1 | 2 | null = null;
  public activeUntil = 0;
  /** Index into `carBuilder.lightSegs` temporarily dipped by a single-tube ballast stutter, or -1. */
  public stutterTubeIndex = -1;

  private rngFn: () => number;
  private seededStream: SeededRng | null = null;
  private lastCarKind: AmbientCarEventKind | null = null;
  private lastGlobalKind: AmbientCarEventKind | null = null;

  constructor(seedOrRng?: number | (() => number)) {
    if (typeof seedOrRng === 'function') {
      this.rngFn = seedOrRng;
    } else {
      const seed = typeof seedOrRng === 'number' ? seedOrRng : 0x4c415354;
      this.seededStream = deriveSeededStream(seed, 'horror');
      this.rngFn = () => this.seededStream!.next();
    }
  }

  /** Reseed this controller's independent 'horror' PRNG stream deterministically. */
  public setSeed(baseSeed: number): void {
    this.seededStream = deriveSeededStream(baseSeed, 'horror');
    this.rngFn = () => this.seededStream!.next();
  }

  private rng(): number {
    return this.rngFn();
  }

  public reset(callbacks?: Pick<AmbientCarCallbacks, 'setCabShadow' | 'setAdjacentShift'>, baseSeed?: number): void {
    if (baseSeed !== undefined) this.setSeed(baseSeed);
    this.cooldown = 14 + this.rng() * 10;
    this.globalCooldown = 45 + this.rng() * 23;
    this.lastCarKind = null;
    this.lastGlobalKind = null;
    this.clearActive(callbacks);
  }

  public clearActive(callbacks?: Pick<AmbientCarCallbacks, 'setCabShadow' | 'setAdjacentShift'>): void {
    if (callbacks) {
      callbacks.setCabShadow(0, false);
      callbacks.setCabShadow(2, false);
      callbacks.setAdjacentShift?.(0, false);
      callbacks.setAdjacentShift?.(2, false);
    }
    this.activeKind = null;
    this.activeCar = null;
    this.activeUntil = 0;
    this.stutterTubeIndex = -1;
  }

  public update(ctx: AmbientCarContext, callbacks: AmbientCarCallbacks): void {
    const freePlayAllowed = !ctx.freePlay || Boolean(ctx.allowInFreePlay);
    const baseEligible =
      freePlayAllowed &&
      !ctx.tutorialActive &&
      !ctx.cutsceneActive &&
      !ctx.paused &&
      ctx.phase === 'ride';

    const inAdjacentCar = ctx.currentCarIndex === 0 || ctx.currentCarIndex === 2;
    const canRunGlobal = baseEligible && ctx.currentCarIndex === 1 && Boolean(ctx.allowGlobalCues) && !ctx.nearArrival;

    if (!baseEligible || (!inAdjacentCar && !canRunGlobal)) {
      if (this.activeKind !== null || this.stutterTubeIndex !== -1) {
        this.clearActive(callbacks);
      }
      return;
    }

    // Expire or dismiss active encounter if player leaves its car or walks right up to the cab glass
    if (this.activeKind !== null) {
      const approachedCab =
        this.activeKind === 'cab_shadow' &&
        ((this.activeCar === 0 && ctx.eyeX < -27.2) || (this.activeCar === 2 && ctx.eyeX > 27.2));
      if (ctx.gt >= this.activeUntil || this.activeCar !== ctx.currentCarIndex || approachedCab) {
        this.clearActive(callbacks);
      }
      return;
    }

    const chapterScale = Math.max(0, Math.min(2, (ctx.chapter ?? 1) - 1)) * 0.02;

    if (inAdjacentCar) {
      const car = ctx.currentCarIndex as 0 | 2;
      this.cooldown -= ctx.dt;
      if (this.cooldown > 0) return;

      // Higher sanity tiers & later chapters raise ambient presence gently while remaining restrained
      const triggerChance = 0.08 + ctx.tier * 0.045 + chapterScale;
      if (this.rng() >= triggerChance * ctx.dt) return;

      const candidates: Array<{ kind: AmbientCarEventKind; weight: number }> = [
        { kind: 'cab_shadow', weight: 1.0 },
        { kind: 'bulkhead_knock', weight: 1.0 },
        { kind: 'trailing_steps', weight: 1.0 },
      ];
      if (callbacks.setAdjacentShift) {
        candidates.push({ kind: 'revisited_shift', weight: 0.75 + ctx.tier * 0.15 });
      }
      const tubes = car === 0 ? ctx.carATubeIndices : ctx.carCTubeIndices;
      if (!ctx.reducedEffects && !ctx.nearArrival && tubes.length > 0) {
        candidates.push({ kind: 'ballast_stutter', weight: 0.9 });
      }

      const kind = this.pickNonRepeating(candidates, this.lastCarKind);
      this.lastCarKind = kind;
      this.triggerCarEvent(kind, car, ctx, callbacks);
      return;
    }

    // Subtle global observational audio cues while riding in Car B
    this.globalCooldown -= ctx.dt;
    if (this.globalCooldown > 0) return;

    const globalChance = 0.035 + ctx.tier * 0.02 + chapterScale * 0.5;
    if (this.rng() >= globalChance * ctx.dt) return;

    const globalCandidates: Array<{ kind: AmbientCarEventKind; weight: number }> = [];
    if (callbacks.playDistantGangwayRattle) {
      globalCandidates.push({ kind: 'distant_gangway_rattle', weight: 1.1 });
    }
    if (callbacks.playUncannyPaStatic) {
      globalCandidates.push({ kind: 'uncanny_pa_static', weight: 0.8 + ctx.tier * 0.15 });
    }
    if (!globalCandidates.length) return;

    const globalKind = this.pickNonRepeating(globalCandidates, this.lastGlobalKind);
    this.lastGlobalKind = globalKind;
    this.triggerGlobalEvent(globalKind, ctx, callbacks);
  }

  private pickNonRepeating(
    candidates: Array<{ kind: AmbientCarEventKind; weight: number }>,
    previous: AmbientCarEventKind | null
  ): AmbientCarEventKind {
    const filtered =
      previous && candidates.length > 1 ? candidates.filter((c) => c.kind !== previous) : candidates;
    let total = 0;
    for (let i = 0; i < filtered.length; i++) total += filtered[i].weight;
    let roll = this.rng() * total;
    for (let i = 0; i < filtered.length; i++) {
      roll -= filtered[i].weight;
      if (roll <= 0) return filtered[i].kind;
    }
    return filtered[filtered.length - 1].kind;
  }

  private triggerCarEvent(
    kind: AmbientCarEventKind,
    car: 0 | 2,
    ctx: AmbientCarContext,
    callbacks: AmbientCarCallbacks
  ): void {
    this.activeKind = kind;
    this.activeCar = car;
    // Long restraint cooldown: 36–58 seconds before another adjacent-car cue can occur
    this.cooldown = 36 + this.rng() * 22;

    const pan = car === 0 ? -0.45 : 0.45;
    switch (kind) {
      case 'cab_shadow':
        callbacks.setCabShadow(car, true);
        this.activeUntil = ctx.gt + 2.8 + this.rng() * 1.4;
        break;
      case 'bulkhead_knock':
        callbacks.playBulkheadKnock(pan);
        this.activeUntil = ctx.gt + 1.2;
        break;
      case 'trailing_steps':
        callbacks.playDistantFootstep(-pan);
        this.activeUntil = ctx.gt + 1.4;
        break;
      case 'revisited_shift':
        callbacks.setAdjacentShift?.(car, true);
        this.activeUntil = ctx.gt + 2.4 + this.rng() * 1.2;
        break;
      case 'ballast_stutter': {
        const tubes = car === 0 ? ctx.carATubeIndices : ctx.carCTubeIndices;
        this.stutterTubeIndex = tubes[Math.floor(this.rng() * tubes.length)];
        this.activeUntil = ctx.gt + 0.14 + this.rng() * 0.1;
        break;
      }
      default:
        this.activeUntil = ctx.gt + 1.0;
        break;
    }
  }

  private triggerGlobalEvent(
    kind: AmbientCarEventKind,
    ctx: AmbientCarContext,
    callbacks: AmbientCarCallbacks
  ): void {
    this.activeKind = kind;
    this.activeCar = 1;
    // Restraint cooldown for global cues: 55–85 seconds
    this.globalCooldown = 55 + this.rng() * 30;

    if (kind === 'distant_gangway_rattle') {
      const pan = this.rng() < 0.5 ? -0.65 : 0.65;
      callbacks.playDistantGangwayRattle?.(pan);
      this.activeUntil = ctx.gt + 1.3;
    } else if (kind === 'uncanny_pa_static') {
      callbacks.playUncannyPaStatic?.();
      this.activeUntil = ctx.gt + 1.1;
    } else {
      this.activeUntil = ctx.gt + 1.0;
    }
  }
}
