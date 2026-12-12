import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { TrialBuilder } from '../../src/graphics/trialBuilder';
import { GlitchPass } from '../../src/graphics/glitchPass';
import { SubwayCarBuilder } from '../../src/graphics/subwayCarBuilder';
import { BlenderModelLoader } from '../../src/graphics/modelLoader';
import { AudioEngine } from '../../src/audio/audioEngine';
import { EvpAudio } from '../../src/audio/evpAudio';

function installCanvasMock() {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') return () => {};
  const hadDocument = typeof document !== 'undefined';
  const previous = hadDocument ? document : undefined;
  const makeCanvas = () => {
    const c = {
      width: 16,
      height: 16,
      dataset: {} as Record<string, string>,
      getContext: () => ctx,
    };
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
      set() {
        return true;
      },
    });
    return c;
  };
  (globalThis as unknown as { document: { createElement: (tag: string) => ReturnType<typeof makeCanvas> } }).document = {
    createElement: () => makeCanvas(),
  };
  return () => {
    if (hadDocument) {
      (globalThis as unknown as { document: Document }).document = previous as Document;
    } else {
      delete (globalThis as unknown as { document?: Document }).document;
    }
  };
}

describe('Wave 1 Milestone A — Resource Lifecycle & Ownership Reliability', () => {
  test('TrialBuilder.dispose releases geometries, materials, sign textures, and detaches idempotently', () => {
    const restoreCanvas = installCanvasMock();
    try {
      const scene = new THREE.Scene();
      const builder = new TrialBuilder(scene);
      expect(scene.children).toContain(builder.group);
      expect(builder.open.length).toBe(3);

      let disposedGeos = 0;
      let disposedMats = 0;
      let disposedSigns = 0;
      const seenGeo = new Set<THREE.BufferGeometry>();
      const seenMat = new Set<THREE.Material>();
      builder.group.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        if (!seenGeo.has(obj.geometry)) {
          seenGeo.add(obj.geometry);
          obj.geometry.addEventListener('dispose', () => disposedGeos++);
        }
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!seenMat.has(m)) {
            seenMat.add(m);
            m.addEventListener('dispose', () => disposedMats++);
          }
        }
      });
      for (const o of builder.open) {
        o.st.addEventListener('dispose', () => disposedSigns++);
      }

      builder.dispose();
      expect(disposedGeos).toBe(seenGeo.size);
      expect(disposedMats).toBe(seenMat.size);
      expect(disposedSigns).toBe(3);
      expect(builder.open.length).toBe(0);
      expect(builder.group.children.length).toBe(0);
      expect(scene.children).not.toContain(builder.group);

      // Second dispose is strictly idempotent (no double-disposal)
      builder.dispose();
      expect(disposedGeos).toBe(seenGeo.size);
      expect(disposedMats).toBe(seenMat.size);
      expect(disposedSigns).toBe(3);
    } finally {
      restoreCanvas();
    }
  });

  test('GlitchPass.dispose releases render target, shader material, and quad geometry idempotently', () => {
    const stubRenderer = {
      getDrawingBufferSize: (v: THREE.Vector2) => v.set(640, 360),
      initRenderTarget: () => {},
      setRenderTarget: () => {},
      render: () => {},
    } as unknown as THREE.WebGLRenderer;

    const pass = new GlitchPass(stubRenderer);
    let targetDisposed = 0;
    let matDisposed = 0;
    let geoDisposed = 0;
    (pass as any).target.addEventListener('dispose', () => targetDisposed++);
    (pass as any).material.addEventListener('dispose', () => matDisposed++);
    (pass as any).geometry.addEventListener('dispose', () => geoDisposed++);

    pass.dispose();
    expect(targetDisposed).toBe(1);
    expect(matDisposed).toBe(1);
    expect(geoDisposed).toBe(1);
    expect((pass as any).quadScene.children.length).toBe(0);

    // Idempotent repeat dispose
    pass.dispose();
    expect(targetDisposed).toBe(1);
    expect(matDisposed).toBe(1);
    expect(geoDisposed).toBe(1);
  });

  test('SubwayCarBuilder & CharacterBuilder isolate multi-instance resource ownership on dispose', () => {
    const restoreCanvas = installCanvasMock();
    try {
      const sceneA = new THREE.Scene();
      const sceneB = new THREE.Scene();
      const builderA = new SubwayCarBuilder(sceneA);
      const builderB = new SubwayCarBuilder(sceneB);
      builderA.buildScene();
      builderB.buildScene();

      // Collect every material used in sceneB before disposing sceneA
      const sceneBMats = new Set<THREE.Material>();
      builderB.worldGroup.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (Array.isArray(m.material)) m.material.forEach((x) => sceneBMats.add(x));
        else if (m.material) sceneBMats.add(m.material);
      });
      let sceneBDisposedDuringA = 0;
      sceneBMats.forEach((m) => m.addEventListener('dispose', () => sceneBDisposedDuringA++));

      // Disposing instance A must NEVER dispose materials owned by instance B
      builderA.dispose();
      expect(sceneBDisposedDuringA).toBe(0);
      expect(sceneA.children.length).toBe(0);
      expect(sceneB.children.length).toBeGreaterThan(0);

      // Repeat dispose of A is safe and idempotent
      builderA.dispose();
      expect(sceneBDisposedDuringA).toBe(0);

      // Now disposing B cleans up B cleanly
      builderB.dispose();
      expect(sceneBDisposedDuringA).toBe(sceneBMats.size);
      expect(sceneB.children.length).toBe(0);
    } finally {
      restoreCanvas();
    }
  });

  test('BlenderModelLoader cancels async upgrades after unbindPerson and disposes stale custom GLB parses', async () => {
    const loader = new BlenderModelLoader();
    let resolveManifest!: (v: any) => void;
    const manifestGate = new Promise<any>((res) => {
      resolveManifest = res;
    });
    (loader as any).loadManifest = () => manifestGate;
    let applied = 0;
    (loader as any).applyModelToPerson = () => {
      applied++;
    };

    const makePerson = (tid: string) =>
      ({
        tid,
        label: tid,
        g: new THREE.Group(),
        head: new THREE.Group(),
        eyes: [],
        skMat: new THREE.MeshLambertMaterial(),
        skin: 0xd9b89c,
        pose: [0, 0] as [number, number],
        standing: false,
      }) as any;

    const p1 = makePerson('s1');
    const p2 = makePerson('s2');
    loader.bindPerson(p1, { tid: 's1', label: 'P1', x: 0, z: 0 } as any);
    loader.bindPerson(p2, { tid: 's2', label: 'P2', x: 1, z: 0 } as any);
    expect(loader.getBoundPersonCount()).toBe(2);

    // Unbind p1 BEFORE manifest resolves (simulates teardown during async load)
    loader.unbindPerson(p1);
    expect(loader.getBoundPersonCount()).toBe(1);

    // Resolve manifest to null so p2 falls back cleanly and p1 must never apply
    resolveManifest(null);
    await new Promise((r) => setTimeout(r, 10));
    expect(applied).toBe(0);

    // Stale custom GLB parse (isCurrent() === false) must dispose its parsed geometry/material/texture
    const parsedGroup = new THREE.Group();
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial({ map: tex });
    parsedGroup.add(new THREE.Mesh(geo, mat));
    let geoDisp = 0;
    let matDisp = 0;
    let texDisp = 0;
    geo.addEventListener('dispose', () => geoDisp++);
    mat.addEventListener('dispose', () => matDisp++);
    tex.addEventListener('dispose', () => texDisp++);
    (loader as any).parseGLBBuffer = async () => parsedGroup;

    const ok = await loader.loadCustomGLB('mom.glb', new ArrayBuffer(32), {}, () => false);
    expect(ok).toBe(false);
    expect(geoDisp).toBe(1);
    expect(matDisp).toBe(1);
    expect(texDisp).toBe(1);

    loader.unbindPerson(p2);
    expect(loader.getBoundPersonCount()).toBe(0);
  });

  test('AudioEngine disconnects one-shot nodes on end and tears down persistent loops cleanly on dispose', () => {
    const createdNodes: Array<{ disconnected: boolean; stopped: boolean; onended: (() => void) | null }> = [];
    const makeParam = () => ({
      value: 0,
      setValueAtTime: () => {},
      linearRampToValueAtTime: () => {},
      exponentialRampToValueAtTime: () => {},
      setTargetAtTime: () => {},
      cancelScheduledValues: () => {},
    });
    const makeNode = (scheduled = false) => {
      const rec = { disconnected: false, stopped: false, onended: null as (() => void) | null };
      createdNodes.push(rec);
      const n: any = {
        connect: (dest: any) => dest,
        disconnect: () => {
          rec.disconnected = true;
        },
        gain: makeParam(),
        frequency: makeParam(),
        Q: makeParam(),
        pan: makeParam(),
        delayTime: makeParam(),
        threshold: makeParam(),
        knee: makeParam(),
        ratio: makeParam(),
        attack: makeParam(),
        release: makeParam(),
        curve: null,
        oversample: 'none',
        type: 'sine',
        buffer: null,
        loop: false,
      };
      if (scheduled) {
        n.start = () => {};
        n.stop = () => {
          rec.stopped = true;
        };
        Object.defineProperty(n, 'onended', {
          get: () => rec.onended,
          set: (fn) => {
            rec.onended = fn;
          },
        });
      }
      return n;
    };

    let closed = false;
    class FakeAudioContext {
      public sampleRate = 8000;
      public currentTime = 0;
      public state: AudioContextState = 'running';
      public destination = makeNode();
      createGain() { return makeNode(); }
      createBiquadFilter() { return makeNode(); }
      createStereoPanner() { return makeNode(); }
      createWaveShaper() { return makeNode(); }
      createDelay() { return makeNode(); }
      createDynamicsCompressor() { return makeNode(); }
      createConvolver() { return makeNode(); }
      createOscillator() { return makeNode(true); }
      createBufferSource() { return makeNode(true); }
      createBuffer(_c: number, len: number) {
        return { duration: len / this.sampleRate, getChannelData: () => new Float32Array(len) };
      }
      resume() { return Promise.resolve(); }
      suspend() { return Promise.resolve(); }
      close() {
        closed = true;
        this.state = 'closed';
        return Promise.resolve();
      }
    }

    const prevAC = (globalThis as any).AudioContext;
    const prevWin = (globalThis as any).window;
    const winObj = prevWin ?? {};
    (globalThis as any).window = { ...winObj, AudioContext: FakeAudioContext };
    (globalThis as any).AudioContext = FakeAudioContext;

    try {
      const engine = new AudioEngine();
      engine.init(false);
      engine.setOpenAir(0.5);
      engine.gangwayWind(0.5);
      engine.evpUpdate({ raised: true, recording: false, meter: 0.5, lock: null, voice: 0 });
      expect(engine.getEvpAudio()).toBeInstanceOf(EvpAudio);

      // Fire one-shot sounds and verify onended cleans them up
      engine.blip();
      engine.clack();
      expect(engine.getActiveTransientCount()).toBeGreaterThan(0);

      // Trigger natural end on one transient
      const before = engine.getActiveTransientCount();
      const endedTarget = createdNodes.find((n) => typeof n.onended === 'function');
      expect(endedTarget).toBeDefined();
      endedTarget!.onended!();
      expect(engine.getActiveTransientCount()).toBe(before - 1);
      expect(endedTarget!.disconnected).toBe(true);

      // silenceRide stops remaining active transients cleanly
      engine.silenceRide();
      expect(engine.getActiveTransientCount()).toBe(0);

      // dispose closes AudioContext and stops/disconnects persistent loops
      engine.dispose();
      expect(closed).toBe(true);
      expect(engine.getEvpAudio()).toBeNull();
    } finally {
      (globalThis as any).AudioContext = prevAC;
      (globalThis as any).window = prevWin;
    }
  });

  test('A2: silenceRide cancels scheduled ramps and zeroes train ambience buses while preserving shared AudioContext and restoring cleanly on remount', async () => {
    interface TrackedParam {
      value: number;
      target: number;
      cancelCalls: number;
      setValueCalls: number[];
      rampCalls: number[];
      setTargetCalls: number[];
      setValueAtTime: (v: number) => void;
      linearRampToValueAtTime: (v: number) => void;
      exponentialRampToValueAtTime: (v: number) => void;
      setTargetAtTime: (v: number) => void;
      cancelScheduledValues: () => void;
    }
    const makeParam = (): TrackedParam => {
      const p: TrackedParam = {
        value: 0,
        target: 0,
        cancelCalls: 0,
        setValueCalls: [],
        rampCalls: [],
        setTargetCalls: [],
        setValueAtTime(v: number) {
          this.value = v;
          this.target = v;
          this.setValueCalls.push(v);
        },
        linearRampToValueAtTime(v: number) {
          this.target = v;
          this.rampCalls.push(v);
        },
        exponentialRampToValueAtTime(v: number) {
          this.target = v;
          this.rampCalls.push(v);
        },
        setTargetAtTime(v: number) {
          this.target = v;
          this.setTargetCalls.push(v);
        },
        cancelScheduledValues() {
          this.cancelCalls++;
        },
      };
      return p;
    };

    let bufferSourcesCreated = 0;
    let oscillatorsCreated = 0;
    const makeNode = (kind: 'generic' | 'bufferSource' | 'oscillator' = 'generic') => {
      if (kind === 'bufferSource') bufferSourcesCreated++;
      if (kind === 'oscillator') oscillatorsCreated++;
      const n: any = {
        connect: (dest: any) => dest,
        disconnect: () => {},
        gain: makeParam(),
        frequency: makeParam(),
        Q: makeParam(),
        pan: makeParam(),
        delayTime: makeParam(),
        threshold: makeParam(),
        knee: makeParam(),
        ratio: makeParam(),
        attack: makeParam(),
        release: makeParam(),
        curve: null,
        oversample: 'none',
        type: 'sine',
        buffer: null,
        loop: false,
      };
      if (kind !== 'generic') {
        n.start = () => {};
        n.stop = () => {};
        n.onended = null;
      }
      return n;
    };

    let ctxCreations = 0;
    class TrackingAudioContext {
      public sampleRate = 8000;
      public currentTime = 1.0;
      public state: AudioContextState = 'running';
      public destination = makeNode();
      constructor() {
        ctxCreations++;
      }
      createGain() { return makeNode(); }
      createBiquadFilter() { return makeNode(); }
      createStereoPanner() { return makeNode(); }
      createWaveShaper() { return makeNode(); }
      createDelay() { return makeNode(); }
      createDynamicsCompressor() { return makeNode(); }
      createConvolver() { return makeNode(); }
      createOscillator() { return makeNode('oscillator'); }
      createBufferSource() { return makeNode('bufferSource'); }
      createBuffer(_c: number, len: number) {
        return { duration: len / this.sampleRate, getChannelData: () => new Float32Array(len) };
      }
      resume() { return Promise.resolve(); }
      suspend() { return Promise.resolve(); }
      close() {
        this.state = 'closed';
        return Promise.resolve();
      }
    }

    const prevAC = (globalThis as any).AudioContext;
    const prevWin = (globalThis as any).window;
    (globalThis as any).window = { ...(prevWin ?? {}), AudioContext: TrackingAudioContext };
    (globalThis as any).AudioContext = TrackingAudioContext;

    try {
      const engine = new AudioEngine();
      engine.init(false);
      expect(ctxCreations).toBe(1);

      // Simulate active moving train with scheduled ramps, open-air wind, and gangway roar
      engine.setBedLevel(1.0, 0.5);
      engine.setMasterLevel(0.85, 0.5);
      engine.updateTrainSpeed(0.95);
      engine.setOpenAir(0.8);
      engine.gangwayWind(0.7);
      const persistentBeforeUnmount = (engine as any).persistentSources.length;

      // Unmount path calls silenceRide()
      engine.silenceRide();
      expect(engine.isRideSilenced()).toBe(true);
      expect(engine.getAudioContext()?.state).toBe('running'); // shared context preserved

      // Every continuous train ambience gain must be cancelled and snapped to 0
      const masterGain = (engine as any).masterGain.gain as TrackedParam;
      const bedGain = (engine as any).bedGain.gain as TrackedParam;
      const rumbleGain = (engine as any).rumbleGain.gain as TrackedParam;
      const openAirGain = (engine as any).openAirGain.gain as TrackedParam;
      const gangwayRoarGain = (engine as any).gangwayRoarGain.gain as TrackedParam;
      expect(masterGain.value).toBe(0);
      expect(masterGain.target).toBe(0);
      expect(masterGain.cancelCalls).toBeGreaterThan(0);
      expect(bedGain.value).toBe(0);
      expect(bedGain.target).toBe(0);
      expect(bedGain.cancelCalls).toBeGreaterThan(0);
      expect(rumbleGain.value).toBe(0);
      expect(rumbleGain.target).toBe(0);
      expect(openAirGain.value).toBe(0);
      expect(openAirGain.target).toBe(0);
      expect(gangwayRoarGain.value).toBe(0);
      expect(gangwayRoarGain.target).toBe(0);

      // Stray speed/wind/openAir calls while unmounted must NOT wake ambience
      engine.updateTrainSpeed(1.0);
      engine.gangwayWind(0.9);
      engine.setOpenAir(0.9);
      expect(rumbleGain.target).toBe(0);
      expect(openAirGain.target).toBe(0);
      expect(gangwayRoarGain.target).toBe(0);

      // Remount re-invokes init() and starts a new ride -> no duplicate sources, ambience cleanly restores
      const sourcesBeforeRemount = bufferSourcesCreated + oscillatorsCreated;
      engine.init(false);
      expect(ctxCreations).toBe(1);
      expect((engine as any).persistentSources.length).toBe(persistentBeforeUnmount);
      expect(bufferSourcesCreated + oscillatorsCreated).toBe(sourcesBeforeRemount);

      const { settings } = await import('../../src/settings');
      const prevGameVol = settings.get().gameVolume;
      const prevMusicVol = settings.get().musicVolume;
      settings.set({ gameVolume: 0.7, musicVolume: 0.5 });
      engine.restoreRideAmbience(0.85, 1.0, 0.25);
      expect(engine.isRideSilenced()).toBe(false);
      expect(masterGain.target).toBeCloseTo(0.85, 3);
      expect(bedGain.target).toBeCloseTo(1.0, 3);
      expect((engine as any).gameVol.gain.target).toBeCloseTo(0.7, 3);

      // Respects mute setting on restore
      engine.setMute(true);
      engine.silenceRide();
      engine.restoreRideAmbience(0.85, 1.0, 0.25);
      expect((engine as any).outGain.gain.target).toBe(0);

      settings.set({ gameVolume: prevGameVol, musicVolume: prevMusicVol });
      engine.dispose();
    } finally {
      (globalThis as any).AudioContext = prevAC;
      (globalThis as any).window = prevWin;
    }
  });
});

