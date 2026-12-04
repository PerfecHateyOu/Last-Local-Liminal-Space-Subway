import { describe, expect, test } from 'bun:test';
import {
  AmbientCarHorrorController,
  type AmbientCarCallbacks,
  type AmbientCarContext,
} from '../../src/game/ambientCarHorror';
import { deriveSeededStream } from '../../src/game/seededRng';

function makeCtx(overrides: Partial<AmbientCarContext> = {}): AmbientCarContext {
  return {
    dt: 1,
    gt: 40,
    phase: 'ride',
    freePlay: false,
    tutorialActive: false,
    cutsceneActive: false,
    paused: false,
    currentCarIndex: 0,
    eyeX: -22,
    tier: 2,
    chapter: 2,
    reducedEffects: false,
    nearArrival: false,
    carATubeIndices: [18, 19, 20],
    carCTubeIndices: [36, 37, 38],
    ...overrides,
  };
}

function makeCallbacks() {
  const shadows: Record<0 | 2, boolean> = { 0: false, 2: false };
  const shifts: Record<0 | 2, boolean> = { 0: false, 2: false };
  let knocks = 0;
  let steps = 0;
  let rattles = 0;
  let paStatics = 0;
  const callbacks: AmbientCarCallbacks = {
    setCabShadow: (car, visible) => {
      shadows[car] = visible;
    },
    playBulkheadKnock: () => {
      knocks++;
    },
    playDistantFootstep: () => {
      steps++;
    },
    setAdjacentShift: (car, active) => {
      shifts[car] = active;
    },
    playDistantGangwayRattle: () => {
      rattles++;
    },
    playUncannyPaStatic: () => {
      paStatics++;
    },
  };
  return {
    shadows,
    shifts,
    getKnocks: () => knocks,
    getSteps: () => steps,
    getRattles: () => rattles,
    getPaStatics: () => paStatics,
    callbacks,
  };
}

describe('Phase 4 & Checkpoint C1: Deterministic ambient horror isolation', () => {
  test('never triggers in Car B without allowGlobalCues, or in Free Play, tutorial, cutscenes, or stopped phases', () => {
    const ctrl = new AmbientCarHorrorController(() => 0.01);
    ctrl.cooldown = 0;
    ctrl.globalCooldown = 0;
    const { shadows, shifts, getKnocks, getSteps, getRattles, getPaStatics, callbacks } = makeCallbacks();

    const blockedStates: Array<Partial<AmbientCarContext>> = [
      { currentCarIndex: 1, allowGlobalCues: false },
      { freePlay: true, allowGlobalCues: true },
      { tutorialActive: true, allowGlobalCues: true },
      { cutsceneActive: true, allowGlobalCues: true },
      { paused: true, allowGlobalCues: true },
      { phase: 'stop', allowGlobalCues: true },
      { phase: 'haven', allowGlobalCues: true },
      { phase: 'trial', allowGlobalCues: true },
    ];

    for (const override of blockedStates) {
      ctrl.update(makeCtx(override), callbacks);
      expect(ctrl.activeKind).toBeNull();
      expect(ctrl.stutterTubeIndex).toBe(-1);
    }
    expect(shadows[0]).toBe(false);
    expect(shadows[2]).toBe(false);
    expect(shifts[0]).toBe(false);
    expect(shifts[2]).toBe(false);
    expect(getKnocks()).toBe(0);
    expect(getSteps()).toBe(0);
    expect(getRattles()).toBe(0);
    expect(getPaStatics()).toBe(0);
  });

  test('triggers in Car A, enforces long cooldown, and dismisses cab shadow when approached', () => {
    let idx = 0;
    const seq = [0.01, 0.0, 0.5, 0.5];
    const ctrl = new AmbientCarHorrorController(() => seq[idx++ % seq.length]);
    ctrl.cooldown = 0;
    const { shadows, callbacks } = makeCallbacks();

    ctrl.update(makeCtx({ currentCarIndex: 0, eyeX: -20, gt: 50 }), callbacks);
    expect(ctrl.activeKind).toBe('cab_shadow');
    expect(shadows[0]).toBe(true);
    expect(ctrl.cooldown).toBeGreaterThanOrEqual(36);

    // Walking right up to the cab window makes the silhouette vanish immediately
    ctrl.update(makeCtx({ currentCarIndex: 0, eyeX: -27.6, gt: 50.5 }), callbacks);
    expect(ctrl.activeKind).toBeNull();
    expect(shadows[0]).toBe(false);
  });

  test('never triggers ballast bulb stutter under Reduced Screen Effects or near arrival', () => {
    const { callbacks } = makeCallbacks();

    for (const flag of [{ reducedEffects: true }, { nearArrival: true }]) {
      let step = 0;
      const guarded = new AmbientCarHorrorController(() => (step++ === 0 ? 0.01 : 0.99));
      guarded.cooldown = 0;
      guarded.update(makeCtx({ currentCarIndex: 2, ...flag }), callbacks);
      expect(guarded.activeKind).not.toBe('ballast_stutter');
      expect(guarded.stutterTubeIndex).toBe(-1);
    }
  });

  test('triggers subtle global PA static / distant gangway rattle in Car B only when allowGlobalCues is true', () => {
    const ctrl = new AmbientCarHorrorController(9001);
    const { getRattles, getPaStatics, callbacks } = makeCallbacks();
    ctrl.globalCooldown = 0;

    let fired = 0;
    for (let t = 0; t < 200; t++) {
      ctrl.update(
        makeCtx({
          dt: 0.5,
          gt: t * 0.5,
          currentCarIndex: 1,
          eyeX: 0,
          allowGlobalCues: true,
        }),
        callbacks
      );
      if (ctrl.activeKind === 'distant_gangway_rattle' || ctrl.activeKind === 'uncanny_pa_static') {
        fired++;
        expect(ctrl.globalCooldown).toBeGreaterThanOrEqual(55);
        break;
      }
    }
    expect(fired).toBe(1);
    expect(getRattles() + getPaStatics()).toBe(1);
  });

  test('produces identical deterministic horror sequences for the same seed and is unaffected by advancing passenger/environment streams', () => {
    const runSimulation = (seed: number, perturbOtherStreams: boolean) => {
      const ctrl = new AmbientCarHorrorController(seed);
      const passengerStream = deriveSeededStream(seed, 'passengers');
      const envStream = deriveSeededStream(seed, 'environment');
      const { callbacks } = makeCallbacks();
      const events: Array<{ t: number; kind: string }> = [];

      let lastActive: string | null = null;
      for (let i = 0; i < 600; i++) {
        if (perturbOtherStreams) {
          // Burn 50 draws on unrelated streams every tick
          for (let k = 0; k < 50; k++) {
            passengerStream.next();
            envStream.next();
          }
        }
        const gt = i * 0.5;
        ctrl.update(
          makeCtx({
            dt: 0.5,
            gt,
            currentCarIndex: i % 120 < 60 ? 0 : 2,
            eyeX: i % 120 < 60 ? -20 : 20,
            tier: 2,
            chapter: 3,
          }),
          callbacks
        );
        if (ctrl.activeKind && ctrl.activeKind !== lastActive) {
          events.push({ t: gt, kind: ctrl.activeKind });
        }
        lastActive = ctrl.activeKind;
      }
      return events;
    };

    const runA = runSimulation(1337, false);
    const runB = runSimulation(1337, true);
    const runDifferentSeed = runSimulation(7331, false);

    expect(runA.length).toBeGreaterThanOrEqual(3);
    expect(runA).toEqual(runB);
    expect(runA).not.toEqual(runDifferentSeed);

    // Anti-repetition: no two consecutive encounters should have the exact same kind
    for (let i = 1; i < runA.length; i++) {
      expect(runA[i].kind).not.toBe(runA[i - 1].kind);
    }
  });
});
