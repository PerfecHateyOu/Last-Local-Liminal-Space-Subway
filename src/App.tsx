/**
 * LAST LOCAL
 * Main Application Component tying Three.js render loop with React HUD,
 * sanity tier filters, and full game flow.
 */
import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { GameEngine } from './game/gameState';
import { audioEngine } from './audio/audioEngine';
import { settings, useSettings } from './settings';
import { ECHOES, loadEchoArchive } from './game/echoes';
import { loadRideReports } from './game/rideReports';
import { EchoModal } from './components/EchoModal';
import { practice } from './game/practice';
import { pointerLock } from './input/pointerLock';
import { syncPaSeen } from './ui/paBoardModel';
import { KeyLook, limitYaw } from './input/keyLook';
import { matchesAction } from './input/keyBindings';
import { gamepadController } from './input/gamepadController';
import { evp } from './game/evpManager';
import { passengerBehavior } from './game/passengerBehavior';
import { enterFullscreen, isFullscreen, leftFullscreenOnRequest, onFullscreenChange } from './ui/fullscreen';
import { resolveEnding, ENDINGS } from './game/endings';
import type { CampaignCheckpoint } from './game/campaignCheckpoints';
import { shakeCoverScale, SHAKE_BLEED_PX } from './graphics/shakeCover';
import { haptics } from './game/haptics';
import { GlitchPass } from './graphics/glitchPass';
import { AdaptiveGraphicsGovernor, detectSoftwareWebGL, probeSoftwareWebGL } from './graphics/adaptiveGraphics';
import { ensureSaveCompatibility } from './game/saveManager';
import { modelLoader } from './graphics/modelLoader';
import { HUD } from './components/HUD';
import { StartScreen } from './components/StartScreen';
import { TutorialCoach } from './components/TutorialCoach';
import { tutorialSeen } from './game/tutorial';
import { ReportScreen } from './components/ReportScreen';
import { SettingsPanel } from './components/SettingsPanel';
import { PauseScreen } from './components/PauseScreen';
import { CutsceneOverlay } from './components/CutsceneOverlay';
import { PolaroidViewfinder } from './components/PolaroidViewfinder';
import { PolaroidAlbum } from './components/PolaroidAlbum';
import { RouteSelector } from './components/RouteSelector';
import { FreePlayDock } from './components/FreePlayDock';
import { polaroidManager } from './game/polaroidManager';
import { routeManager } from './game/routeManager';
import { RunHistoryRecord } from './types';

// Touch = the primary pointer is coarse. Touchscreen laptops report touch points too,
// but they have a mouse or trackpad and should get pointer lock and desktop tuning.
// Screen tearing is skipped entirely for players who ask the OS for reduced motion.

const IS_TOUCH =
  typeof window !== 'undefined' &&
  (matchMedia('(pointer: coarse)').matches ||
    ('ontouchstart' in window && !matchMedia('(pointer: fine)').matches));

// With the viewfinder up on touch: a touch shorter and stiller than this is a tap (snap a
// photo); anything longer or further is a drag (aim the camera).
const TAP_MAX_MOVE_PX = 12;
const TAP_MAX_MS = 350;

// The engine notifies React on discrete events only. These HUD values change every frame,
// so refresh at ~30 Hz while any of them is on screen.
const HUD_REFRESH_MS = 33;
/** Seconds without input before the HUD's non-essential parts dim (see hudIdle). */
const HUD_IDLE_S = 6;

/**
 * The HUD can rest: nothing is asking for the player (no prompt, restraint, live hint, held flag
 * or raised camera or recorder, the same signals that keep the HUD refreshing live) and they
 * haven't touched anything for a while. Its station card, tools and key hints then dim to 40%
 * (index.css, .hud-dim), which suits the empty car.
 */
function hudIdle(G: GameEngine, quietFor: number, paBoardOpen = false): boolean {
  if (G.paused || G.phase === 'menu' || G.phase === 'end' || G.cutsceneActive || G.activeEcho) return false;
  if (quietFor < HUD_IDLE_S || hudNeedsLiveRefresh(G, paBoardOpen)) return false;
  return !G.subHtml && !G.paText && !G.tutorial && !polaroidManager.isViewfinderOpen && !polaroidManager.isAlbumOpen;
}

function hudNeedsLiveRefresh(G: GameEngine, paBoardOpen = false): boolean {
  if (G.paused || G.phase === 'menu' || G.phase === 'end') return false;
  return (
    G.cutsceneActive ||
    !!G.seatAction ||
    G.flagHeld ||
    G.flagProg > 0 ||
    evp.raised ||
    !!G.choice ||
    !!G.restraint ||
    G.debug ||
    G.GT < G.hintUntil ||
    G.doorTickCaption ||
    G.GT < G.visualCueUntil ||
    G.GT - G.notedT < 0.7 ||
    !G.shutterReady || // the shutter button shows EJECTING until the print is out
    paBoardOpen // the board's ride clock and suspicion meter move while it is open
  );
}

export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [, setTick] = useState(0);
  const [phase, setPhase] = useState<'menu' | 'intro' | 'ride' | 'stop' | 'haven' | 'trial' | 'end'>('menu');
  const [paused, setPaused] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [runsHistory, setRunsHistory] = useState<RunHistoryRecord[]>([]);
  // Settings panel (over the start screen or the pause menu). The ref lets the key handler see it.
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsOpenRef = useRef(false);
  settingsOpenRef.current = settingsOpen;
  const [routeSelectorOpen, setRouteSelectorOpen] = useState(false);
  const routeSelectorOpenRef = useRef(false);
  routeSelectorOpenRef.current = routeSelectorOpen;

  // PA board panel (B, or the HUD's PA Board button). The ref lets the key handler and the
  // idle timer see it; paBoardSeenRef is the last announcement seq the player had on screen.
  const [paBoardOpen, setPaBoardOpen] = useState(false);
  const paBoardOpenRef = useRef(false);
  paBoardOpenRef.current = paBoardOpen;
  const paBoardSeenRef = useRef(0);

  // Held arrow keys; the render loop turns the view while they're down.
  const keyLookRef = useRef(new KeyLook());
  const keysDownRef = useRef<{ w: boolean; a: boolean; s: boolean; d: boolean }>({
    w: false,
    a: false,
    s: false,
    d: false,
  });
  // Movement keys forgotten with the look keys. A repeat of the same hold stays ignored.
  const forgottenMoveRef = useRef(new Set<string>());
  // Forget held look and movement keys (pause, lost focus): their key-ups may never arrive.
  const releaseHeldKeys = useCallback(() => {
    keyLookRef.current.clear();
    const down = keysDownRef.current;
    const forgotten = forgottenMoveRef.current;
    if (down.w) forgotten.add('KeyW');
    if (down.a) forgotten.add('KeyA');
    if (down.s) forgotten.add('KeyS');
    if (down.d) forgotten.add('KeyD');
    keysDownRef.current = { w: false, a: false, s: false, d: false };
    engineRef.current?.setMoveInput(0, 0);
    evp.setRecording(false);
  }, []);

  // Turning "Debug overlay (spoilers)" on mid-ride (pause > Settings) shows it at once and makes
  // the ride a debug run; turning it off hides it, but the ride stays a debug run.
  useEffect(() => {
    let was = settings.get().debugOverlay;
    return settings.subscribe(() => {
      const on = settings.get().debugOverlay;
      if (on === was) return;
      was = on;
      const G = engineRef.current;
      if (!G) return;
      G.debug = on;
      if (on && G.phase !== 'menu') practice.debugRun = true;
      triggerUpdate();
    });
  }, []);

  useEffect(() => {
    if (phase !== 'menu' && !paused) setSettingsOpen(false);
    // The board closes with the ride (menu, report) like the other overlays.
    if (phase === 'menu' || phase === 'end') setPaBoardOpen(false);
    // The route selector opens mid-ride (L or the HUD), so it stays up while the train runs and
    // closes when the train stops or the ride ends: the doors, the Haven, a Trial and the report need you.
    if (phase !== 'intro' && phase !== 'ride') setRouteSelectorOpen(false);
  }, [phase, paused]);

  useEffect(() => {
    evp.onChange = () => setTick((t) => t + 1);
    return () => {
      evp.onChange = undefined;
    };
  }, []);

  useEffect(() => {
    polaroidManager.onStateChanged = () => {
      setTick((t) => t + 1);
    };
    return () => {
      polaroidManager.onStateChanged = undefined;
    };
  }, []);

  // Tier visual filter values
  const [tierStyle, setTierStyle] = useState({
    filter: 'none',
    vignetteOpacity: 0.55,
  });

  const isTouch = IS_TOUCH;

  // Re-render helper
  const triggerUpdate = useCallback(() => {
    setTick((t) => t + 1);
    if (engineRef.current) {
      setPhase(engineRef.current.phase);
      setPaused(engineRef.current.paused);
      setIsMuted(audioEngine.getMuted());

      // Update tier post-processing CSS filters
      const t = engineRef.current.tier;
      if (t === 0) {
        setTierStyle({ filter: 'none', vignetteOpacity: 0.55 });
      } else if (t === 1) {
        setTierStyle({ filter: 'saturate(0.8) contrast(1.04)', vignetteOpacity: 0.62 });
      } else if (t === 2) {
        setTierStyle({ filter: 'saturate(0.55) contrast(1.1) hue-rotate(-8deg)', vignetteOpacity: 0.72 });
      } else {
        setTierStyle({ filter: 'saturate(0.3) contrast(1.18) sepia(0.18)', vignetteOpacity: 0.85 });
      }
    }
  }, []);

  const requestLock = useCallback(() => {
    if (isTouch || engineRef.current?.cutscene?.interactive) return;
    const canvas = containerRef.current?.querySelector('canvas');
    // Raw mouse input when it's on and supported; failures show "Click to look around".
    pointerLock.lock(canvas);
  }, [isTouch]);

  // Every pause path (Esc, P, tab switch, pause button) goes through here so held inputs
  // are released and the restraint gets its grace period on resume.
  const pauseGame = useCallback(() => {
    const G = engineRef.current;
    if (!G || G.paused) return;
    setPaBoardOpen(false); // the board closes with the ride; B reopens it on resume
    G.pause();
    if (!G.paused) return; // menu or report: nothing to pause
    haptics.stop();
    releaseHeldKeys();
    if (document.hidden) {
      // Tab switched away: silence everything; music starts when the player comes back.
      audioEngine.suspend();
    } else {
      // Game audio and the ride's music fade out; the clean pause tune fades in.
      audioEngine.enterPause();
    }
    // Free the cursor so the Resume button can be clicked.
    pointerLock.unlock();
    pointerLock.clearHint();
    if (containerRef.current) containerRef.current.style.transform = '';
    triggerUpdate();
  }, [triggerUpdate, releaseHeldKeys]);

  const resumeGame = useCallback(() => {
    const G = engineRef.current;
    if (!G || !G.paused) return;
    G.resume();
    audioEngine.wake();
    audioEngine.exitPause();
    requestLock();
    triggerUpdate();
  }, [requestLock, triggerUpdate]);

  // Initialize Three.js scene & Game Engine
  useEffect(() => {
    ensureSaveCompatibility();
    if (!containerRef.current) return;

    const preSoftGl = probeSoftwareWebGL();
    const renderer = new THREE.WebGLRenderer({
      antialias: !preSoftGl,
      powerPreference: 'high-performance',
    });
    let lastQuality = settings.get().graphicsQuality;
    const isSoftwareGl = preSoftGl || detectSoftwareWebGL(renderer);
    const governor = new AdaptiveGraphicsGovernor({
      mode: lastQuality,
      isTouch,
      devicePixelRatio: window.devicePixelRatio || 1,
      isSoftwareGl,
    });
    const initialGraphics = governor.getState();
    renderer.setPixelRatio(initialGraphics.pixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    containerRef.current.appendChild(renderer.domElement);
    const canvas = renderer.domElement;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x030403);
    scene.fog = new THREE.Fog(0x040504, 9, 30);

    const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.08, 90);
    camera.rotation.order = 'YXZ';

    // Track whether the current paused state has already rendered one settled frame (drops GPU to 0% while paused).
    let pausedFrameRendered = false;

    // Base field of view; breathing narrows it slightly from here each frame.
    let baseFov = 68;
    const fit = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (!w || !h) return;
      const aspect = w / h;
      camera.aspect = aspect;
      baseFov = aspect < 1 ? 88 : 68;
      camera.fov = baseFov;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      pausedFrameRendered = false;
    };
    fit();
    window.addEventListener('resize', fit);

    // Create Engine instance
    const engine = new GameEngine(scene, camera, renderer, isTouch);
    engine.carBuilder.applyGraphicsQuality(initialGraphics.propDetail);
    // Pre-compile WebGL shader programs once on hardware GPUs so the first gameplay pan never hitches.
    if (!isSoftwareGl) {
      try {
        renderer.compile(scene, camera);
      } catch {
        /* ignore in stubbed environments */
      }
    }
    const glitchPass = new GlitchPass(renderer, { samples: isSoftwareGl || isTouch ? 0 : 4 });
    // Registered after fit, so the renderer has its new size when the glitch target follows it.
    const fitGlitch = () => glitchPass.syncSize();
    window.addEventListener('resize', fitGlitch);
    let orientationTimers: number[] = [];
    const clearOrientationTimers = () => {
      orientationTimers.forEach((timer) => window.clearTimeout(timer));
      orientationTimers = [];
    };
    const handleOrientationChange = () => {
      clearOrientationTimers();
      orientationTimers = [120, 450].map((delay) =>
        window.setTimeout(() => {
          fit();
          fitGlitch();
        }, delay)
      );
    };
    window.addEventListener('orientationchange', handleOrientationChange);
    const applyGraphicsState = (state: { pixelRatio: number; propDetail: 'low' | 'medium' | 'high' }) => {
      renderer.setPixelRatio(state.pixelRatio);
      renderer.setSize(window.innerWidth, window.innerHeight);
      glitchPass.syncSize();
      engine.carBuilder.applyGraphicsQuality(state.propDetail);
      pausedFrameRendered = false;
    };
    const unsubscribeQuality = settings.subscribe(() => {
      const nextQuality = settings.get().graphicsQuality;
      if (nextQuality === lastQuality) return;
      lastQuality = nextQuality;
      applyGraphicsState(governor.setMode(nextQuality));
    });
    engineRef.current = engine;

    // WebGL context loss / restoration hardening: pause cleanly and avoid black-screen crashes
    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
      if (engine.phase !== 'menu' && engine.phase !== 'end' && !engine.paused) {
        engine.paused = true;
        setPaused(true);
      }
      audioEngine.suspend();
      triggerUpdate();
    };
    const handleContextRestored = () => {
      setContextLost(false);
      fit();
      applyGraphicsState(governor.getState());
      glitchPass.syncSize();
      pausedFrameRendered = false;
      triggerUpdate();
    };
    canvas.addEventListener('webglcontextlost', handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', handleContextRestored, false);

    // Test builds only (vite build --mode test): expose internals to the Playwright suite.
    // MODE is replaced at build time, so production bundles don't contain this.
    if (import.meta.env.MODE === 'test') {
      Object.assign(window, { __G: engine, __A: audioEngine, __S: settings, __R: { renderer, scene, camera, glitchPass }, __shakeCoverScale: shakeCoverScale, __P: polaroidManager, __RT: routeManager, __EVP: evp, __END: { resolveEnding, ENDINGS }, __PB: passengerBehavior, __PL: pointerLock, __M: modelLoader, __E: { ECHOES, loadEchoArchive, loadRideReports } });
    }

    // Live drag-and-drop support for Blender .glb / .gltf models
    const handleDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        e.preventDefault();
      }
    };
    const handleDrop = async (e: DragEvent) => {
      const files = e.dataTransfer?.files;
      if (!files || !files.length) return;
      const glbFiles = Array.from(files).filter((f) => /\.(glb|gltf)$/i.test(f.name));
      if (!glbFiles.length) return;
      e.preventDefault();
      for (const f of glbFiles) {
        const buf = await f.arrayBuffer();
        if (engineRef.current !== engine) return;
        const ok = await modelLoader.loadCustomGLB(f.name, buf, {}, () => engineRef.current === engine);
        if (ok && engineRef.current === engine) {
          engine.hintText = `Blender model loaded: ${f.name}`;
          engine.hintUntil = engine.GT + 3.5;
          triggerUpdate();
        }
      }
    };
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('drop', handleDrop);

    engine.onStateChange = () => triggerUpdate();
    engine.onReportReady = (runs) => {
      setRunsHistory(runs);
      triggerUpdate();
    };

    // Target-relative adaptive graphics governor loop state
    let lastTime = performance.now();
    let hudAcc = 0;
    let hudWasLive = false;

    let shakeZoom = 1; // current screen-shake cover zoom (see shakeCoverScale)
    let animId: number;
    const animate = (currentTime: number) => {
      animId = requestAnimationFrame(animate);
      const deltaMs = currentTime - lastTime;
      const dt = Math.min(0.05, deltaMs / 1000);
      lastTime = currentTime;

      // Adaptive graphics governor (resolution-first step-down & target-relative recovery; manual modes stay locked)
      const nextGraphics = governor.recordFrame(
        deltaMs,
        document.hidden,
        engine.phase !== 'menu' && !engine.paused
      );
      if (nextGraphics) {
        applyGraphicsState(nextGraphics);
      }

      if (!engine.paused) {
        if (engine.phase !== 'menu' && engine.phase !== 'end' && !engine.cutsceneActive) {
          const curSettings = settings.get();
          keyLookRef.current.apply(engine, dt, curSettings.lookSensitivity);

          // Web Gamepad API polling (zero-allocation; preserves keyboard input when no stick is moved)
          const gp = gamepadController.poll(dt, {
            sensitivity: curSettings.lookSensitivity,
            invertY: curSettings.invertY,
            choiceActive: !!engine.choice,
            evpRaised: evp.raised,
          });
          if (gp.connected) {
            if (gp.pausePressed) {
              pauseGame();
            } else {
              if (gp.lookYaw !== 0 || gp.lookPitch !== 0) {
                engine.ty = limitYaw(engine.phase, engine.ty + gp.lookYaw);
                engine.tp = Math.max(-1.1, Math.min(1.1, engine.tp + gp.lookPitch));
              }
              if (Math.abs(gp.moveFwd) > 0.01 || Math.abs(gp.moveRight) > 0.01) {
                engine.setMoveInput(gp.moveFwd, gp.moveRight);
              } else if (
                !keysDownRef.current.w &&
                !keysDownRef.current.s &&
                !keysDownRef.current.a &&
                !keysDownRef.current.d
              ) {
                engine.setMoveInput(0, 0);
              }
              if (gp.choicePick >= 0 && engine.choice && gp.choicePick < engine.choice.items.length) {
                engine.pickChoiceIndex(engine.choice.keyMap[gp.choicePick]);
                triggerUpdate();
              } else {
                if (gp.flagJustPressed && !engine.freePlay) {
                  engine.flagHeld = true;
                  triggerUpdate();
                } else if (gp.flagJustReleased) {
                  engine.flagHeld = false;
                  triggerUpdate();
                }
                if (gp.interactPressed) {
                  if (engine.activeEcho) engine.closeEcho();
                  else if (engine.echoInView) engine.interactEcho();
                  else if (engine.nearGangwayDoor || engine.gazeTid?.startsWith('gangway:')) engine.interactGangwayDoor();
                  else engine.interactSeat();
                  triggerUpdate();
                }
                if (gp.cameraTogglePressed) {
                  engine.toggleCamera();
                  triggerUpdate();
                }
                if (gp.shutterPressed && polaroidManager.isViewfinderOpen) {
                  engine.takePolaroidPhoto();
                  triggerUpdate();
                }
                if (gp.evpTogglePressed) {
                  engine.toggleRecorder();
                  triggerUpdate();
                }
                if (gp.tuneDelta !== 0 && evp.raised) {
                  evp.tune(gp.tuneDelta);
                  triggerUpdate();
                }
              }
            }
          }
        }
        engine.update(dt);
      }

      // Live HUD: flag ring fill, answer countdown bars, hint expiry, debug overlay.
      // One extra refresh after the last live frame lets them settle (e.g. a hint disappearing).
      hudAcc += deltaMs;
      const hudLive = hudNeedsLiveRefresh(engine, paBoardOpenRef.current);
      if ((hudLive || hudWasLive) && hudAcc >= HUD_REFRESH_MS) {
        hudAcc = 0;
        hudWasLive = hudLive;
        setTick((t) => t + 1);
      }

      // Anxious breathing: a slight FOV pulse during low-sanity rides (off when screen effects are reduced).
      // The offset is in degrees at the 68° landscape FOV, so scale it for the wider portrait view.
      const reduced = settings.effectsReduced();
      const fov = baseFov * (1 + (reduced ? 0 : engine.breathFovOffset()) / 68);
      if (Math.abs(camera.fov - fov) > 1e-4) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }

      // Skip GPU work entirely while backgrounded or after rendering a settled paused frame.
      if (document.hidden) return;
      if (engine.paused) {
        if (pausedFrameRendered) return;
        pausedFrameRendered = true;
        renderer.render(scene, camera);
        if (containerRef.current?.style.transform) {
          containerRef.current.style.transform = '';
        }
        return;
      }
      pausedFrameRendered = false;

      // A few real lights follow the camera through the cars (see SubwayCarBuilder.updateLightPool).
      engine.carBuilder.updateLightPool(camera.position, deltaMs / 1000);

      // Screen glitch: only route through the shader pass while one is playing.
      const glitchAmt = reduced ? 0 : engine.glitchAmount();
      if (glitchAmt > 0.001 && engine.glitch) {
        glitchPass.render(scene, camera, glitchAmt, engine.GT - engine.glitch.start, engine.glitch.seed);
      } else {
        renderer.render(scene, camera);
      }

      // Subway train motion screen-shake (linked to ride phase and sanity tier)
      if (engine.phase !== 'menu' && !engine.paused) {
        const shake = engine.getScreenShake();
        if (containerRef.current) {
          if (shake.intensity > 0.001) {
            // Zoom in just enough that the shifted, rotated view still covers every screen
            // corner (the container only bleeds 8 px past the edges). Zoom in at once when more
            // is needed, ease back out slowly, so it reads as a steady zoom, not a pulse.
            const need = shakeCoverScale(window.innerWidth, window.innerHeight, SHAKE_BLEED_PX, shake);
            shakeZoom = need > shakeZoom ? need : shakeZoom + (need - shakeZoom) * (1 - Math.exp(-dt / 0.6));
            containerRef.current.style.transform = `translate3d(${shake.x.toFixed(2)}px, ${shake.y.toFixed(2)}px, 0px) rotate(${shake.rot.toFixed(3)}deg) scale(${shakeZoom.toFixed(4)})`;
          } else if (containerRef.current.style.transform) {
            containerRef.current.style.transform = '';
            shakeZoom = 1;
          }
        }
      } else if (containerRef.current?.style.transform) {
        containerRef.current.style.transform = '';
      }
    };
    animId = requestAnimationFrame(animate);

    return () => {
      if (engineRef.current === engine) engineRef.current = null;
      cancelAnimationFrame(animId);
      unsubscribeQuality();
      canvas.removeEventListener('webglcontextlost', handleContextLost, false);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored, false);
      window.removeEventListener('resize', fit);
      window.removeEventListener('resize', fitGlitch);
      window.removeEventListener('orientationchange', handleOrientationChange);
      clearOrientationTimers();
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('drop', handleDrop);
      engine.dispose();
      glitchPass.dispose();
      renderer.dispose();
      if (import.meta.env.MODE === 'test') {
        for (const key of ['__G', '__R']) Reflect.deleteProperty(window, key);
      }
      if (containerRef.current) containerRef.current.style.transform = '';
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    };
  }, [isTouch, triggerUpdate]);

  // Pointer & Touch Look Controls
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let dragId: number | null = null;
    let lx = 0;
    let ly = 0;
    // With the viewfinder up on touch, a quick tap snaps a photo and a drag aims.
    let tapStart: { id: number; x: number; y: number; t: number } | null = null;

    const handlePointerDown = (e: PointerEvent) => {
      const G = engineRef.current;
      if (!G || G.paused || G.phase === 'menu' || G.phase === 'end' || G.cutsceneActive) return;

      audioEngine.wake();
      if (e.pointerType === 'mouse') requestLock();

      // Camera snapshot if viewfinder is raised. A mouse click snaps at once; a touch
      // waits for pointerup so a drag can aim first (see handlePointerEnd).
      if (polaroidManager.isViewfinderOpen && e.button === 0) {
        if (e.pointerType === 'mouse') {
          G.takePolaroidPhoto();
          triggerUpdate();
          return;
        }
        if (dragId === null) {
          tapStart = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
          dragId = e.pointerId;
          lx = e.clientX;
          ly = e.clientY;
        }
        return;
      }

      // Optional Echo click interaction (grounded environmental storytelling)
      if (G.echoInView && !G.activeEcho && e.button === 0) {
        if (G.interactEcho()) {
          triggerUpdate();
          return;
        }
      }

      // Gangway door click interaction
      if (G.nearGangwayDoor || G.gazeTid?.startsWith('gangway:')) {
        if (G.interactGangwayDoor()) {
          triggerUpdate();
          return;
        }
      }

      if (dragId === null) {
        dragId = e.pointerId;
        lx = e.clientX;
        ly = e.clientY;
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      const G = engineRef.current;
      if (!G || G.paused || G.phase === 'menu' || G.phase === 'end' || G.cutsceneActive) return;

      // Look speed and vertical direction come from the player's settings.
      const { lookSensitivity: sens, invertY } = settings.get();
      const ySign = invertY ? -1 : 1;
      if (e.pointerType === 'mouse' && pointerLock.isLocked) {
        // A large first locked move after engaging is the browser's cursor warp, not a look.
        if (pointerLock.consumeJump(e.movementX, e.movementY)) return;
        G.ty = limitYaw(G.phase, G.ty - e.movementX * 0.0022 * sens);
        G.tp = Math.max(-0.6, Math.min(0.72, G.tp - ySign * e.movementY * 0.0022 * sens));
        return;
      }

      if (e.pointerId !== dragId) return;
      const k = (e.pointerType === 'mouse' ? 0.004 : 0.0055) * sens;
      G.ty = limitYaw(G.phase, G.ty - (e.clientX - lx) * k);
      G.tp = Math.max(-0.6, Math.min(0.72, G.tp - ySign * (e.clientY - ly) * k));
      lx = e.clientX;
      ly = e.clientY;
    };

    const handlePointerEnd = (e: PointerEvent) => {
      if (e.pointerId === dragId) dragId = null;
      if (tapStart && e.pointerId === tapStart.id) {
        const tap = tapStart;
        tapStart = null;
        const moved = Math.hypot(e.clientX - tap.x, e.clientY - tap.y);
        const G = engineRef.current;
        if (
          e.type === 'pointerup' &&
          moved <= TAP_MAX_MOVE_PX &&
          performance.now() - tap.t <= TAP_MAX_MS &&
          G &&
          !G.paused &&
          polaroidManager.isViewfinderOpen
        ) {
          G.takePolaroidPhoto();
          triggerUpdate();
        }
      }
    };

    container.addEventListener('pointerdown', handlePointerDown);
    container.addEventListener('pointermove', handlePointerMove);
    container.addEventListener('pointerup', handlePointerEnd);
    container.addEventListener('pointercancel', handlePointerEnd);
    container.addEventListener('pointerleave', handlePointerEnd);

    // Auto-pause when pointerlock is exited mid-game (Esc), but not when the route selector
    // freed the mouse itself (see openRouteSelector).
    const offLock = pointerLock.subscribe(({ locked, quiet }) => {
      if (locked || quiet) return;
      pauseGame();
    });
    // Leaving full screen mid-ride (Esc, a swipe, the browser's button) pauses, like losing the mouse.
    // The game's own Exit full screen button doesn't: the player chose it and is still playing.
    const offFullscreen = onFullscreenChange(() => {
      if (!isFullscreen() && !leftFullscreenOnRequest()) pauseGame();
    });

    return () => {
      container.removeEventListener('pointerdown', handlePointerDown);
      container.removeEventListener('pointermove', handlePointerMove);
      container.removeEventListener('pointerup', handlePointerEnd);
      container.removeEventListener('pointercancel', handlePointerEnd);
      container.removeEventListener('pointerleave', handlePointerEnd);
      offLock();
      offFullscreen();
    };
  }, [isTouch, requestLock, pauseGame]);

  // The route selector (L, or the HUD's route buttons). The ride keeps going behind it, so the
  // mouse is freed to click a line without pausing, and held keys are let go.
  const openRouteSelector = useCallback(() => {
    if (engineRef.current?.hollow) {
      engineRef.current.setHint('This excerpt follows the G to Flushing Av.', 2.5);
      return;
    }
    releaseHeldKeys();
    pointerLock.unlock({ quiet: true });
    setRouteSelectorOpen(true);
  }, [releaseHeldKeys]);

  // The PA board (B, or the HUD's PA Board button). Opening it marks the feed read on the
  // next render (syncPaSeen), so the HUD badge counts only announcements made while it was closed.
  const togglePaBoard = useCallback(() => {
    setPaBoardOpen((open) => !open);
    triggerUpdate();
  }, [triggerUpdate]);

  // Idle HUD: any input wakes it; a slow timer checks whether it can rest (hudIdle). A data
  // attribute on <html> does the dimming in CSS, so the HUD doesn't re-render for it.
  useEffect(() => {
    let last = performance.now();
    const poke = () => {
      last = performance.now();
      if (document.documentElement.hasAttribute('data-hud-idle')) document.documentElement.removeAttribute('data-hud-idle');
    };
    const opts = { passive: true, capture: true } as const;
    const events = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart'] as const;
    events.forEach((ev) => window.addEventListener(ev, poke, opts));
    const timer = window.setInterval(() => {
      const G = engineRef.current;
      const idle = !!G && hudIdle(G, (performance.now() - last) / 1000, paBoardOpenRef.current);
      document.documentElement.toggleAttribute('data-hud-idle', idle);
    }, 500);
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, poke, opts));
      window.clearInterval(timer);
      document.documentElement.removeAttribute('data-hud-idle');
    };
  }, []);

  // The evidence log, PA board, and Echo inspection card can open mid-ride. The ride keeps going
  // behind them, so any one frees a captured mouse (without pausing). The mouse is captured again
  // only once all of them are closed.
  const albumOpen = polaroidManager.isAlbumOpen;
  const activeEchoOpen = !!engineRef.current?.activeEcho;
  const rideOverlay = albumOpen || paBoardOpen || activeEchoOpen;
  const overlayFreedLockRef = useRef(false);
  useEffect(() => {
    if (rideOverlay && pointerLock.isLocked) {
      overlayFreedLockRef.current = true;
      pointerLock.unlock({ quiet: true });
    } else if (!rideOverlay && overlayFreedLockRef.current) {
      overlayFreedLockRef.current = false;
      if (routeSelectorOpenRef.current) return;
      const G = engineRef.current;
      if (G && !G.paused && G.phase !== 'menu' && G.phase !== 'end') requestLock();
    }
  }, [rideOverlay, requestLock]);

  // Keyboard Event Handlers
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const G = engineRef.current;
      if (!G) return;

      const kb = settings.get().keyBindings;

      // With Settings open, P closes it (and leaves the game paused) unless the user is actively
      // capturing a new key binding. Esc is handled by the panel itself (see ui/escape.ts).
      if (settingsOpenRef.current) {
        if (typeof document !== 'undefined' && document.querySelector('[data-rebinding="true"]')) return;
        if (e.code === 'KeyP') {
          e.preventDefault();
          setSettingsOpen(false);
        }
        if (!matchesAction(e.code, 'mute', kb)) return;
      }
      // The route selector can open mid-ride; while it's up, keys belong to it (Tab moves
      // focus, Enter/Space pick a line, Esc closes it via ui/escape.ts). Routes key closes it again,
      // and Mute still mutes.
      if (routeSelectorOpenRef.current) {
        if (matchesAction(e.code, 'routes', kb) && !e.repeat) {
          e.preventDefault();
          setRouteSelectorOpen(false);
        }
        if (!matchesAction(e.code, 'mute', kb)) return;
      }

      // Echo inspection card open mid-ride: Esc closes it via Overlay, interact key closes it too,
      // and ride shortcuts stay quiet while reading.
      if (G.activeEcho && G.phase !== 'menu' && G.phase !== 'end') {
        if (matchesAction(e.code, 'interact', kb) && !e.repeat) {
          e.preventDefault();
          G.closeEcho();
          triggerUpdate();
          return;
        }
        if (!matchesAction(e.code, 'mute', kb) && e.code !== 'KeyP') return;
      }

      // The evidence log can be open mid-ride too; while it is, ride shortcuts (camera, recorder,
      // route lines, answers, walking) don't fire behind it. Evidence key closes it, Esc is its own (via
      // ui/escape.ts), and Mute still mutes.
      if (polaroidManager.isAlbumOpen && G.phase !== 'menu' && G.phase !== 'end') {
        if (matchesAction(e.code, 'evidence', kb)) {
          e.preventDefault();
          polaroidManager.toggleAlbum();
          triggerUpdate();
          return;
        }
        if (!matchesAction(e.code, 'mute', kb) && e.code !== 'KeyP') return;
      }

      if (!G.paused && G.cutscene?.interactive) {
        if (e.code === 'Escape') {
          e.preventDefault();
          if (!e.repeat) G.skipCutscene();
          return;
        }

        const replyKey = /^(?:Digit|Numpad)([1-3])$/.exec(e.code);
        if (replyKey) {
          e.preventDefault();
          if (!e.repeat) G.chooseCutsceneReply(Number(replyKey[1]) - 1);
          return;
        }

        if (e.code === 'Enter' || e.code === 'Space') {
          if (!e.repeat && e.target instanceof Element && e.target.closest('[data-cutscene-control]')) {
            return; // The focused button handles native keyboard activation.
          }
          e.preventDefault();
          if (!e.repeat) G.advanceCutscene();
          return;
        }
      }

      if ((e.code === 'KeyP' || e.code === 'Escape') && G.phase !== 'menu' && G.phase !== 'end') {
        if (e.repeat) return;
        if (G.paused) resumeGame();
        else pauseGame();
        return;
      }

      if (matchesAction(e.code, 'mute', kb) && !e.repeat) {
        const muted = audioEngine.toggleMute();
        setIsMuted(muted);
        triggerUpdate();
        return;
      }

      // The spoiler overlay: backquote toggles it in `vite dev`, or in any build once the player
      // turns on Settings > Data > "Debug overlay (spoilers)". Showing it makes this a debug run.
      if ((import.meta.env.DEV || settings.get().debugOverlay) && e.code === 'Backquote') {
        G.debug = !G.debug;
        if (G.debug && G.phase !== 'menu') practice.debugRun = true;
        triggerUpdate();
        return;
      }

      if (G.paused || G.phase === 'menu' || G.phase === 'end') return;

      // While a cutscene plays, Space and Enter skip it; gameplay inputs wait until it ends.
      if (G.cutsceneActive) {
        if ((e.code === 'Space' || e.code === 'Enter') && !e.repeat) {
          e.preventDefault();
          G.skipCutscene();
          triggerUpdate();
        }
        return;
      }

      // EVP recorder: R (or remapped) raises/lowers; while up, [ ] tune and Space records.
      if (matchesAction(e.code, 'evp', kb) && !e.repeat) {
        e.preventDefault();
        G.toggleRecorder();
        triggerUpdate();
        return;
      }
      if (evp.raised) {
        if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
          e.preventDefault();
          evp.tune((e.code === 'BracketLeft' ? -1 : 1) * (e.shiftKey ? 0.1 : 0.5));
          triggerUpdate();
          return;
        }
        if (e.code === 'Space') {
          e.preventDefault();
          if (!e.repeat) {
            if (settings.get().holdInteractionMode === 'toggle') {
              evp.setRecording(!evp.recording);
            } else {
              evp.setRecording(true);
            }
          }
          return;
        }
      }

      // Route lines
      if (matchesAction(e.code, 'routes', kb) && !e.repeat) {
        e.preventDefault();
        openRouteSelector();
        return;
      }

      // PA board. Ignored while typing, and won't open underneath the camera.
      if (matchesAction(e.code, 'paBoard', kb) && !e.repeat) {
        const target = e.target as HTMLElement | null;
        const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
        if (typing) return;
        if (polaroidManager.isViewfinderOpen && !paBoardOpenRef.current) return;
        e.preventDefault();
        togglePaBoard();
        return;
      }

      // Free Play HUD / dock visibility toggle
      if (matchesAction(e.code, 'freePlayHud', kb) && !e.repeat && G.freePlay) {
        const target = e.target as HTMLElement | null;
        const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
        if (!typing && !polaroidManager.isViewfinderOpen) {
          e.preventDefault();
          G.toggleFreePlayHud();
          triggerUpdate();
          return;
        }
      }

      // Polaroid Album toggle
      if (matchesAction(e.code, 'evidence', kb)) {
        e.preventDefault();
        polaroidManager.toggleAlbum();
        triggerUpdate();
        return;
      }

      // Polaroid Viewfinder toggle (hands busy: raising the camera lowers the recorder)
      if (matchesAction(e.code, 'camera', kb)) {
        e.preventDefault();
        if (!e.repeat) G.toggleCamera();
        triggerUpdate();
        return;
      }

      // Interact with an Echo, seat, or gangway door.
      if (matchesAction(e.code, 'interact', kb)) {
        e.preventDefault();
        if (e.repeat) return;
        if (G.interactEcho() || G.interactSeat() || G.interactGangwayDoor()) {
          triggerUpdate();
        } else if (G.phase === 'ride' || G.phase === 'stop' || G.phase === 'intro') {
          G.setHint('Look at an empty seat to sit, or walk to the end to open a gangway door.', 2.5);
        }
        return;
      }

      // Practice stretch: Enter moves on once a lesson is done (the mouse is captured while looking).
      if (e.code === 'Enter' && G.tutorial && !G.choice && !polaroidManager.isViewfinderOpen) {
        e.preventDefault();
        if (!e.repeat) G.tutorial.next();
        triggerUpdate();
        return;
      }

      // Snap photo if viewfinder is active
      if (polaroidManager.isViewfinderOpen && (e.code === 'Space' || e.code === 'Enter')) {
        e.preventDefault();
        // One shot per press: holding the key doesn't fire the shutter again.
        if (!e.repeat) G.takePolaroidPhoto();
        triggerUpdate();
        return;
      }

      // Player Movement (remappable WASD) across connected subway cars
      if (!G.choice && !G.restraint) {
        const moveKey = matchesAction(e.code, 'forward', kb)
          ? 'w'
          : matchesAction(e.code, 'left', kb)
          ? 'a'
          : matchesAction(e.code, 'backward', kb)
          ? 's'
          : matchesAction(e.code, 'right', kb)
          ? 'd'
          : null;
        if (moveKey) {
          // Pause and blur forget the hold. The browser's auto-repeat is still that hold.
          if (!(e.repeat && forgottenMoveRef.current.has(e.code))) {
            forgottenMoveRef.current.delete(e.code);
            keysDownRef.current[moveKey] = true;
          }
          const fwd = (keysDownRef.current.w ? 1 : 0) - (keysDownRef.current.s ? 1 : 0);
          const right = (keysDownRef.current.d ? 1 : 0) - (keysDownRef.current.a ? 1 : 0);
          G.setMoveInput(fwd, right);
        }
      }

      // Keyboard look (arrow keys): held keys turn the view smoothly in the render loop.
      if (KeyLook.isLookKey(e.code)) {
        e.preventDefault();
        keyLookRef.current.press(e.code, e.repeat);
        return;
      }

      // Flagging / Restraint holding (supports both Hold and Toggle accessibility modes)
      if ((matchesAction(e.code, 'flag', kb) || e.code === 'Space') && !e.repeat && !G.freePlay) {
        if (e.code === 'Space' && !G.restraint) return;
        e.preventDefault();
        if (settings.get().holdInteractionMode === 'toggle') {
          G.flagHeld = !G.flagHeld;
        } else {
          G.flagHeld = true;
        }
        triggerUpdate();
      }

      // Choice hotkeys (1, 2, 3)
      const numMatch = e.code.match(/^(Digit|Numpad)([1-3])$/);
      if (numMatch && G.choice) {
        const choiceIdx = parseInt(numMatch[2], 10) - 1;
        if (choiceIdx < G.choice.items.length) {
          G.pickChoiceIndex(G.choice.keyMap[choiceIdx]);
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const G = engineRef.current;
      if (!G) return;
      const kb = settings.get().keyBindings;
      forgottenMoveRef.current.delete(e.code);
      keyLookRef.current.release(e.code);

      // Movement key release
      let moveChanged = false;
      if (matchesAction(e.code, 'forward', kb)) { keysDownRef.current.w = false; moveChanged = true; }
      if (matchesAction(e.code, 'backward', kb)) { keysDownRef.current.s = false; moveChanged = true; }
      if (matchesAction(e.code, 'left', kb)) { keysDownRef.current.a = false; moveChanged = true; }
      if (matchesAction(e.code, 'right', kb)) { keysDownRef.current.d = false; moveChanged = true; }

      if (moveChanged) {
        const fwd = (keysDownRef.current.w ? 1 : 0) - (keysDownRef.current.s ? 1 : 0);
        const right = (keysDownRef.current.d ? 1 : 0) - (keysDownRef.current.a ? 1 : 0);
        G.setMoveInput(fwd, right);
      }

      if (settings.get().holdInteractionMode !== 'toggle') {
        if (e.code === 'Space' && evp.recording) evp.setRecording(false);
        if (matchesAction(e.code, 'flag', kb) || e.code === 'Space') {
          G.flagHeld = false;
          triggerUpdate();
        }
      }
    };

    // Mouse wheel tunes the recorder while it's up.
    const handleWheel = (e: WheelEvent) => {
      const G = engineRef.current;
      if (!G || G.paused || !evp.raised || !e.deltaY) return;
      evp.tune(e.deltaY < 0 ? 0.5 : -0.5);
      triggerUpdate();
    };

    const handleVisibility = () => {
      const G = engineRef.current;
      const outsideRide = !G || G.phase === 'menu' || G.phase === 'end';
      if (document.hidden) {
        if (outsideRide) {
          // Start screen or report: nothing to pause, but a tape playing on the report stops
          // and the audio goes quiet while the tab is away.
          G?.stopTape();
          audioEngine.suspend();
        } else if (G.paused) audioEngine.suspend(); // already paused: stop the pause music too
        else pauseGame();
      } else if (outsideRide) {
        audioEngine.wake();
      } else if (G.paused) {
        // Back on the tab while paused: bring the pause music back.
        audioEngine.wake();
        audioEngine.enterPause();
      }
    };

    // Alt-tab or clicking another window: the key-up never arrives, so release held
    // inputs here. During the restraint this starts the grace period instead of failing it.
    const handleBlur = () => {
      releaseHeldKeys();
      const G = engineRef.current;
      if (!G) return;
      G.interruptInputs();
      triggerUpdate();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('wheel', handleWheel, { passive: true });
    window.addEventListener('blur', handleBlur);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('wheel', handleWheel);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [triggerUpdate, pauseGame, resumeGame, releaseHeldKeys, openRouteSelector, togglePaBoard]);

  const handleStartGame = (nightmare = false, startChapter = 1, freePlay = false, hollow = false) => {
    const { startMuted } = settings.get();
    // Inside the click, as browsers require: go full screen for the ride.
    if (settings.get().fullscreenOnBoard) enterFullscreen();
    audioEngine.init(startMuted);
    audioEngine.wake();
    setIsMuted(startMuted);

    const G = engineRef.current;
    if (G) {
      // With Settings > "Debug overlay (spoilers)" on, the overlay shows from the start (phones have no
      // backquote key) and the whole ride is a debug run. Backquote still hides/shows it on keyboards.
      G.debug = settings.get().debugOverlay;
      if (G.debug) practice.debugRun = true;
      G.freePlay = freePlay;
      G.nightmare = nightmare; // kept for Ride Again / Restart until the next start screen
      G.startChapter = startChapter; // likewise; Chapter II and III are practice runs
      // The first ride starts with the practice stretch (skippable); after that, straight in.
      if (!freePlay && !tutorialSeen() && startChapter === 1 && !nightmare) G.startTutorial();
      else G.startIntro({ hollow: hollow || undefined });
      triggerUpdate();
    }
  };

  /** Resume an on-record Act II or Act III campaign checkpoint from the Start Screen. */
  const handleResumeCheckpoint = (cp: CampaignCheckpoint) => {
    const { startMuted } = settings.get();
    if (settings.get().fullscreenOnBoard) enterFullscreen();
    audioEngine.init(startMuted);
    audioEngine.wake();
    setIsMuted(startMuted);
    const G = engineRef.current;
    if (G) {
      G.debug = settings.get().debugOverlay;
      G.resumeFromCheckpoint(cp);
      triggerUpdate();
    }
  };

  /** The title screen's "Practice stretch": the lesson again, then a normal ride. */
  const handleStartTutorial = () => {
    const { startMuted } = settings.get();
    if (settings.get().fullscreenOnBoard) enterFullscreen();
    audioEngine.init(startMuted);
    audioEngine.wake();
    setIsMuted(startMuted);
    const G = engineRef.current;
    if (G) {
      G.freePlay = false;
      G.nightmare = false;
      G.startTutorial();
      triggerUpdate();
    }
  };

  const handleFlagDown = () => {
    const G = engineRef.current;
    if (G && !G.paused && !G.freePlay) {
      if (settings.get().holdInteractionMode === 'toggle') {
        G.flagHeld = !G.flagHeld;
      } else {
        G.flagHeld = true;
      }
      triggerUpdate();
    }
  };

  const handleFlagUp = () => {
    if (settings.get().holdInteractionMode === 'toggle') return;
    const G = engineRef.current;
    if (G) {
      G.flagHeld = false;
      triggerUpdate();
    }
  };

  const handleToggleMute = () => {
    const muted = audioEngine.toggleMute();
    setIsMuted(muted);
    triggerUpdate();
  };

  const handlePause = pauseGame;
  const handleResume = resumeGame;

  // Announcements still in the feed that were made while the board was closed.
  // While it is open the count is 0 and those lines count as seen.
  const paSync = syncPaSeen(
    engineRef.current?.paFeed ?? [],
    paBoardSeenRef.current,
    paBoardOpen,
    engineRef.current?.paSeq ?? 0,
  );
  paBoardSeenRef.current = paSync.seen;
  const paBoardUnread = paSync.unread;

  // Restart from the pause menu: a fresh run from the same starting chapter. The abandoned
  // ride is not saved to run history (only endGame() saves).
  const handleRestart = () => {
    const G = engineRef.current;
    if (!G) return;
    audioEngine.exitPause();
    G.startIntro({ hollow: G.hollow ? true : undefined }); // resets all run state and unpauses
    audioEngine.wake();
    requestLock();
    triggerUpdate();
  };

  // Ride Again (or "Get back on" after The Eternal Commute) goes straight into the intro.
  const handlePlayAgain = (looped = false) => {
    const G = engineRef.current;
    if (G) {
      G.startIntro({ looped });
      triggerUpdate();
    }
  };

  const { colorVisionMode } = useSettings();
  const cvdStageFilter: Record<string, string> = {
    none: '',
    // Lightweight native CSS color separation (zero SVG pixel readback, safe on low-power GPUs)
    protanopia: 'hue-rotate(-14deg) saturate(1.18) contrast(1.06)',
    deuteranopia: 'hue-rotate(16deg) saturate(1.16) contrast(1.06)',
    tritanopia: 'hue-rotate(-24deg) saturate(1.14) contrast(1.05)',
  };
  const stageFilter = (() => {
    const parts: string[] = [];
    if (tierStyle.filter && tierStyle.filter !== 'none') parts.push(tierStyle.filter);
    const cvd = cvdStageFilter[colorVisionMode];
    if (cvd) parts.push(cvd);
    return parts.length ? parts.join(' ') : 'none';
  })();

  const cutscene = engineRef.current?.cutscene;

  return (
    <div className="relative w-screen h-dvh overflow-hidden bg-ink text-cream font-sans">
      {/* 3D Canvas Stage */}
      <div
        ref={containerRef}
        className="absolute -inset-2 z-0 touch-none will-change-transform"
        style={{ filter: stageFilter, transition: 'filter 2s ease' }}
      />

      {/* Atmospheric Vignette Filter */}
      <div
        className="fixed inset-0 pointer-events-none z-10"
        style={{
          background: 'radial-gradient(ellipse at 50% 50%, transparent 45%, #000000 100%)',
          opacity: tierStyle.vignetteOpacity,
          transition: 'opacity 2s ease',
        }}
      />

      {/* Interactive HUD Overlay */}
      {engineRef.current && (
        <div inert={cutscene?.interactive} hidden={!!cutscene?.dialogue || (engineRef.current.freePlay && engineRef.current.freePlayHudHidden)}>
          <HUD
            engine={engineRef.current}
            onPause={handlePause}
            onToggleMute={handleToggleMute}
            isMuted={isMuted}
            onFlagDown={handleFlagDown}
            onFlagUp={handleFlagUp}
            onToggleCamera={() => {
              engineRef.current?.toggleCamera();
              triggerUpdate();
            }}
            onToggleAlbum={() => {
              polaroidManager.toggleAlbum();
              triggerUpdate();
            }}
            onOpenRouteSelector={openRouteSelector}
            paBoardOpen={paBoardOpen}
            paBoardUnread={paBoardUnread}
            onTogglePaBoard={togglePaBoard}
          />
        </div>
      )}

      {/* Free Play Sandbox Control Dock (Free Play rides only) */}
      {engineRef.current?.freePlay &&
        !paused &&
        phase !== 'menu' &&
        phase !== 'end' &&
        !cutscene &&
        !polaroidManager.isViewfinderOpen &&
        !polaroidManager.isAlbumOpen && (
          <FreePlayDock
            engine={engineRef.current}
            onOpenRouteSelector={openRouteSelector}
            onUpdate={triggerUpdate}
          />
        )}

      {/* Vintage Polaroid 600 Viewfinder & Flash */}
      {engineRef.current && (
        <PolaroidViewfinder
          engine={engineRef.current}
          onClose={() => {
            polaroidManager.setViewfinder(false);
            triggerUpdate();
          }}
          onOpenAlbum={() => {
            polaroidManager.setAlbum(true);
            triggerUpdate();
          }}
        />
      )}

      {/* Polaroid Evidence Photo Album Drawer */}
      {polaroidManager.isAlbumOpen && (
        <PolaroidAlbum
          engine={engineRef.current ?? undefined}
          onClose={() => {
            polaroidManager.setAlbum(false);
            triggerUpdate();
          }}
          onOpenCamera={
            engineRef.current && engineRef.current.phase !== 'menu' && engineRef.current.phase !== 'end'
              ? () => {
                  // Same path as the Camera button (respects busy hands, lowers the recorder).
                  polaroidManager.setAlbum(false);
                  if (!polaroidManager.isViewfinderOpen) engineRef.current?.toggleCamera();
                  triggerUpdate();
                }
              : undefined
          }
        />
      )}

      {/* Branching Transit Route Line Selector */}
      {routeSelectorOpen && (
        <RouteSelector
          onClose={() => setRouteSelectorOpen(false)}
          onSelectRoute={(route) => {
            if (engineRef.current) {
              engineRef.current.setHint(`Now on the ${route.id}: ${route.stops[1]} to ${route.stops[route.stops.length - 1]}.`, 4.5);
              triggerUpdate();
            }
          }}
        />
      )}

      {/* Practice stretch coach card */}
      {engineRef.current?.tutorial && phase !== 'menu' && !paused && (
        <TutorialCoach
          view={engineRef.current.tutorial.view}
          isTouch={isTouch}
          onNext={() => {
            engineRef.current?.tutorial?.next();
            triggerUpdate();
          }}
          onSkip={() => {
            engineRef.current?.finishTutorial(true);
            triggerUpdate();
          }}
        />
      )}

      {/* Echo Environmental Discovery Inspection Card */}
      {engineRef.current?.activeEcho && phase !== 'menu' && phase !== 'end' && !paused && (
        <EchoModal
          active={engineRef.current.activeEcho}
          onClose={() => {
            engineRef.current?.closeEcho();
            triggerUpdate();
          }}
        />
      )}

      {/* Start / Briefing Screen */}
      {phase === 'menu' && (
        <StartScreen
          onStart={handleStartGame}
          onExcerpt={() => handleStartGame(false, 2, false, true)}
          onResumeCheckpoint={handleResumeCheckpoint}
          onPractice={handleStartTutorial}
          onFreePlay={() => handleStartGame(false, 1, true)}
          onOpenSettings={() => setSettingsOpen(true)}
          isTouch={isTouch}
          engine={engineRef.current ?? undefined}
        />
      )}

      {/* Cutscene Overlay */}
      {cutscene && !paused && phase !== 'menu' && phase !== 'end' && (
        <CutsceneOverlay
          cutscene={cutscene}
          isTouch={isTouch}
          onAdvance={() => engineRef.current?.advanceCutscene()}
          onChoose={(index) => engineRef.current?.chooseCutsceneReply(index)}
          onSkip={() => {
            engineRef.current?.skipCutscene();
            triggerUpdate();
          }}
        />
      )}

      {/* Pause Screen Overlay */}
      {paused && engineRef.current && (
        <PauseScreen
          engine={engineRef.current}
          onResume={handleResume}
          onRestart={handleRestart}
          onOpenSettings={() => setSettingsOpen(true)}
          onMainMenu={() => window.location.reload()}
        />
      )}

      {/* Settings, only from the start screen or the pause menu */}
      {settingsOpen && (phase === 'menu' || paused) && (
        <SettingsPanel
          onClose={() => setSettingsOpen(false)}
          isTouch={isTouch}
        />
      )}

      {/* End of Ride Psychological Travel Report */}
      {phase === 'end' && engineRef.current?.freePlay && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/85 p-4">
          <section className="w-full max-w-md rounded-xl border border-white/15 bg-[#0e110f] shadow-[0_24px_64px_rgba(0,0,0,0.85)] overflow-hidden text-center text-cream">
            <div className="h-1.5 w-full" style={{ backgroundColor: routeManager.activeRoute.bulletColor }} />
            <div className="p-6 sm:p-7">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/5 border border-white/10 font-mono text-3xs uppercase tracking-[0.16em] text-dim mb-3">
                <span
                  className="w-4 h-4 rounded-full font-extrabold text-[10px] flex items-center justify-center"
                  style={{
                    backgroundColor: routeManager.activeRoute.bulletColor,
                    color: routeManager.activeRoute.bulletTextColor,
                  }}
                >
                  {routeManager.routeId}
                </span>
                <span>End of the line</span>
              </div>
              <h2 className="text-2xl font-extrabold tracking-tight">Free Play complete</h2>
              <p className="mt-2 text-sm text-dim">
                You reached the last stop on the {routeManager.routeId} train
                {polaroidManager.photos.length > 0
                  ? ` with ${polaroidManager.photos.length} Polaroid ${polaroidManager.photos.length === 1 ? 'print' : 'prints'} in this session.`
                  : '.'}
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  className="rounded-lg bg-g-line px-5 py-2.5 text-sm font-bold text-g-line-ink hover:brightness-110 transition-all cursor-pointer"
                  onClick={() => handlePlayAgain()}
                >
                  Ride again
                </button>
                <button
                  type="button"
                  className="rounded-lg border border-white/25 bg-white/5 px-5 py-2.5 text-sm font-semibold text-cream hover:border-white/45 transition-colors cursor-pointer"
                  onClick={() => window.location.reload()}
                >
                  Main menu
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
      {phase === 'end' && engineRef.current && !engineRef.current.freePlay && (
        <ReportScreen
          engine={engineRef.current}
          runs={runsHistory}
          onPlayAgain={handlePlayAgain}
          // The ride is already saved; a fresh page is the cleanest way back to the title.
          onTitle={() => window.location.reload()}
        />
      )}

      {/* WebGL Context Lost Recovery Banner */}
      {contextLost && (
        <div
          data-testid="webgl-context-lost"
          role="alert"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#090b0a]/95 p-4 text-cream"
        >
          <div className="w-full max-w-md rounded-xl border border-warn/50 bg-[#121614] p-6 text-center shadow-2xl">
            <h2 className="text-lg font-extrabold tracking-tight text-warn-hi">Graphics context interrupted</h2>
            <p className="mt-2 text-sm text-dim leading-relaxed">
              Your browser temporarily paused 3D rendering (often after waking from sleep or switching GPUs). The ride is paused while the train reconnects.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 px-5 py-2.5 rounded-lg bg-g-line text-g-line-ink font-extrabold text-sm hover:bg-g-line-hi transition-colors"
            >
              Reload train
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
