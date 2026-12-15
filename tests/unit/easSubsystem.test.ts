import { describe, expect, test, beforeEach, afterEach } from 'bun:test';
import * as THREE from 'three';
import {
  EAS_ARCHIVE_KEY,
  EAS_FRAGMENTS,
  EAS_RECONSTRUCTION_SECRET,
  EAS_VARIANTS,
  EAS_VARIANT_IDS,
  EasDirector,
  getEasReconstructionCount,
  loadEasArchive,
} from '../../src/game/easManager';
import { fillRoute } from '../../src/game/routeText';
import { routeManager } from '../../src/game/routeManager';
import { settings, PROGRESS_KEYS } from '../../src/settings';
import { evp, EVP_SIGNALS } from '../../src/game/evpManager';
import { exportSaveBundle, importSaveBundle } from '../../src/game/saveManager';
import { SubwayCarBuilder } from '../../src/graphics/subwayCarBuilder';
import { EasAudio, EAS_SAFE_FREQS } from '../../src/audio/easAudio';

beforeEach(() => {
  localStorage.clear();
  settings.resetAccessibility();
  settings.set({ easWarningVolume: 0.85, screenEffects: 'full' });
  routeManager.setRoute('G');
  evp.newRun();
});

afterEach(() => {
  routeManager.setRoute('G');
  localStorage.clear();
});

describe('EAS variant catalog & route text', () => {
  test('all 8 EAS variants have complete 4-phase scripts, 90-180s duration, and clean route placeholders', () => {
    expect(EAS_VARIANT_IDS.length).toBe(8);
    expect(EAS_FRAGMENTS.length).toBe(5);
    expect(EAS_RECONSTRUCTION_SECRET.length).toBeGreaterThan(80);

    for (const routeId of ['G', 'L', '7'] as const) {
      routeManager.setRoute(routeId);
      for (const id of EAS_VARIANT_IDS) {
        const v = EAS_VARIANTS[id];
        expect(v.durationSec).toBeGreaterThanOrEqual(90);
        expect(v.durationSec).toBeLessThanOrEqual(180);
        for (const beat of [v.phase2, v.phase3, v.phase4]) {
          expect(beat.header.length).toBeGreaterThan(3);
          expect(beat.meta.length).toBeGreaterThan(3);
          expect(beat.lines.length).toBeGreaterThanOrEqual(3);
          for (const line of beat.lines) {
            expect(fillRoute(line)).not.toMatch(/\{\w+\}/);
          }
          expect(fillRoute(beat.ledMarquee)).not.toMatch(/\{\w+\}/);
        }
        expect(fillRoute(v.carAMarquee)).not.toMatch(/\{\w+\}/);
        expect(fillRoute(v.carACaption)).not.toMatch(/\{\w+\}/);
        expect(fillRoute(v.carCMarquee)).not.toMatch(/\{\w+\}/);
        expect(fillRoute(v.carCCaption)).not.toMatch(/\{\w+\}/);
      }
    }
  });
});

describe('EasDirector scheduling and 4-phase Civil Emergency lifecycle', () => {
  test('schedules Civil Emergency in mid-to-late Story Mode only (never Free Play, Tutorial, or False Stop)', () => {
    const dir = new EasDirector();
    expect(dir.planSegment({ stop: 8, freePlay: true })).toBe(false);
    expect(dir.planSegment({ stop: 8, tutorial: true })).toBe(false);
    expect(dir.planSegment({ stop: 8, isFalseStop: true })).toBe(false);
    expect(dir.planSegment({ stop: 8, isB: true })).toBe(false);
    expect(dir.planSegment({ stop: 4, freePlay: false })).toBe(false);
    expect(dir.planSegment({ stop: 8, freePlay: false, seedHash: 2 })).toBe(true);
  });

  test('runs through all 4 Civil Emergency phases into lingering-phone aftermath', () => {
    const dir = new EasDirector();
    expect(dir.triggerVariant('civil_emergency')).toBe(true);

    const seenPhases = new Set<string>();
    const phoneBursts: number[] = [];
    const warningTones: number[] = [];
    const speakPhases: number[] = [];
    let cutPaSeen = false;
    let slowedDown = false;
    let redLedSeen = false;
    let amberLedSeen = false;
    let windowsBlackSeen = false;
    let strangerSeen = false;
    let stareSeen = false;
    let blackoutOffSeen = false;
    let blackoutRestoreSeen = false;
    let completed = false;
    let lingeringPhone = false;

    for (let step = 0; step < 300; step++) {
      const out = dir.update(0.5, {
        segStop: 8,
        segElapsed: 12 + step * 0.5,
        inCruise: true,
        carIndex: 1,
        playerSeated: false,
        flashingAllowed: true,
        freePlay: false,
      });
      seenPhases.add(out.phase);
      if (out.phoneBurstIndex >= 0) phoneBursts.push(out.phoneBurstIndex);
      if (out.cutConductorPa) cutPaSeen = true;
      if (out.playWarningTone > 0) warningTones.push(out.playWarningTone);
      if (out.speakPhase > 0) speakPhases.push(out.speakPhase);
      if (out.speedScale < 0.5) slowedDown = true;
      if (out.ledMode === 'eas_red' && out.ledText?.includes('CIVIL EMERGENCY')) redLedSeen = true;
      if (out.ledMode === 'eas_amber' && out.ledText?.includes('DISREGARD')) amberLedSeen = true;
      if (out.windowsBlack) windowsBlackSeen = true;
      if (out.strangerVisible) strangerSeen = true;
      if (out.passengersStareAtPlayer) stareSeen = true;
      if (out.blackoutEdge === 'off') blackoutOffSeen = true;
      if (out.blackoutEdge === 'restore') blackoutRestoreSeen = true;
      if (out.completedNow) {
        completed = true;
        lingeringPhone = out.lingeringPhoneAlert;
        break;
      }
    }

    expect(seenPhases.has('phase1_interruption')).toBe(true);
    expect(seenPhases.has('phase2_broadcast')).toBe(true);
    expect(seenPhases.has('phase3_contradiction')).toBe(true);
    expect(seenPhases.has('phase4_realization')).toBe(true);
    expect(seenPhases.has('aftermath')).toBe(true);
    expect(phoneBursts).toEqual([0, 1, 2, 3, 4, 5]);
    expect(cutPaSeen).toBe(true);
    expect(warningTones).toEqual([1, 2, 3]);
    expect(speakPhases).toEqual([2, 3, 4]);
    expect(slowedDown).toBe(true);
    expect(redLedSeen).toBe(true);
    expect(amberLedSeen).toBe(true);
    expect(windowsBlackSeen).toBe(true);
    expect(strangerSeen).toBe(true);
    expect(stareSeen).toBe(true);
    expect(blackoutOffSeen).toBe(true);
    expect(blackoutRestoreSeen).toBe(true);
    expect(completed).toBe(true);
    expect(lingeringPhone).toBe(true);
  });

  test('interactive player actions unlock all 5 reconstruction fragments, alternate car broadcast, and EVP tape', () => {
    const dir = new EasDirector();
    dir.triggerVariant('civil_emergency');

    // Advance into Phase 2 while seated
    let frame = dir.update(20, {
      segStop: 8,
      segElapsed: 30,
      inCruise: true,
      carIndex: 1,
      playerSeated: true,
      flashingAllowed: true,
      freePlay: false,
    });
    expect(frame.phase).toBe('phase2_broadcast');
    expect(dir.seatedDuringPhase2).toBe(true);
    expect(dir.notifyRemainSeated()).toBe(true);
    expect(dir.notifyRemainSeated()).toBe(false); // once per encounter
    expect(dir.notifyDisplayPhotographed()).toBe(true);
    expect(dir.notifyBroadcastRecorded()).toBe(true);

    // Move into Car A during Phase 2 -> alternate quarantine broadcast
    frame = dir.update(1, {
      segStop: 8,
      segElapsed: 31,
      inCruise: true,
      carIndex: 0,
      playerSeated: false,
      flashingAllowed: true,
      freePlay: false,
    });
    expect(frame.ledText).toContain('CAR A OVERRIDE');
    expect(dir.notifyCarChange(0)).toBe(true);

    // Advance into Phase 3 (contradiction)
    frame = dir.update(34, {
      segStop: 8,
      segElapsed: 65,
      inCruise: true,
      carIndex: 1,
      playerSeated: false,
      flashingAllowed: true,
      freePlay: false,
    });
    expect(frame.phase).toBe('phase3_contradiction');
    expect(dir.notifyContradictionFollowed()).toBe(true);
    expect(dir.notifyWindowLook()).toBe(true);
    expect(dir.notifyApproachStranger()).toBe(true);

    // Next update shows window entity briefly
    frame = dir.update(0.2, {
      segStop: 8,
      segElapsed: 65.2,
      inCruise: true,
      carIndex: 1,
      playerSeated: false,
      flashingAllowed: true,
      freePlay: false,
    });
    expect(frame.windowEntityVisible).toBe(true);

    // Persistent archive holds Civil Emergency + all 5 fragments
    const archive = loadEasArchive();
    expect(archive.encounteredVariants.civil_emergency?.count).toBe(1);
    expect(getEasReconstructionCount(archive)).toBe(5);

    // EVP active EAS capture records the special corrupted EAS tape
    expect(EVP_SIGNALS.some((s) => s.id === 'eas-civil-emergency')).toBe(true);
    evp.hasRecorder = true;
    evp.raise();
    evp.setRecording(true);
    let captured = null;
    for (let i = 0; i < 40; i++) {
      captured = evp.recordActiveEas(0.1, i * 0.1, 'Stop 8', 8);
      if (captured) break;
    }
    expect(captured?.signalId).toBe('eas-civil-emergency');
  });

  test('Free Play EAS encounters do not write persistent archive progress', () => {
    const dir = new EasDirector();
    dir.triggerVariant('missing_person', { freePlay: true });
    dir.update(20, {
      segStop: 8,
      segElapsed: 30,
      inCruise: true,
      carIndex: 1,
      playerSeated: false,
      flashingAllowed: true,
      freePlay: true,
    });
    dir.notifyDisplayPhotographed({ freePlay: true });
    const archive = loadEasArchive();
    expect(Object.keys(archive.encounteredVariants).length).toBe(0);
    expect(getEasReconstructionCount(archive)).toBe(0);
  });
});

describe('EAS accessibility settings, save backup, and 3D scene budget', () => {
  test('accessibility toggles clamp warning volume and respect reduced screen effects', () => {
    settings.set({ easWarningVolume: 1.5 });
    expect(settings.get().easWarningVolume).toBe(1);
    settings.set({ easWarningVolume: -0.2 });
    expect(settings.get().easWarningVolume).toBe(0);

    settings.set({ screenEffects: 'full', easFlashingLights: true });
    expect(settings.effectiveEasFlashing()).toBe(true);
    settings.set({ easFlashingLights: false });
    expect(settings.effectiveEasFlashing()).toBe(false);
    settings.set({ easFlashingLights: true, screenEffects: 'reduced' });
    expect(settings.effectiveEasFlashing()).toBe(false);
  });

  test('gtrain-eas is included in PROGRESS_KEYS and round-trips through save backup export/import', () => {
    expect(PROGRESS_KEYS).toContain(EAS_ARCHIVE_KEY);
    const dir = new EasDirector();
    dir.triggerVariant('civil_emergency');
    dir.update(20, {
      segStop: 8,
      segElapsed: 30,
      inCruise: true,
      carIndex: 1,
      playerSeated: false,
      flashingAllowed: true,
      freePlay: false,
    });
    dir.notifyDisplayPhotographed();

    const bundle = exportSaveBundle();
    expect(bundle.data[EAS_ARCHIVE_KEY]).toBeDefined();

    settings.eraseProgress();
    expect(localStorage.getItem(EAS_ARCHIVE_KEY)).toBeNull();

    const res = importSaveBundle(JSON.stringify(bundle));
    expect(res.ok).toBe(true);
    expect(getEasReconstructionCount()).toBe(1);
  });

  test('SubwayCarBuilder EAS props use zero PointLights, zero MeshStandardMaterial, and dispose cleanly', () => {
    const hadDocument = typeof document !== 'undefined';
    const prevDoc = hadDocument ? document : undefined;
    const makeCanvas = () => {
      const c = { width: 16, height: 16, dataset: {} as Record<string, string>, getContext: () => ctx };
      const ctx: Record<string, unknown> = new Proxy(Object.create(null), {
        get(_t, prop) {
          if (prop === 'canvas') return c;
          if (prop === 'measureText') return () => ({ width: 80 });
          if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => ctx;
          if (prop === 'createImageData') {
            return (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
          }
          return () => undefined;
        },
        set: () => true,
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
      const builder = new SubwayCarBuilder(scene, 1);
      builder.buildScene();

      expect(builder.easProps).not.toBeNull();
      expect(builder.easProps!.ledDisplayAnchors.length).toBeGreaterThanOrEqual(6);

      let easLights = 0;
      let easStandardMats = 0;
      builder.easProps!.group.traverse((obj) => {
        if ((obj as THREE.Light).isLight) easLights++;
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            if (m instanceof THREE.MeshStandardMaterial) easStandardMats++;
          }
        }
      });
      expect(easLights).toBe(0);
      expect(easStandardMats).toBe(0);

      builder.setLedSign('CIVIL EMERGENCY MESSAGE *** ', 'eas_red', 48);
      builder.setAdFlicker(0.6);
      builder.setAdFlicker(0);
      builder.dispose();
      expect(scene.children.length).toBe(0);
    } finally {
      if (hadDocument) {
        (globalThis as unknown as { document: Document }).document = prevDoc as Document;
      } else {
        delete (globalThis as unknown as { document?: Document }).document;
      }
    }
  });

  test('EasAudio synthesizes harsh broadcast bursts, dual-tone sustain, and EOM sign-off with strictly non-FCC frequencies', () => {
    const fccRestricted = [853, 960, 1562.5, 2083.3];
    const allSafe = [
      EAS_SAFE_FREQS.dataMarkHz,
      EAS_SAFE_FREQS.dataSpaceHz,
      ...EAS_SAFE_FREQS.attentionTier1,
      ...EAS_SAFE_FREQS.attentionTier2,
      ...EAS_SAFE_FREQS.attentionTier3,
    ];
    for (const f of allSafe) {
      for (const bad of fccRestricted) {
        expect(Math.abs(f - bad)).toBeGreaterThan(25);
      }
    }
    expect(EAS_SAFE_FREQS.dataBaud).not.toBeCloseTo(520.833, 0);

    let startedSources = 0;
    const mkParam = () => ({
      setValueAtTime: () => {},
      linearRampToValueAtTime: () => {},
      exponentialRampToValueAtTime: () => {},
    });
    const mkNode = () => ({
      connect: () => {},
      disconnect: () => {},
      start: () => {
        startedSources++;
      },
      stop: () => {},
      onended: null as (() => void) | null,
      frequency: mkParam(),
      Q: mkParam(),
      gain: mkParam(),
      pan: mkParam(),
      positionX: mkParam(),
      positionY: mkParam(),
      positionZ: mkParam(),
      type: 'sine',
      curve: null as Float32Array | null,
      buffer: null as AudioBuffer | null,
      loop: false,
    });
    const mockAc = {
      currentTime: 0,
      sampleRate: 44100,
      createOscillator: () => mkNode(),
      createBiquadFilter: () => mkNode(),
      createGain: () => mkNode(),
      createStereoPanner: () => mkNode(),
      createWaveShaper: () => mkNode(),
      createBufferSource: () => mkNode(),
      createBuffer: (_ch: number, len: number) => {
        const arr = new Float32Array(len);
        return { getChannelData: () => arr };
      },
    } as unknown as AudioContext;

    const easAudio = new EasAudio(mockAc, mkNode() as unknown as AudioNode, null);
    easAudio.playPhoneAlert(undefined, -0.3, 0.1);
    easAudio.playWarningTone(1);
    easAudio.playEndOfMessage();
    expect(startedSources).toBeGreaterThanOrEqual(12);
    easAudio.stopAll();
  });
});
