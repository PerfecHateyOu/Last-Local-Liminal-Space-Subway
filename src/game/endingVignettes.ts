/**
 * Staged 3D Ending Vignettes for all 8 Last Local endings (Phase 7).
 *
 * Each ending defines:
 * - A clock-isolated 3D camera composition, slow pan, and lighting/fog palette
 *   applied to the live Three.js subway scene behind ReportScreen
 * - A localized 3-beat epilogue sequence (`vignettes.<id>.heading` & `.beats`)
 *   that advances smoothly on its own timer or via skip/next controls without
 *   ever blocking ReportScreen or mutating simulation GT.
 */
import * as THREE from 'three';
import { t, tArray } from '../i18n';
import type { EndingId } from './endings';

export interface EndingVignetteSpec {
  id: EndingId;
  readonly heading: string;
  readonly beats: readonly string[];
  /** Camera starting pose inside the subway car/station scene. */
  camPos: [number, number, number];
  /** Gentle camera drift per second during the vignette. */
  camDrift: [number, number, number];
  /** Initial yaw & pitch (radians). */
  yaw: number;
  pitch: number;
  /** Subtle yaw drift (rad/s). */
  yawDrift: number;
  /** Scene mood tint (hex) for ambient/fog staging. */
  fogHex: number;
  lightHex: number;
  lightIntensity: number;
  /** Seconds per beat before advancing to the next beat. */
  beatDuration: number;
}

function makeSpec(
  id: EndingId,
  cfg: Omit<EndingVignetteSpec, 'id' | 'heading' | 'beats'>
): EndingVignetteSpec {
  return {
    id,
    ...cfg,
    get heading() {
      return t(`vignettes.${id}.heading`);
    },
    get beats() {
      return tArray(`vignettes.${id}.beats`);
    },
  };
}

export const ENDING_VIGNETTES: Record<EndingId, EndingVignetteSpec> = {
  secret_mask: makeSpec('secret_mask', {
    camPos: [3.2, 1.32, -0.55],
    camDrift: [0.06, 0.01, -0.02],
    yaw: 0.35,
    pitch: 0.05,
    yawDrift: -0.025,
    fogHex: 0x0d1512,
    lightHex: 0xdfeee0,
    lightIntensity: 0.58,
    beatDuration: 4.5,
  }),
  eternal_commute: makeSpec('eternal_commute', {
    camPos: [0, 1.18, 0.4],
    camDrift: [0, 0, -0.01],
    yaw: 0,
    pitch: -0.02,
    yawDrift: 0.015,
    fogHex: 0x0c0e0c,
    lightHex: 0xc9d2bd,
    lightIntensity: 0.42,
    beatDuration: 4.5,
  }),
  signal_archivist: makeSpec('signal_archivist', {
    camPos: [-5.8, 1.24, -0.7],
    camDrift: [-0.05, -0.01, -0.015],
    yaw: 0.25,
    pitch: -0.06,
    yawDrift: 0.02,
    fogHex: 0x081316,
    lightHex: 0x8cc2ff,
    lightIntensity: 0.44,
    beatDuration: 4.5,
  }),
  skyward_void: makeSpec('skyward_void', {
    camPos: [0.8, 1.4, -0.75],
    camDrift: [0.02, 0.025, -0.02],
    yaw: 0.05,
    pitch: 0.14,
    yawDrift: -0.015,
    fogHex: 0x16120c,
    lightHex: 0xffd79b,
    lightIntensity: 0.52,
    beatDuration: 4.5,
  }),
  dawn_horizon: makeSpec('dawn_horizon', {
    camPos: [0.4, 1.28, -0.2],
    camDrift: [0.04, 0.008, -0.015],
    yaw: -0.18,
    pitch: 0.06,
    yawDrift: 0.02,
    fogHex: 0x26231c,
    lightHex: 0xfff1d4,
    lightIntensity: 0.85,
    beatDuration: 4.5,
  }),
  exposed: makeSpec('exposed', {
    camPos: [0, 1.22, 0.35],
    camDrift: [0, -0.005, 0.01],
    yaw: 0,
    pitch: -0.04,
    yawDrift: 0,
    fogHex: 0x170c0c,
    lightHex: 0xd9a29b,
    lightIntensity: 0.4,
    beatDuration: 4.5,
  }),
  collapse: makeSpec('collapse', {
    camPos: [-1.4, 1.05, 0.15],
    camDrift: [-0.03, -0.008, 0],
    yaw: 0.22,
    pitch: -0.12,
    yawDrift: -0.03,
    fogHex: 0x0a0b0e,
    lightHex: 0x9aa4b2,
    lightIntensity: 0.35,
    beatDuration: 4.5,
  }),
  civilian_extraction: makeSpec('civilian_extraction', {
    camPos: [1.8, 1.26, -0.3],
    camDrift: [0.03, 0, -0.015],
    yaw: -0.25,
    pitch: 0.02,
    yawDrift: 0.015,
    fogHex: 0x101311,
    lightHex: 0xfff0d4,
    lightIntensity: 0.62,
    beatDuration: 4.5,
  }),
};

export interface VignetteState {
  endingId: EndingId;
  elapsed: number;
  beatIndex: number;
  done: boolean;
}

/**
 * Clock-isolated 3D ending vignette driver. Operates exclusively on its own
 * `elapsed` counter after `phase === 'end'`.
 */
export class EndingVignettePlayer {
  private state: VignetteState | null = null;
  private tmpColor = new THREE.Color();

  public start(endingId: EndingId): void {
    this.state = {
      endingId,
      elapsed: 0,
      beatIndex: 0,
      done: false,
    };
  }

  public stop(): void {
    this.state = null;
  }

  public skip(): void {
    if (!this.state) return;
    const spec = ENDING_VIGNETTES[this.state.endingId];
    this.state.beatIndex = Math.max(0, spec.beats.length - 1);
    this.state.done = true;
  }

  public nextBeat(): void {
    if (!this.state) return;
    const spec = ENDING_VIGNETTES[this.state.endingId];
    if (this.state.beatIndex + 1 < spec.beats.length) {
      this.state.beatIndex += 1;
      this.state.elapsed = this.state.beatIndex * spec.beatDuration;
    } else {
      this.state.done = true;
    }
  }

  public getState(): VignetteState | null {
    return this.state;
  }

  public getSpec(): EndingVignetteSpec | null {
    return this.state ? ENDING_VIGNETTES[this.state.endingId] : null;
  }

  public update(
    dt: number,
    camera: THREE.PerspectiveCamera,
    scene: THREE.Scene,
    carLights: readonly THREE.PointLight[],
    reducedEffects = false
  ): void {
    if (!this.state) return;
    const spec = ENDING_VIGNETTES[this.state.endingId];
    const safeDt = Math.max(0, Math.min(0.1, dt));
    this.state.elapsed += safeDt;

    const totalBeats = spec.beats.length;
    if (!this.state.done && totalBeats > 0) {
      const nextIdx = Math.min(totalBeats - 1, Math.floor(this.state.elapsed / spec.beatDuration));
      this.state.beatIndex = nextIdx;
      if (this.state.elapsed >= totalBeats * spec.beatDuration) {
        this.state.done = true;
      }
    }

    const motionT = reducedEffects ? 0 : Math.min(this.state.elapsed, 16);
    camera.position.set(
      spec.camPos[0] + spec.camDrift[0] * motionT,
      spec.camPos[1] + spec.camDrift[1] * motionT,
      spec.camPos[2] + spec.camDrift[2] * motionT
    );
    camera.rotation.set(spec.pitch, spec.yaw + spec.yawDrift * motionT, 0);

    if (scene.fog && 'color' in scene.fog) {
      this.tmpColor.setHex(spec.fogHex);
      (scene.fog as THREE.FogExp2).color.lerp(this.tmpColor, 1 - Math.exp(-2 * safeDt));
    }
    this.tmpColor.setHex(spec.lightHex);
    for (let i = 0; i < carLights.length; i++) {
      carLights[i].color.lerp(this.tmpColor, 1 - Math.exp(-2 * safeDt));
      carLights[i].intensity += (spec.lightIntensity - carLights[i].intensity) * (1 - Math.exp(-2 * safeDt));
    }
  }
}
