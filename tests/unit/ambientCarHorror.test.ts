import { describe, expect, test } from 'bun:test';
import {
  AmbientCarHorrorController,
  type AmbientCarCallbacks,
  type AmbientCarContext,
} from '../../src/game/ambientCarHorror';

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
    reducedEffects: false,
    nearArrival: false,
    carATubeIndices: [18, 19, 20],
    carCTubeIndices: [36, 37, 38],
    ...overrides,
  };
}

function makeCallbacks() {
  const shadows: Record<0 | 2, boolean> = { 0: false, 2: false };
  let knocks = 0;
  let steps = 0;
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
  };
  return { shadows, getKnocks: () => knocks, getSteps: () => steps, callbacks };
}

describe('Phase 4 Car A & Car C ambient horror isolation', () => {
  test('never triggers in Car B, Free Play, tutorial, cutscenes, or stopped phases', () => {
    const ctrl = new AmbientCarHorrorController(() => 0.01);
    ctrl.cooldown = 0;
    const { shadows, getKnocks, getSteps, callbacks } = makeCallbacks();

    const blockedStates: Array<Partial<AmbientCarContext>> = [
      { currentCarIndex: 1 },
      { freePlay: true },
      { tutorialActive: true },
      { cutsceneActive: true },
      { paused: true },
      { phase: 'stop' },
      { phase: 'haven' },
      { phase: 'trial' },
    ];

    for (const override of blockedStates) {
      ctrl.update(makeCtx(override), callbacks);
      expect(ctrl.activeKind).toBeNull();
      expect(ctrl.stutterTubeIndex).toBe(-1);
    }
    expect(shadows[0]).toBe(false);
    expect(shadows[2]).toBe(false);
    expect(getKnocks()).toBe(0);
    expect(getSteps()).toBe(0);
  });

  test('triggers in Car A, enforces long cooldown, and dismisses cab shadow when approached', () => {
    // Sequence: 0.01 passes chance check, 0.0 selects cab_shadow, 0.5 sets cooldown & duration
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
    const ctrl = new AmbientCarHorrorController(() => 0.99);
    const { callbacks } = makeCallbacks();

    for (const flag of [{ reducedEffects: true }, { nearArrival: true }]) {
      ctrl.reset(callbacks);
      ctrl.cooldown = 0;
      // Use small rng for chance check, then high rng (0.99) which would pick the last item (ballast_stutter) if present
      let step = 0;
      const guarded = new AmbientCarHorrorController(() => (step++ === 0 ? 0.01 : 0.99));
      guarded.cooldown = 0;
      guarded.update(makeCtx({ currentCarIndex: 2, ...flag }), callbacks);
      expect(guarded.activeKind).not.toBe('ballast_stutter');
      expect(guarded.stutterTubeIndex).toBe(-1);
    }
  });
});
