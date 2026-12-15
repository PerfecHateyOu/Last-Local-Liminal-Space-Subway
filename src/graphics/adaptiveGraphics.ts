import type * as THREE from 'three';
import type { GraphicsQuality } from '../settings';

export type PropDetailLevel = 'low' | 'medium' | 'high';
export type TargetFrameRate = 30 | 60;

export interface AdaptiveGraphicsConfig {
  mode: GraphicsQuality;
  isTouch: boolean;
  devicePixelRatio: number;
  isSoftwareGl?: boolean;
  targetFps?: TargetFrameRate;
}

export interface AdaptiveGraphicsState {
  level: 0 | 1 | 2 | 3;
  pixelRatio: number;
  propDetail: PropDetailLevel;
}

export interface AdaptiveGraphicsMetrics {
  mode: GraphicsQuality;
  targetFps: TargetFrameRate;
  level: 0 | 1 | 2 | 3;
  pixelRatio: number;
  propDetail: PropDetailLevel;
  medianMs: number;
  p95Ms: number;
  sustainedFps: number;
  sampleCount: number;
  cooldownRemainingSec: number;
}

const SOFTWARE_GL_PATTERNS = /swiftshader|llvmpipe|softpipe|mesa\s+offscreen|microsoft\s+basic\s+render|angle.*swiftshader/i;

/**
 * Best-effort software WebGL detector.
 * Gracefully returns false whenever WebGL debug renderer info is unavailable, masked, or throws.
 */
export function detectSoftwareWebGL(renderer?: THREE.WebGLRenderer | null): boolean {
  if (!renderer) return false;
  try {
    const gl = renderer.getContext?.();
    if (!gl) return false;
    const ext = gl.getExtension?.('WEBGL_debug_renderer_info');
    if (ext && typeof ext.UNMASKED_RENDERER_WEBGL === 'number') {
      const unmasked = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
      if (SOFTWARE_GL_PATTERNS.test(unmasked)) return true;
    }
    const vendorRenderer = String(gl.getParameter(gl.RENDERER) || '');
    return SOFTWARE_GL_PATTERNS.test(vendorRenderer);
  } catch {
    return false;
  }
}

/**
 * Best-effort pre-initialization software WebGL probe.
 * Releases the temporary probe context immediately so callers can disable MSAA/antialias
 * before allocating the main WebGLRenderer.
 */
export function probeSoftwareWebGL(): boolean {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (canvas.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) return false;
    let isSoft = false;
    try {
      const ext = gl.getExtension?.('WEBGL_debug_renderer_info');
      if (ext && typeof ext.UNMASKED_RENDERER_WEBGL === 'number') {
        const unmasked = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
        if (SOFTWARE_GL_PATTERNS.test(unmasked)) isSoft = true;
      }
      if (!isSoft) {
        const vendorRenderer = String(gl.getParameter(gl.RENDERER) || '');
        if (SOFTWARE_GL_PATTERNS.test(vendorRenderer)) isSoft = true;
      }
    } finally {
      gl.getExtension?.('WEBGL_lose_context')?.loseContext();
    }
    return isSoft;
  } catch {
    return false;
  }
}

const SAMPLE_CAPACITY = 90;
const MIN_SAMPLES_FOR_DECISION = 30;
const STEP_DOWN_SUSTAIN_SEC = 3.0;
const STEP_UP_SUSTAIN_SEC = 8.0;
const BASE_COOLDOWN_SEC = 6.0;
const THERMAL_BOUNCE_WINDOW_SEC = 30.0;
const MAX_COOLDOWN_SEC = 45.0;

/**
 * Target-relative adaptive graphics governor.
 *
 * - In manual modes ('low' | 'medium' | 'high'), quality stays locked and never silently changes.
 * - In 'auto' mode, tracks rolling median (p50) and p95 frame times against target-relative thresholds
 *   for 60 FPS or 30 FPS devices, stepping down render resolution before decorative props, and recovering
 *   when sustained headroom returns with thermal-throttling bounce dampening.
 */
export class AdaptiveGraphicsGovernor {
  private mode: GraphicsQuality;
  private readonly isTouch: boolean;
  private readonly isSoftwareGl: boolean;
  private dpr: number;
  private targetFps: TargetFrameRate;
  private level: 0 | 1 | 2 | 3;

  // Pre-allocated ring buffer & scratch sort buffer (zero per-frame allocations)
  private readonly samples = new Float64Array(SAMPLE_CAPACITY);
  private readonly sortedScratch = new Float64Array(SAMPLE_CAPACITY);
  private sampleHead = 0;
  private sampleCount = 0;

  private elapsedSec = 0;
  private degradeSec = 0;
  private headroomSec = 0;
  private cooldownSec = 0;
  private recoveryCooldownBaseSec = BASE_COOLDOWN_SEC;
  private lastStepUpAtSec = -999;

  private lastMedianMs = 16.67;
  private lastP95Ms = 16.67;

  constructor(config: AdaptiveGraphicsConfig) {
    this.mode = config.mode;
    this.isTouch = config.isTouch;
    this.isSoftwareGl = Boolean(config.isSoftwareGl);
    this.dpr = Math.max(1, config.devicePixelRatio || 1);
    this.targetFps = config.targetFps ?? (this.isSoftwareGl ? 30 : 60);
    this.level = this.initialLevelFor(this.mode);
    this.lastMedianMs = 1000 / this.targetFps;
    this.lastP95Ms = this.lastMedianMs;
  }

  private initialLevelFor(mode: GraphicsQuality): 0 | 1 | 2 | 3 {
    if (mode === 'low') return 0;
    if (mode === 'medium') return 2;
    if (mode === 'high') return 3;
    // Auto mode starts conservatively on detected software WebGL, medium-high on touch, high on desktop
    if (this.isSoftwareGl) return 1;
    return this.isTouch ? 2 : 3;
  }

  public setMode(mode: GraphicsQuality): AdaptiveGraphicsState {
    this.mode = mode;
    this.level = this.initialLevelFor(mode);
    this.resetWindows();
    this.cooldownSec = 0;
    this.recoveryCooldownBaseSec = BASE_COOLDOWN_SEC;
    return this.getState();
  }

  public setDevicePixelRatio(dpr: number): AdaptiveGraphicsState {
    this.dpr = Math.max(1, dpr || 1);
    return this.getState();
  }

  public setTargetFps(targetFps: TargetFrameRate): void {
    if (this.targetFps === targetFps) return;
    this.targetFps = targetFps;
    this.resetWindows();
  }

  public getState(): AdaptiveGraphicsState {
    const dpr = this.dpr;
    if (this.mode === 'low') {
      return { level: 0, pixelRatio: Math.min(dpr, 1.0), propDetail: 'low' };
    }
    if (this.mode === 'medium') {
      return { level: 2, pixelRatio: Math.min(dpr, 1.5), propDetail: 'medium' };
    }
    if (this.mode === 'high') {
      return { level: 3, pixelRatio: Math.min(dpr, this.isTouch ? 1.75 : 2.0), propDetail: 'high' };
    }

    // Auto ladder: scale pixel ratio first before hiding decorative exterior props.
    switch (this.level) {
      case 3:
        return { level: 3, pixelRatio: Math.min(dpr, this.isTouch ? 1.75 : 2.0), propDetail: 'high' };
      case 2:
        return { level: 2, pixelRatio: Math.min(dpr, 1.5), propDetail: 'high' };
      case 1:
        return { level: 1, pixelRatio: Math.min(dpr, 1.15), propDetail: 'medium' };
      case 0:
      default:
        return { level: 0, pixelRatio: Math.min(dpr, 1.0), propDetail: 'low' };
    }
  }

  public getMetrics(): AdaptiveGraphicsMetrics {
    const state = this.getState();
    return {
      mode: this.mode,
      targetFps: this.targetFps,
      level: state.level,
      pixelRatio: state.pixelRatio,
      propDetail: state.propDetail,
      medianMs: this.lastMedianMs,
      p95Ms: this.lastP95Ms,
      sustainedFps: this.lastMedianMs > 0 ? Math.min(120, 1000 / this.lastMedianMs) : this.targetFps,
      sampleCount: this.sampleCount,
      cooldownRemainingSec: Math.max(0, this.cooldownSec),
    };
  }

  /**
   * Feed a rendered frame delta into the governor.
   * Returns a new AdaptiveGraphicsState ONLY when the active quality level changes; otherwise null.
   */
  public recordFrame(deltaMs: number, isHidden: boolean, activeGameplay: boolean): AdaptiveGraphicsState | null {
    // Ignore hidden tabs, pause/menu frames, and massive stall spikes (e.g. tab wake, shader compile hiccup)
    if (isHidden || !activeGameplay || !Number.isFinite(deltaMs) || deltaMs <= 0 || deltaMs > 250) {
      if (isHidden) {
        this.resetWindows();
      }
      return null;
    }

    const dtSec = deltaMs / 1000;
    this.elapsedSec += dtSec;

    this.samples[this.sampleHead] = deltaMs;
    this.sampleHead = (this.sampleHead + 1) % SAMPLE_CAPACITY;
    if (this.sampleCount < SAMPLE_CAPACITY) this.sampleCount++;

    // Manual overrides stay locked and predictable — never auto-switch.
    if (this.mode !== 'auto') return null;

    if (this.cooldownSec > 0) {
      this.cooldownSec = Math.max(0, this.cooldownSec - dtSec);
    }

    if (this.sampleCount < MIN_SAMPLES_FOR_DECISION) return null;

    const { medianMs, p95Ms } = this.computePercentiles();
    this.lastMedianMs = medianMs;
    this.lastP95Ms = p95Ms;

    const budgetMs = 1000 / this.targetFps;
    // Target-relative thresholds so both 60 FPS desktop and 30 FPS mobile/low-power targets can step down AND recover.
    const degradeMedian = this.targetFps === 30 ? budgetMs * 1.15 : budgetMs * 1.18;
    const degradeP95 = this.targetFps === 30 ? budgetMs * 1.44 : budgetMs * 1.56;
    const recoverMedian = this.targetFps === 30 ? budgetMs * 0.82 : budgetMs * 0.87;
    const recoverP95 = this.targetFps === 30 ? budgetMs * 1.0 : budgetMs * 1.12;

    const degraded = medianMs > degradeMedian || p95Ms > degradeP95;
    const hasHeadroom = medianMs < recoverMedian && p95Ms < recoverP95;

    if (degraded) {
      this.degradeSec += dtSec;
      this.headroomSec = Math.max(0, this.headroomSec - dtSec * 2);
    } else if (hasHeadroom) {
      this.headroomSec += dtSec;
      this.degradeSec = Math.max(0, this.degradeSec - dtSec * 2);
    } else {
      // Stable hysteresis band: gently decay both accumulators so jitter never trips transitions
      this.degradeSec = Math.max(0, this.degradeSec - dtSec * 0.5);
      this.headroomSec = Math.max(0, this.headroomSec - dtSec * 0.5);
    }

    if (this.cooldownSec > 0) return null;

    if (this.degradeSec >= STEP_DOWN_SUSTAIN_SEC && this.level > 0) {
      // Detect thermal-throttling bounce (stepped up recently, then degraded again)
      if (this.elapsedSec - this.lastStepUpAtSec <= THERMAL_BOUNCE_WINDOW_SEC) {
        this.recoveryCooldownBaseSec = Math.min(MAX_COOLDOWN_SEC, Math.max(15, this.recoveryCooldownBaseSec * 1.8));
      }
      this.level = (this.level - 1) as 0 | 1 | 2 | 3;
      this.cooldownSec = BASE_COOLDOWN_SEC;
      this.resetWindows();
      return this.getState();
    }

    if (this.headroomSec >= STEP_UP_SUSTAIN_SEC && this.level < 3) {
      this.level = (this.level + 1) as 0 | 1 | 2 | 3;
      this.lastStepUpAtSec = this.elapsedSec;
      this.cooldownSec = this.recoveryCooldownBaseSec;
      this.resetWindows();
      return this.getState();
    }

    return null;
  }

  private resetWindows() {
    this.degradeSec = 0;
    this.headroomSec = 0;
    this.sampleCount = 0;
    this.sampleHead = 0;
  }

  private computePercentiles(): { medianMs: number; p95Ms: number } {
    const n = this.sampleCount;
    for (let i = 0; i < n; i++) {
      this.sortedScratch[i] = this.samples[i];
    }
    const view = this.sortedScratch.subarray(0, n);
    view.sort();
    const mid = Math.floor(n * 0.5);
    const medianMs = n % 2 === 1 ? view[mid] : (view[mid - 1] + view[mid]) * 0.5;
    const p95Idx = Math.min(n - 1, Math.floor(n * 0.95));
    return { medianMs, p95Ms: view[p95Idx] };
  }
}
