import { SEGS } from '../constants';
import type { SegmentDef, TransitLineRoute } from '../types';
import type { ObservationPin } from './observationDeck';

export type FreePlayLighting = 'midnight' | 'dusk' | 'dawn' | 'emergency';
export type FreePlayWeather = 'clear' | 'rain' | 'fog';
export type FreePlayCrowd = 'empty' | 'normal' | 'busy';
export type FreePlayAudioMix = 'balanced' | 'quiet' | 'rail_heavy';
export type FreePlayPhotoGuide = 'none' | 'thirds' | 'center';

export interface LightingMoodProfile {
  label: string;
  carIntensity: number;
  hemiIntensity: number;
  carTintHex: number;
  skyViolet: string;
  skyNavy: string;
  skyHaze: string;
}

export const FREE_PLAY_LIGHTING_PROFILES: Record<FreePlayLighting, LightingMoodProfile> = {
  midnight: {
    label: 'Midnight',
    carIntensity: 1.0,
    hemiIntensity: 1.0,
    carTintHex: 0xffffff,
    skyViolet: '#1c162b',
    skyNavy: '#0c1022',
    skyHaze: '#ff9944',
  },
  dusk: {
    label: 'Dusk',
    carIntensity: 0.96,
    hemiIntensity: 1.08,
    carTintHex: 0xffe6c4,
    skyViolet: '#3a2240',
    skyNavy: '#191a36',
    skyHaze: '#ff8a3d',
  },
  dawn: {
    label: 'Dawn',
    carIntensity: 1.04,
    hemiIntensity: 1.15,
    carTintHex: 0xdfefff,
    skyViolet: '#2d3a54',
    skyNavy: '#1b2842',
    skyHaze: '#e8b692',
  },
  emergency: {
    label: 'Emergency',
    carIntensity: 0.56,
    hemiIntensity: 0.68,
    carTintHex: 0xffb37a,
    skyViolet: '#140f1b',
    skyNavy: '#080912',
    skyHaze: '#a85224',
  },
};

export const FREE_PLAY_AUDIO_MIX_LEVELS: Record<FreePlayAudioMix, number> = {
  balanced: 1.0,
  quiet: 0.45,
  rail_heavy: 1.4,
};

/**
 * Isolated controller for Free Play 2.0 ride comfort & full sandbox state.
 * Keeps Story Mode strictly untouched and guarantees a single atomic reset on ride exit or restart.
 */
export class FreePlayController {
  public cruiseHold = false;
  public trestleOverride = false;
  public hudHidden = false;
  public lighting: FreePlayLighting = 'midnight';
  public weather: FreePlayWeather = 'clear';
  public crowd: FreePlayCrowd = 'normal';
  public audioMix: FreePlayAudioMix = 'balanced';
  public photoGuide: FreePlayPhotoGuide = 'none';
  public ambientHorrorEnabled = false;
  public observationPin: ObservationPin | null = null;
  public lastRecallNotice = '';

  public reset() {
    this.cruiseHold = false;
    this.trestleOverride = false;
    this.hudHidden = false;
    this.lighting = 'midnight';
    this.weather = 'clear';
    this.crowd = 'normal';
    this.audioMix = 'balanced';
    this.photoGuide = 'none';
    this.ambientHorrorEnabled = false;
    this.observationPin = null;
    this.lastRecallNotice = '';
  }

  /** Find the segment index for a non-false station stop number (2..N), or -1 if invalid. */
  public static findStopSegmentIndex(stopNumber: number): number {
    return SEGS.findIndex((s) => !s.b && s.stop === stopNumber);
  }

  /** Next non-false segment index after `currentIdx`, wrapping cleanly for endless cruise hold. */
  public static nextNonFalseSegmentIndex(currentIdx: number): number {
    const nextIdx = currentIdx + 1 < SEGS.length ? currentIdx + 1 : 0;
    return SEGS[nextIdx]?.b && nextIdx + 1 < SEGS.length ? nextIdx + 1 : nextIdx;
  }

  /** Computes whether stations A & B should render open-air viaduct geometry given route, segment, and trestle override. */
  public static resolveOpenAirState(
    routeId: TransitLineRoute['id'],
    seg: SegmentDef | null,
    trestleOverride: boolean
  ): { stationAOpenAir: boolean; stationBOpenAir: boolean } {
    const onG = routeId === 'G';
    const naturalA = onG && !!seg && seg.stop === 13;
    const naturalB = onG && !!seg && seg.stop === 12 && !seg.b;
    return {
      stationAOpenAir: trestleOverride || naturalA,
      stationBOpenAir: trestleOverride || naturalB,
    };
  }
}
