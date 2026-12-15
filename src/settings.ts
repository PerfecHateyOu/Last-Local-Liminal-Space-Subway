/**
 * Player settings, saved on this device.
 *
 * One small store that the audio engine, the render loop, the look controls and the HUD read
 * from. Changes apply immediately (including mid-ride, from the pause menu).
 */
import { useSyncExternalStore } from 'react';
import {
  DEFAULT_KEY_BINDINGS,
  rebindAction,
  sanitizeKeyBindings,
  type ActionId,
  type KeyBindings,
  type RebindResult,
} from './input/keyBindings';
import { isSaveReadOnly, safeReadJson, safeWriteJson } from './game/saveManager';

export type ScreenEffects = 'system' | 'full' | 'reduced';
export type GraphicsQuality = 'auto' | 'low' | 'medium' | 'high';
export type SubtitleSize = 'normal' | 'large' | 'xlarge';
export type ColorVisionMode = 'none' | 'protanopia' | 'deuteranopia' | 'tritanopia';
export type HoldInteractionMode = 'hold' | 'toggle';

export const UI_TEXT_SCALE_RANGE = [0.9, 1.35] as const;

export interface Settings {
  /** Multiplier on mouse and touch look speed. */
  lookSensitivity: number;
  invertY: boolean;
  /** Game sounds, ambience and the intercom (0–1). */
  gameVolume: number;
  /** The tune: the ride's music and the pause menu's (0–1). */
  musicVolume: number;
  /** Fictional Emergency Alert System warning tone volume (0–1). */
  easWarningVolume: number;
  /**
   * Screen tearing, breathing and the animated heartbeat trace. "system" follows the
   * device's reduced-motion setting.
   */
  screenEffects: ScreenEffects;
  /** Independent train camera-shake scale (0–1). Forced to 0 when Screen effects is Reduced. */
  cameraShake: number;
  /** Independent ride head-bob & sway scale (0–1). Forced to 0 when Screen effects is Reduced. */
  headBob: number;
  /** Subtitle text size across HUD captions and cutscenes. */
  subtitleSize: SubtitleSize;
  /** High-contrast dark backdrop behind HUD subtitles. */
  subtitleBackdrop: boolean;
  /** Show diegetic text cues for door chimes, passing trains, brakes, and distant knocks. */
  visualAudioCues: boolean;
  /** Allow rapid ad/light flickers during Emergency Alert broadcasts (forced off when Screen effects is Reduced). */
  easFlashingLights: boolean;
  /** Display complete structured emergency broadcast captions with audio descriptors. */
  easCompleteCaptions: boolean;
  /** Color vision accessibility palette & 3D color-separation support. */
  colorVisionMode: ColorVisionMode;
  /** Adjustable UI text scale multiplier (0.9–1.35). */
  uiTextScale: number;
  /** High-contrast text, borders, and focus indicators across HUD and overlays. */
  highContrast: boolean;
  /** Gentle reticle aim assistance for interacting with Echoes, anomalies, and doors. */
  aimAssist: boolean;
  /** Hold vs toggle preference for flagging, restraint hold, and EVP recording. */
  holdInteractionMode: HoldInteractionMode;
  /** Render resolution cap and decorative exterior prop density. Never affects anomalies or cues. */
  graphicsQuality: GraphicsQuality;
  /** Go full screen when boarding the train (where the browser allows it). */
  fullscreenOnBoard: boolean;
  /** Rides (and the practice stretch) start with sound off; M or the Sound button turns it on. */
  startMuted: boolean;
  /** The HUD's key-hint strip, for the first minute of the first ride. */
  showHints: boolean;
  /**
   * Opt-in spoiler overlay: when on, the backquote key shows the debug overlay in any build.
   * A ride where it was shown is a debug run and saves nothing.
   */
  debugOverlay: boolean;
  /** Ask the browser for raw (unaccelerated) mouse movement while looking, where supported. */
  rawMouse: boolean;
  /** Walking speeds up and slows down gradually instead of starting and stopping at once. */
  smoothWalking: boolean;
  /** Remappable desktop keyboard bindings (KeyboardEvent.code values). */
  keyBindings: KeyBindings;
}

export const SENSITIVITY_RANGE = [0.4, 2.0] as const;

export const ACCESSIBILITY_DEFAULTS = {
  screenEffects: 'system' as ScreenEffects,
  cameraShake: 1,
  headBob: 1,
  subtitleSize: 'normal' as SubtitleSize,
  subtitleBackdrop: true,
  visualAudioCues: false,
  easFlashingLights: true,
  easCompleteCaptions: true,
  colorVisionMode: 'none' as ColorVisionMode,
  uiTextScale: 1,
  highContrast: false,
  aimAssist: false,
  holdInteractionMode: 'hold' as HoldInteractionMode,
};

export const DEFAULT_SETTINGS: Settings = {
  lookSensitivity: 1,
  invertY: false,
  gameVolume: 1,
  musicVolume: 1,
  easWarningVolume: 0.85,
  ...ACCESSIBILITY_DEFAULTS,
  graphicsQuality: 'auto',
  fullscreenOnBoard: true,
  startMuted: false,
  showHints: true,
  debugOverlay: false,
  rawMouse: true,
  smoothWalking: false,
  keyBindings: { ...DEFAULT_KEY_BINDINGS },
};

const KEY = 'gtrain-settings';
/** Saved progress the "Erase saved progress" button clears. */
export const PROGRESS_KEYS = [
  'gtrain-psychlog',
  'gtrain-runs',
  'gtrain-tapes',
  'gtrain-endings',
  'courtSq_endingsArchive',
  'gtrain-polaroids',
  'gtrain-achievements',
  'gtrain-echoes',
  'gtrain-ride-reports',
  'gtrain-campaign-checkpoint',
  'gtrain-passengers',
  'gtrain-eas',
];

const clamp = (v: unknown, lo: number, hi: number, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;

function sanitize(raw: any): Settings {
  const d = DEFAULT_SETTINGS;
  if (!raw || typeof raw !== 'object') return { ...d, keyBindings: { ...DEFAULT_KEY_BINDINGS } };
  return {
    lookSensitivity: clamp(raw.lookSensitivity, SENSITIVITY_RANGE[0], SENSITIVITY_RANGE[1], d.lookSensitivity),
    invertY: typeof raw.invertY === 'boolean' ? raw.invertY : d.invertY,
    gameVolume: clamp(raw.gameVolume, 0, 1, d.gameVolume),
    musicVolume: clamp(raw.musicVolume, 0, 1, d.musicVolume),
    easWarningVolume: clamp(raw.easWarningVolume, 0, 1, d.easWarningVolume),
    screenEffects: ['system', 'full', 'reduced'].includes(raw.screenEffects) ? raw.screenEffects : d.screenEffects,
    cameraShake: clamp(raw.cameraShake, 0, 1, d.cameraShake),
    headBob: clamp(raw.headBob, 0, 1, d.headBob),
    subtitleSize: ['normal', 'large', 'xlarge'].includes(raw.subtitleSize) ? raw.subtitleSize : d.subtitleSize,
    subtitleBackdrop: typeof raw.subtitleBackdrop === 'boolean' ? raw.subtitleBackdrop : d.subtitleBackdrop,
    visualAudioCues: typeof raw.visualAudioCues === 'boolean' ? raw.visualAudioCues : d.visualAudioCues,
    easFlashingLights: typeof raw.easFlashingLights === 'boolean' ? raw.easFlashingLights : d.easFlashingLights,
    easCompleteCaptions: typeof raw.easCompleteCaptions === 'boolean' ? raw.easCompleteCaptions : d.easCompleteCaptions,
    colorVisionMode: ['none', 'protanopia', 'deuteranopia', 'tritanopia'].includes(raw.colorVisionMode)
      ? raw.colorVisionMode
      : d.colorVisionMode,
    uiTextScale: clamp(raw.uiTextScale, UI_TEXT_SCALE_RANGE[0], UI_TEXT_SCALE_RANGE[1], d.uiTextScale),
    highContrast: typeof raw.highContrast === 'boolean' ? raw.highContrast : d.highContrast,
    aimAssist: typeof raw.aimAssist === 'boolean' ? raw.aimAssist : d.aimAssist,
    holdInteractionMode: raw.holdInteractionMode === 'toggle' || raw.holdInteractionMode === 'hold'
      ? raw.holdInteractionMode
      : d.holdInteractionMode,
    graphicsQuality: ['auto', 'low', 'medium', 'high'].includes(raw.graphicsQuality) ? raw.graphicsQuality : d.graphicsQuality,
    fullscreenOnBoard: typeof raw.fullscreenOnBoard === 'boolean' ? raw.fullscreenOnBoard : d.fullscreenOnBoard,
    startMuted: typeof raw.startMuted === 'boolean' ? raw.startMuted : d.startMuted,
    showHints: typeof raw.showHints === 'boolean' ? raw.showHints : d.showHints,
    debugOverlay: typeof raw.debugOverlay === 'boolean' ? raw.debugOverlay : d.debugOverlay,
    rawMouse: typeof raw.rawMouse === 'boolean' ? raw.rawMouse : d.rawMouse,
    smoothWalking: typeof raw.smoothWalking === 'boolean' ? raw.smoothWalking : d.smoothWalking,
    keyBindings: sanitizeKeyBindings(raw.keyBindings),
  };
}

class SettingsStore {
  private value: Settings;
  private listeners = new Set<() => void>();
  private systemReduced = false;
  /** Bumped when saved progress is erased, so screens showing it can re-read. */
  private progressEpoch = 0;

  constructor() {
    this.value = sanitize(safeReadJson<unknown>(KEY, null));

    if (typeof window !== 'undefined' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.systemReduced = mq.matches;
      mq.addEventListener?.('change', (e) => {
        this.systemReduced = e.matches;
        this.emit();
      });
    }
  }

  public get = (): Settings => this.value;

  public set(patch: Partial<Settings>) {
    this.value = sanitize({ ...this.value, ...patch });
    safeWriteJson(KEY, this.value);
    this.emit();
  }

  /** Re-reads settings and bumps progressEpoch after a save backup import. */
  public reloadFromStorage() {
    this.value = sanitize(safeReadJson<unknown>(KEY, null));
    this.progressEpoch++;
    this.emit();
  }

  public rebindKey(action: ActionId, code: string): RebindResult {
    const res = rebindAction(this.value.keyBindings, action, code);
    if (!res.rejected) {
      this.set({ keyBindings: res.bindings });
    }
    return res;
  }

  public resetKeyBindings() {
    this.set({ keyBindings: { ...DEFAULT_KEY_BINDINGS } });
  }

  /** Resets only accessibility preferences without touching Controls, Audio, Display, or saved progress. */
  public resetAccessibility() {
    this.set({ ...ACCESSIBILITY_DEFAULTS });
  }

  public subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  /** True when screen tearing, breathing and the heartbeat animation should be off. */
  public effectsReduced(): boolean {
    const m = this.value.screenEffects;
    return m === 'reduced' || (m === 'system' && this.systemReduced);
  }

  /** Effective train camera-shake scale (0 when Screen effects is Reduced). */
  public effectiveShakeScale(): number {
    return this.effectsReduced() ? 0 : this.value.cameraShake;
  }

  /** Effective head-bob and train sway scale (0 when Screen effects is Reduced). */
  public effectiveBobScale(): number {
    return this.effectsReduced() ? 0 : this.value.headBob;
  }

  /** True when EAS rapid flashing/flickering is permitted (off when Screen effects is Reduced or toggle off). */
  public effectiveEasFlashing(): boolean {
    return !this.effectsReduced() && this.value.easFlashingLights;
  }

  public systemPrefersReduced(): boolean {
    return this.systemReduced;
  }

  /** Clears everything in PROGRESS_KEYS (see savedProgress). Settings are kept. */
  public eraseProgress() {
    if (isSaveReadOnly()) return;
    for (const k of PROGRESS_KEYS) {
      try {
        localStorage.removeItem(k);
      } catch {
        /* ignore */
      }
    }
    this.progressEpoch++;
    this.emit();
  }

  public getProgressEpoch = (): number => this.progressEpoch;

  private emit() {
    this.listeners.forEach((fn) => fn());
  }
}

export const settings = new SettingsStore();

// The page's CSS animations, high-contrast palette, color-vision mode and UI text scale follow
// the in-game settings immediately (see index.css).
if (typeof document !== 'undefined') {
  const mark = () => {
    const root = document.documentElement;
    const cur = settings.get();
    root.setAttribute('data-effects', settings.effectsReduced() ? 'reduced' : 'full');
    root.setAttribute('data-contrast', cur.highContrast ? 'high' : 'normal');
    root.setAttribute('data-colormode', cur.colorVisionMode);
    root.style.setProperty('--ui-scale', String(cur.uiTextScale));
  };
  mark();
  settings.subscribe(mark);
}

/** React hook: current settings, re-rendering when they change. */
export function useSettings(): Settings {
  return useSyncExternalStore(settings.subscribe, settings.get, settings.get);
}

/** React hook: changes whenever saved progress is erased. */
export function useProgressEpoch(): number {
  return useSyncExternalStore(settings.subscribe, settings.getProgressEpoch, settings.getProgressEpoch);
}

/**
 * What "Erase saved progress" would remove, counted, so the confirmation can say exactly that.
 * Empty when there's nothing saved.
 */
export function savedProgress(): string[] {
  const read = (k: string): unknown => {
    try {
      return JSON.parse(localStorage.getItem(k) || 'null');
    } catch {
      return null;
    }
  };
  const count = (v: unknown, keep: (x: any) => boolean = () => true) =>
    Array.isArray(v) ? v.filter(keep).length : v && typeof v === 'object' ? Object.values(v).filter(keep).length : 0;
  const n = (k: number, one: string, many: string) => (k > 0 ? [`${k} ${k === 1 ? one : many}`] : []);
  const endings = new Set([
    ...Object.keys((read('gtrain-endings') as object) || {}),
    ...Object.keys((read('courtSq_endingsArchive') as object) || {}),
  ]).size;
  return [
    ...n(count(read('gtrain-runs')), 'finished ride', 'finished rides'),
    ...n(count(read('gtrain-psychlog'), (r) => r && r.seen > 0), 'Case Files entry', 'Case Files entries'),
    ...n(endings, 'ending', 'endings'),
    ...n(count(read('gtrain-tapes')), 'tape', 'tapes'),
    ...n(count(read('gtrain-polaroids')), 'print', 'prints'),
    ...n(count(read('gtrain-achievements')), 'badge', 'badges'),
    ...n(count(read('gtrain-echoes')), 'Echo', 'Echoes'),
    ...n(count(read('gtrain-ride-reports')), 'ride report', 'ride reports'),
    ...n(count(read('gtrain-passengers')), 'passenger dossier', 'passenger dossiers'),
    ...n(count((read('gtrain-eas') as { fragments?: object } | null)?.fragments), 'EAS broadcast fragment', 'EAS broadcast fragments'),
    ...(read('gtrain-campaign-checkpoint') ? ['1 campaign checkpoint'] : []),
  ];
}
