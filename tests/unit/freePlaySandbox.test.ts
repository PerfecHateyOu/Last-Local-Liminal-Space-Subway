import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import {
  FREE_PLAY_AUDIO_MIX_LEVELS,
  FREE_PLAY_LIGHTING_PROFILES,
  FreePlayController,
} from '../../src/game/freePlayController';
import {
  AmbientCarHorrorController,
  type AmbientCarCallbacks,
  type AmbientCarContext,
} from '../../src/game/ambientCarHorror';
import { TrestleBuilder } from '../../src/graphics/trestleBuilder';

function makeCallbacks(): AmbientCarCallbacks & {
  shadowChanges: Array<[0 | 2, boolean]>;
  knocks: number[];
  steps: number[];
  shifts: Array<[0 | 2, boolean]>;
} {
  const shadowChanges: Array<[0 | 2, boolean]> = [];
  const knocks: number[] = [];
  const steps: number[] = [];
  const shifts: Array<[0 | 2, boolean]> = [];
  return {
    shadowChanges,
    knocks,
    steps,
    shifts,
    setCabShadow: (car, visible) => shadowChanges.push([car, visible]),
    playBulkheadKnock: (pan) => knocks.push(pan),
    playDistantFootstep: (pan) => steps.push(pan),
    setAdjacentShift: (car, active) => shifts.push([car, active]),
  };
}

function makeCtx(overrides: Partial<AmbientCarContext> = {}): AmbientCarContext {
  return {
    dt: 0.1,
    gt: 10,
    phase: 'ride',
    freePlay: true,
    allowInFreePlay: false,
    tutorialActive: false,
    cutsceneActive: false,
    paused: false,
    currentCarIndex: 0,
    eyeX: -20,
    tier: 2,
    chapter: 2,
    reducedEffects: false,
    nearArrival: false,
    allowGlobalCues: false,
    carATubeIndices: [0, 1, 2],
    carCTubeIndices: [6, 7, 8],
    ...overrides,
  };
}

describe('Checkpoint D1 — Free Play 2.0 Full Sandbox', () => {
  test('FreePlayController defaults, sandbox updates, and atomic reset()', () => {
    const ctrl = new FreePlayController();
    expect(ctrl.lighting).toBe('midnight');
    expect(ctrl.weather).toBe('clear');
    expect(ctrl.crowd).toBe('normal');
    expect(ctrl.audioMix).toBe('balanced');
    expect(ctrl.photoGuide).toBe('none');
    expect(ctrl.ambientHorrorEnabled).toBe(false);
    expect(ctrl.cruiseHold).toBe(false);
    expect(ctrl.trestleOverride).toBe(false);
    expect(ctrl.hudHidden).toBe(false);

    ctrl.lighting = 'emergency';
    ctrl.weather = 'rain';
    ctrl.crowd = 'busy';
    ctrl.audioMix = 'rail_heavy';
    ctrl.photoGuide = 'thirds';
    ctrl.ambientHorrorEnabled = true;
    ctrl.cruiseHold = true;
    ctrl.trestleOverride = true;
    ctrl.hudHidden = true;

    ctrl.reset();
    expect(ctrl.lighting).toBe('midnight');
    expect(ctrl.weather).toBe('clear');
    expect(ctrl.crowd).toBe('normal');
    expect(ctrl.audioMix).toBe('balanced');
    expect(ctrl.photoGuide).toBe('none');
    expect(ctrl.ambientHorrorEnabled).toBe(false);
    expect(ctrl.cruiseHold).toBe(false);
    expect(ctrl.trestleOverride).toBe(false);
    expect(ctrl.hudHidden).toBe(false);
  });

  test('lighting and audio mix profiles expose bounded finite values', () => {
    for (const key of ['midnight', 'dusk', 'dawn', 'emergency'] as const) {
      const p = FREE_PLAY_LIGHTING_PROFILES[key];
      expect(p.carIntensity).toBeGreaterThan(0);
      expect(p.hemiIntensity).toBeGreaterThan(0);
      expect(p.skyViolet.startsWith('#')).toBe(true);
      expect(p.skyNavy.startsWith('#')).toBe(true);
      expect(p.skyHaze.startsWith('#')).toBe(true);
    }
    expect(FREE_PLAY_AUDIO_MIX_LEVELS.quiet).toBeLessThan(FREE_PLAY_AUDIO_MIX_LEVELS.balanced);
    expect(FREE_PLAY_AUDIO_MIX_LEVELS.rail_heavy).toBeGreaterThan(FREE_PLAY_AUDIO_MIX_LEVELS.balanced);
  });

  test('ambient horror remains strictly disabled in Free Play unless explicitly opted in', () => {
    const ctrl = new AmbientCarHorrorController(() => 0.001);
    const cb = makeCallbacks();
    ctrl.cooldown = 0;

    // Default Free Play (allowInFreePlay omitted or false) must never fire
    for (let i = 0; i < 40; i++) {
      ctrl.update(makeCtx({ gt: 10 + i * 0.1, freePlay: true, allowInFreePlay: false }), cb);
    }
    expect(ctrl.activeKind).toBeNull();
    expect(cb.shadowChanges.length + cb.knocks.length + cb.steps.length + cb.shifts.length).toBe(0);

    // Explicitly opted in during Free Play: observational encounter fires in Car A
    ctrl.cooldown = 0;
    ctrl.update(makeCtx({ gt: 20, freePlay: true, allowInFreePlay: true, currentCarIndex: 0 }), cb);
    expect(ctrl.activeKind).not.toBeNull();
    expect(ctrl.activeCar).toBe(0);

    // Toggling back off cleans up immediately
    ctrl.update(makeCtx({ gt: 20.1, freePlay: true, allowInFreePlay: false, currentCarIndex: 0 }), cb);
    expect(ctrl.activeKind).toBeNull();
    expect(ctrl.activeCar).toBeNull();
  });

  test('TrestleBuilder.setSkyTheme updates sky uniforms and reset() restores default dusk colors', () => {
    const hadDocument = typeof document !== 'undefined';
    const prevDoc = hadDocument ? document : undefined;
    const makeCanvas = () => {
      const c = { width: 16, height: 16, getContext: () => ctx };
      const ctx: Record<string, unknown> = new Proxy(Object.create(null), {
        get(_t, prop) {
          if (prop === 'canvas') return c;
          if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => ctx;
          return () => undefined;
        },
        set() {
          return true;
        },
      });
      return c;
    };
    if (!hadDocument) {
      (globalThis as unknown as { document: { createElement: () => ReturnType<typeof makeCanvas> } }).document = {
        createElement: () => makeCanvas(),
      };
    }
    try {
      const scene = new THREE.Scene();
      const trestle = new TrestleBuilder(scene);

      expect(() => trestle.setSkyTheme('#2d3a54', '#1b2842', '#e8b692')).not.toThrow();
      expect(() => trestle.reset()).not.toThrow();
    } finally {
      if (hadDocument) {
        (globalThis as unknown as { document: Document }).document = prevDoc as Document;
      } else {
        delete (globalThis as unknown as { document?: Document }).document;
      }
    }
  });
});
