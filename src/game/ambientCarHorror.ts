/**
 * Isolated atmospheric horror controller for Cars A (lead) and C (rear).
 *
 * Strictly observational and ambient:
 * - Never fires in Car B, Free Play, Practice Stretch, cutscenes, trials, stops, or Safe Haven.
 * - Never mutates sanity, suspicion, Car B anomalies, flags, scoring, or ending state.
 * - Enforces long cooldowns (36–58s), max 1 active cue at a time, and immediate cleanup on exit/stop.
 * - Respects Reduced Screen Effects (never flickers ceiling bulbs when reduced).
 */

export type AmbientCarEventKind =
  | 'cab_shadow'
  | 'bulkhead_knock'
  | 'trailing_steps'
  | 'ballast_stutter';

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
  reducedEffects: boolean;
  nearArrival: boolean;
  /** Indices in `carBuilder.lightSegs` belonging to Car A and Car C respectively. */
  carATubeIndices: readonly number[];
  carCTubeIndices: readonly number[];
}

export interface AmbientCarCallbacks {
  setCabShadow: (car: 0 | 2, visible: boolean) => void;
  playBulkheadKnock: (pan: number) => void;
  playDistantFootstep: (pan: number) => void;
}

export class AmbientCarHorrorController {
  public cooldown = 14;
  public activeKind: AmbientCarEventKind | null = null;
  public activeCar: 0 | 2 | null = null;
  public activeUntil = 0;
  /** Index into `carBuilder.lightSegs` temporarily dipped by a single-tube ballast stutter, or -1. */
  public stutterTubeIndex = -1;

  private rng: () => number;

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
  }

  public reset(callbacks?: Pick<AmbientCarCallbacks, 'setCabShadow'>): void {
    this.cooldown = 14 + this.rng() * 10;
    this.clearActive(callbacks);
  }

  public clearActive(callbacks?: Pick<AmbientCarCallbacks, 'setCabShadow'>): void {
    if (callbacks) {
      callbacks.setCabShadow(0, false);
      callbacks.setCabShadow(2, false);
    }
    this.activeKind = null;
    this.activeCar = null;
    this.activeUntil = 0;
    this.stutterTubeIndex = -1;
  }

  public update(ctx: AmbientCarContext, callbacks: AmbientCarCallbacks): void {
    const eligible =
      !ctx.freePlay &&
      !ctx.tutorialActive &&
      !ctx.cutsceneActive &&
      !ctx.paused &&
      ctx.phase === 'ride' &&
      (ctx.currentCarIndex === 0 || ctx.currentCarIndex === 2);

    if (!eligible) {
      if (this.activeKind !== null || this.stutterTubeIndex !== -1) {
        this.clearActive(callbacks);
      }
      return;
    }

    const car = ctx.currentCarIndex as 0 | 2;

    // Expire or dismiss active encounter if player leaves its car or walks right up to the cab glass
    if (this.activeKind !== null) {
      const approachedCab =
        this.activeKind === 'cab_shadow' &&
        ((this.activeCar === 0 && ctx.eyeX < -27.2) || (this.activeCar === 2 && ctx.eyeX > 27.2));
      if (ctx.gt >= this.activeUntil || this.activeCar !== car || approachedCab) {
        this.clearActive(callbacks);
      }
      return;
    }

    this.cooldown -= ctx.dt;
    if (this.cooldown > 0) return;

    // Higher sanity tiers raise ambient presence slightly while remaining restrained
    const triggerChance = 0.08 + ctx.tier * 0.045;
    if (this.rng() >= triggerChance * ctx.dt) return;

    const pool: AmbientCarEventKind[] = ['cab_shadow', 'bulkhead_knock', 'trailing_steps'];
    const tubes = car === 0 ? ctx.carATubeIndices : ctx.carCTubeIndices;
    if (!ctx.reducedEffects && !ctx.nearArrival && tubes.length > 0) {
      pool.push('ballast_stutter');
    }

    const kind = pool[Math.floor(this.rng() * pool.length)];
    this.trigger(kind, car, ctx, callbacks);
  }

  private trigger(
    kind: AmbientCarEventKind,
    car: 0 | 2,
    ctx: AmbientCarContext,
    callbacks: AmbientCarCallbacks,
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
      case 'ballast_stutter': {
        const tubes = car === 0 ? ctx.carATubeIndices : ctx.carCTubeIndices;
        this.stutterTubeIndex = tubes[Math.floor(this.rng() * tubes.length)];
        this.activeUntil = ctx.gt + 0.14 + this.rng() * 0.1;
        break;
      }
    }
  }
}
