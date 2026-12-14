import { describe, it, expect, beforeEach } from 'bun:test';
import * as THREE from 'three';
import {
  clearCampaignCheckpoint,
  hasCampaignCheckpoint,
  isValidCampaignCheckpoint,
  loadCampaignCheckpoint,
  saveCampaignCheckpoint,
} from '../../src/game/campaignCheckpoints';
import { GamepadController } from '../../src/input/gamepadController';
import {
  getWitnessedPassengerCount,
  loadPassengerArchive,
  observePassenger,
  PASSENGER_IDS,
  PASSENGERS,
  passengerIdForTid,
  witnessPassengerMissable,
} from '../../src/game/passengerDossier';
import { PassengerScheduler } from '../../src/game/passengerScheduler';
import { EncounterDirector, SCRIPTED_ENCOUNTERS } from '../../src/game/encounterDirector';
import {
  archetypeForStation,
  buildFloorNewspapersAndGrime,
  buildStationArchitecture,
} from '../../src/graphics/stationArchitecture';
import { ENDING_VIGNETTES, EndingVignettePlayer } from '../../src/game/endingVignettes';
import { ENDING_IDS } from '../../src/game/endings';
import { ACHIEVEMENT_IDS, ACHIEVEMENTS } from '../../src/game/achievements';
import { exportSaveBundle, importSaveBundle } from '../../src/game/saveManager';
import { AudioEngine } from '../../src/audio/audioEngine';
import { practice } from '../../src/game/practice';
import { SEGS } from '../../src/constants';
import type { PersonObject } from '../../src/types';

function makeMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
}

describe('Campaign Act Checkpoints (Phase 3)', () => {
  beforeEach(() => {
    (globalThis as any).localStorage = makeMemoryStorage();
    practice.on = false;
    practice.chapter = 1;
    practice.debugRun = false;
  });

  const sampleCheckpoint = {
    chapter: 2 as const,
    segIdx: 5,
    routeId: 'G' as const,
    nightmare: false,
    rideSeed: 0x12345678,
    rideId: 'ride_test_1',
    san: 74,
    sus: 12,
    peak: 15,
    interventions: 0,
    acc: { correct: 4, fp: 0, miss: 1 },
    trials: [],
    stationLabel: 'Myrtle–Willoughby Avs',
  };

  it('saves, loads, and clears valid Act II/III checkpoints', () => {
    expect(hasCampaignCheckpoint()).toBe(false);
    expect(saveCampaignCheckpoint(sampleCheckpoint)).toBe(true);
    expect(hasCampaignCheckpoint()).toBe(true);
    const loaded = loadCampaignCheckpoint();
    expect(loaded).not.toBeNull();
    expect(loaded!.chapter).toBe(2);
    expect(loaded!.san).toBe(74);
    expect(loaded!.stationLabel).toBe('Myrtle–Willoughby Avs');

    clearCampaignCheckpoint();
    expect(loadCampaignCheckpoint()).toBeNull();
  });

  it('refuses to save in Free Play, Practice chapter, or Debug runs', () => {
    expect(saveCampaignCheckpoint(sampleCheckpoint, { freePlay: true })).toBe(false);
    practice.on = true;
    practice.chapter = 2;
    expect(saveCampaignCheckpoint(sampleCheckpoint)).toBe(false);
    practice.on = false;
    practice.chapter = 1;
    practice.debugRun = true;
    expect(saveCampaignCheckpoint(sampleCheckpoint)).toBe(false);
    expect(hasCampaignCheckpoint()).toBe(false);
  });

  it('rejects malformed checkpoint objects and round-trips through saveManager backup', () => {
    expect(isValidCampaignCheckpoint({ chapter: 4 })).toBe(false);
    expect(saveCampaignCheckpoint(sampleCheckpoint)).toBe(true);
    const storage = (globalThis as any).localStorage;
    const backup = exportSaveBundle(storage);
    storage.clear();
    const res = importSaveBundle(JSON.stringify(backup), storage);
    expect(res.ok).toBe(true);
    expect(loadCampaignCheckpoint()?.rideId).toBe('ride_test_1');
  });
});

describe('Gamepad Controller (Phase 3)', () => {
  function makePad(axes: number[], pressedIndices: number[] = []): Gamepad {
    const buttons = Array.from({ length: 16 }, (_, i) => ({
      pressed: pressedIndices.includes(i),
      touched: pressedIndices.includes(i),
      value: pressedIndices.includes(i) ? 1 : 0,
    }));
    return {
      connected: true,
      axes,
      buttons,
    } as unknown as Gamepad;
  }

  it('filters small stick drift via radial deadzone and applies exponential look', () => {
    const ctrl = new GamepadController();
    const idle = ctrl.poll(0.016, { pads: [makePad([0.05, -0.04, 0.08, 0.06])] });
    expect(idle.connected).toBe(true);
    expect(idle.moveFwd).toBe(0);
    expect(idle.moveRight).toBe(0);
    expect(idle.lookYaw).toBe(0);
    expect(idle.lookPitch).toBe(0);

    const active = ctrl.poll(0.05, { pads: [makePad([0.8, -0.9, 1.0, -0.5])] });
    expect(active.moveFwd).toBeGreaterThan(0.5);
    expect(active.moveRight).toBeGreaterThan(0.4);
    expect(active.lookYaw).toBeLessThan(0);
    expect(active.lookPitch).toBeGreaterThan(0);
  });

  it('fires discrete edge-triggered actions once per press and releases flag on disconnect', () => {
    const ctrl = new GamepadController();
    const f1 = ctrl.poll(0.016, { pads: [makePad([0, 0, 0, 0], [2, 3, 7])] });
    expect(f1.interactPressed).toBe(true);
    expect(f1.cameraTogglePressed).toBe(true);
    expect(f1.flagHeld).toBe(true);
    expect(f1.flagJustPressed).toBe(true);

    // Held on next frame: edge triggers stay false
    const f2 = ctrl.poll(0.016, { pads: [makePad([0, 0, 0, 0], [2, 3, 7])] });
    expect(f2.interactPressed).toBe(false);
    expect(f2.cameraTogglePressed).toBe(false);
    expect(f2.flagHeld).toBe(true);
    expect(f2.flagJustPressed).toBe(false);

    // Disconnected: releases held flag cleanly
    const f3 = ctrl.poll(0.016, { pads: [] });
    expect(f3.connected).toBe(false);
    expect(f3.flagHeld).toBe(false);
    expect(f3.flagJustReleased).toBe(true);
  });
});

describe('Passenger Dossier, Scheduler & Encounter Director (Phase 4)', () => {
  beforeEach(() => {
    (globalThis as any).localStorage = makeMemoryStorage();
    practice.chapter = 1;
    practice.debugRun = false;
  });

  it('defines 8 localized recurring characters and persists observations & missables', () => {
    expect(PASSENGER_IDS.length).toBe(8);
    for (const id of PASSENGER_IDS) {
      const def = PASSENGERS[id];
      expect(def.name.length).toBeGreaterThan(2);
      expect(def.routine.length).toBeGreaterThan(10);
      expect(def.missable.length).toBeGreaterThan(10);
    }
    expect(passengerIdForTid('mom')).toBe('elena_reyes');
    expect(passengerIdForTid('seat6')).toBe('ninth_rider');

    const res = observePassenger('hector_alvarez');
    expect(res.newlyDiscovered).toBe(true);
    expect(res.totalDiscovered).toBe(1);
    expect(witnessPassengerMissable('hector_alvarez')).toBe(true);
    expect(loadPassengerArchive().hector_alvarez?.missableWitnessed).toBe(true);
    expect(getWitnessedPassengerCount()).toBe(1);
  });

  it('schedules boarding/alighting transitions smoothly without breaking home positions', () => {
    const sched = new PassengerScheduler();
    const dummyRider = (tid: string, carIndex: number): PersonObject => {
      const g = new THREE.Group();
      const home = new THREE.Vector3(2, 0, -0.4);
      g.position.copy(home);
      return {
        g,
        head: new THREE.Group(),
        phone: null,
        eyes: [],
        skMat: new THREE.MeshBasicMaterial(),
        skin: 0xffffff,
        tid,
        label: tid,
        home,
        pose: [0, 0],
        carIndex,
      };
    };
    const riders = [dummyRider('pa2', 0), dummyRider('pc1', 2)];
    const arrivals = sched.onArriveStop(5);
    expect(arrivals.some((a) => a.tid === 'pa2' && a.action === 'board')).toBe(true);
    sched.updateDwell(0.5, 0.5, riders);
    expect(riders[0].g.position.z).toBeLessThan(riders[0].home.z);
    sched.onDepartStop(5, riders);
    expect(riders[0].g.position.z).toBeCloseTo(riders[0].home.z, 5);
  });

  it('orchestrates 12 localized scripted encounters with >= 8s braking clearance', () => {
    expect(SCRIPTED_ENCOUNTERS.length).toBe(12);
    for (const enc of SCRIPTED_ENCOUNTERS) {
      expect(enc.title.length).toBeGreaterThan(2);
      expect(enc.cue.length).toBeGreaterThan(4);
      const hasSeg = SEGS.some((s) => s.stop === enc.stop && Boolean(s.b) === Boolean(enc.b));
      expect(hasSeg).toBe(true);
    }

    const director = new EncounterDirector();
    const seg0 = SEGS[0]; // stop 2
    const planned = director.planSegment(seg0);
    expect(planned?.id).toBe('e01_hoyt_departure');

    const fired: string[] = [];
    // Unsafe braking window (< 8s): must skip cleanly without firing
    director.update(15, {
      reducedEffects: false,
      timeUntilBraking: 4,
      onTrigger: (e) => fired.push(e.id),
    });
    expect(fired.length).toBe(0);

    // Safe mid-cruise window on fresh director: fires once
    const director2 = new EncounterDirector();
    director2.planSegment(seg0);
    director2.update(12, {
      reducedEffects: false,
      timeUntilBraking: 14,
      onTrigger: (e) => fired.push(e.id),
    });
    expect(fired).toEqual(['e01_hoyt_departure']);
  });
});

describe('Modular NYC Station Kits & Floor Details (Phase 5)', () => {
  it('maps station names to the 4 NYC archetypes and adds zero PointLights', () => {
    expect(archetypeForStation('Hoyt–Schermerhorn')).toBe('hoyt');
    expect(archetypeForStation('Bedford–Nostrand Avs')).toBe('local');
    expect(archetypeForStation('Metropolitan Av')).toBe('transfer');
    expect(archetypeForStation('Court Sq')).toBe('terminus');

    const scene = new THREE.Scene();
    const arch = buildStationArchitecture();
    const floor = buildFloorNewspapersAndGrime();
    scene.add(arch.root);
    scene.add(floor.group);

    let pointLights = 0;
    scene.traverse((obj) => {
      if (obj instanceof THREE.PointLight) pointLights++;
    });
    expect(pointLights).toBe(0);

    arch.setArchetype('terminus');
    expect(arch.getArchetype()).toBe('terminus');

    floor.setAct(2);
    expect(floor.getAct()).toBe(2);
    expect(floor.getNewspaperInfo().headline).toContain('UNSCHEDULED');
    floor.setAct(3);
    expect(floor.getNewspaperInfo().dateline).toContain('6:52 AM');

    arch.dispose();
    floor.dispose();
    expect(scene.children.length).toBe(0);
  });
});

describe('3D Web Audio Spatialization (Phase 6)', () => {
  it('uses HRTF PannerNode when createPanner is available and falls back to StereoPannerNode', () => {
    const engine = new AudioEngine();
    let createdPanners = 0;
    let createdStereo = 0;
    let listenerPos: number[] = [];

    const mockParam = () => ({
      value: 0,
      setValueAtTime: () => {},
      linearRampToValueAtTime: () => {},
      exponentialRampToValueAtTime: () => {},
      setTargetAtTime: () => {},
      cancelScheduledValues: () => {},
    });

    (engine as any).ac = {
      currentTime: 1,
      listener: {
        setPosition: (x: number, y: number, z: number) => {
          listenerPos = [x, y, z];
        },
        setOrientation: () => {},
      },
      createPanner: () => {
        createdPanners++;
        return {
          panningModel: '',
          distanceModel: '',
          refDistance: 1,
          maxDistance: 10,
          rolloffFactor: 1,
          setPosition: () => {},
          connect: (dest: unknown) => dest,
          disconnect: () => {},
        };
      },
      createStereoPanner: () => {
        createdStereo++;
        return {
          pan: mockParam(),
          connect: (dest: unknown) => dest,
          disconnect: () => {},
        };
      },
    };

    engine.updateListener(1.2, 1.4, -0.5, 0.3, -0.1);
    expect(listenerPos).toEqual([1.2, 1.4, -0.5]);

    const node3d = engine.createSpatialNode({ x: -8, y: 1.5, z: -2 }, -0.5);
    expect(node3d).not.toBeNull();
    expect(createdPanners).toBe(1);

    // Without createPanner -> falls back cleanly to StereoPannerNode
    delete (engine as any).ac.createPanner;
    const fallbackNode = engine.createSpatialNode({ x: 4, y: 1.2, z: 0 }, 0.6);
    expect(fallbackNode).not.toBeNull();
    expect(createdStereo).toBe(1);
  });
});

describe('Staged Ending Vignettes & 16 Achievements (Phase 7)', () => {
  it('defines localized 3-beat staged vignettes for all 8 endings', () => {
    expect(Object.keys(ENDING_VIGNETTES).length).toBe(8);
    const player = new EndingVignettePlayer();
    const cam = new THREE.PerspectiveCamera(68, 1.6, 0.1, 100);
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x000000, 0.04);
    const light = new THREE.PointLight(0xffffff, 1);

    for (const id of ENDING_IDS) {
      const spec = ENDING_VIGNETTES[id];
      expect(spec.heading.length).toBeGreaterThan(3);
      expect(spec.beats.length).toBe(3);
      player.start(id);
      player.update(0.05, cam, scene, [light], false);
      expect(player.getState()?.endingId).toBe(id);
      player.nextBeat();
      expect(player.getState()?.beatIndex).toBe(1);
      player.skip();
      expect(player.getState()?.done).toBe(true);
    }
  });

  it('defines all 16 localized achievements', () => {
    expect(ACHIEVEMENT_IDS.length).toBe(16);
    for (const id of ACHIEVEMENT_IDS) {
      expect(ACHIEVEMENTS[id].title.length).toBeGreaterThan(2);
      expect(ACHIEVEMENTS[id].description.length).toBeGreaterThan(10);
    }
  });
});
