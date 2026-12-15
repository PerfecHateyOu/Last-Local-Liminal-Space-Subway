/**
 * Web Audio Engine for LAST LOCAL
 * Procedural synthesizers for subway ambience, rumble, track clacks, chimes,
 * curve screeches, whispers, and heartbeats. Zero external audio file dependencies.
 */

import { PauseMusic } from './pauseMusic';
import { RideMusic, type RideMusicCue } from './rideMusic';
import { Intercom } from './intercom';
import { PaVoice } from './paVoice';
import { LastLocalAnnouncementLoop } from './lastLocalAnnouncement';
import { TapePlayback } from './tapePlayback';
import { EvpAudio, type EvpSoundState } from './evpAudio';
import { EasAudio } from './easAudio';
import { settings } from '../settings';

/*
 * Signal chain:
 *   game sounds + bed ─► masterGain (game bus: run level, ducked while paused) ─► gameVol ─┐
 *   pause music (the clean tune) ──────────────────────────────────────────────► musicVol ─┤
 *   ride music (the tune going wrong, rideMusic.ts) ─► its own pause duck ─────► musicVol ─┴► outGain (mute) ─► speakers
 *
 * gameVol and musicVol are the player's volume settings; they never move otherwise.
 */
export class AudioEngine {
  private ac: AudioContext | null = null;
  private outGain: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private gameVol: GainNode | null = null;
  private musicVol: GainNode | null = null;
  private pauseMusic: PauseMusic | null = null;
  private rideMusic: RideMusic | null = null;
  private intercomVoice: Intercom | null = null;
  private paVoice: PaVoice | null = null;
  private easAudio: EasAudio | null = null;
  private lastLocalAnnouncement: LastLocalAnnouncementLoop | null = null;
  private ducked: boolean = false;
  private rideSilenced: boolean = false;
  private bedGain: GainNode | null = null;
  private rumbleGain: GainNode | null = null;
  private lpFilter: BiquadFilterNode | null = null;
  private whiteBuffer: AudioBuffer | null = null;
  private brownBuffer: AudioBuffer | null = null;
  private isMuted: boolean = false;
  private masterVolume: number = 0.85;
  private unsubscribeSettings: (() => void) | null = null;
  private persistentSources: AudioScheduledSourceNode[] = [];
  private persistentNodes: AudioNode[] = [];
  private activeTransients = new Set<{ source: AudioScheduledSourceNode; nodes: readonly AudioNode[] }>();

  /** Cancels any pending AudioParam automation and snaps the parameter to `value` immediately. */
  private snapParam(param: AudioParam | null | undefined, value: number) {
    if (!this.ac || !param) return;
    const now = this.ac.currentTime;
    if (typeof param.cancelScheduledValues === 'function') {
      param.cancelScheduledValues(now);
    }
    param.setValueAtTime(value, now);
    param.value = value;
  }

  /** Disconnects transient one-shot Web Audio nodes once their scheduled source finishes. */
  private trackTransient(source: AudioScheduledSourceNode, nodes: readonly AudioNode[]) {
    const entry = { source, nodes };
    this.activeTransients.add(entry);
    source.onended = () => {
      source.onended = null;
      this.activeTransients.delete(entry);
      for (const n of nodes) {
        try {
          n.disconnect();
        } catch {
          /* already disconnected */
        }
      }
    };
  }

  public getActiveTransientCount(): number {
    return this.activeTransients.size;
  }

  public init(startMuted: boolean = false) {
    if (this.ac) return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      this.ac = new AudioCtx();
      this.isMuted = startMuted;

      // Final output: mute lives here so it covers game audio and pause music alike
      this.outGain = this.ac.createGain();
      this.outGain.gain.setValueAtTime(this.isMuted ? 0 : 1, this.ac.currentTime);
      this.outGain.connect(this.ac.destination);

      // Player volume settings
      const v = settings.get();
      this.gameVol = this.ac.createGain();
      this.gameVol.gain.setValueAtTime(v.gameVolume, this.ac.currentTime);
      this.gameVol.connect(this.outGain);
      this.musicVol = this.ac.createGain();
      this.musicVol.gain.setValueAtTime(v.musicVolume, this.ac.currentTime);
      this.musicVol.connect(this.outGain);
      this.unsubscribeSettings?.();
      this.unsubscribeSettings = settings.subscribe(() => this.applyVolumeSettings());

      // Game bus
      this.masterGain = this.ac.createGain();
      this.masterGain.gain.setValueAtTime(this.masterVolume, this.ac.currentTime);
      this.masterGain.connect(this.gameVol);

      this.pauseMusic = new PauseMusic(this.ac, this.musicVol);
      this.rideMusic = new RideMusic(this.ac, this.musicVol);

      // Generate White and Brown noise buffers
      const sr = this.ac.sampleRate;
      const brownLen = sr * 3;
      this.brownBuffer = this.ac.createBuffer(1, brownLen, sr);
      const bd = this.brownBuffer.getChannelData(0);
      let lastBrown = 0;
      for (let i = 0; i < brownLen; i++) {
        lastBrown = (lastBrown + 0.02 * (Math.random() * 2 - 1)) / 1.02;
        bd[i] = lastBrown * 3.5;
      }

      const whiteLen = sr * 2;
      this.whiteBuffer = this.ac.createBuffer(1, whiteLen, sr);
      const wd = this.whiteBuffer.getChannelData(0);
      for (let i = 0; i < whiteLen; i++) {
        wd[i] = Math.random() * 2 - 1;
      }

      // Background intercom on the game bus: ducked on pause, covered by mute.
      this.intercomVoice = new Intercom(this.ac, this.masterGain, this.whiteBuffer);

      // Intelligible PA voice on the game bus: stopped on pause/tape, covered by mute and game volume.
      this.paVoice = new PaVoice(this.ac, this.masterGain);

      // Original fictional Emergency Alert System synthesizer on the game bus.
      this.easAudio = new EasAudio(this.ac, this.masterGain, this.whiteBuffer);

      // The 'last-local-announcement': a late-night conductor's voice over the intro, once per ride
      this.lastLocalAnnouncement = new LastLocalAnnouncementLoop(this.ac, this.masterGain, this.whiteBuffer);

      // Bed bus (hum + train rumble)
      this.bedGain = this.ac.createGain();
      this.bedGain.gain.setValueAtTime(1, this.ac.currentTime);
      this.bedGain.connect(this.masterGain);

      // Lowpass filter for rumble
      this.lpFilter = this.ac.createBiquadFilter();
      this.lpFilter.type = 'lowpass';
      this.lpFilter.frequency.setValueAtTime(300, this.ac.currentTime);

      this.rumbleGain = this.ac.createGain();
      this.rumbleGain.gain.setValueAtTime(0.04, this.ac.currentTime);

      // Loop brown noise source
      const brownSource = this.ac.createBufferSource();
      brownSource.buffer = this.brownBuffer;
      brownSource.loop = true;
      brownSource.connect(this.lpFilter);
      this.lpFilter.connect(this.rumbleGain);
      this.rumbleGain.connect(this.bedGain);
      brownSource.start();

      // Subway traction motor hum harmonics (120Hz 60Hz hum and 240Hz harmonic)
      const hum1 = this.ac.createOscillator();
      hum1.type = 'sine';
      hum1.frequency.setValueAtTime(120, this.ac.currentTime);
      const hum1Gain = this.ac.createGain();
      hum1Gain.gain.setValueAtTime(0.012, this.ac.currentTime);
      hum1.connect(hum1Gain);
      hum1Gain.connect(this.bedGain);
      hum1.start();

      const hum2 = this.ac.createOscillator();
      hum2.type = 'triangle';
      hum2.frequency.setValueAtTime(240, this.ac.currentTime);
      const hum2Gain = this.ac.createGain();
      hum2Gain.gain.setValueAtTime(0.004, this.ac.currentTime);
      hum2.connect(hum2Gain);
      hum2Gain.connect(this.bedGain);
      hum2.start();

      this.persistentSources.push(brownSource, hum1, hum2);
      this.persistentNodes.push(
        brownSource,
        hum1,
        hum1Gain,
        hum2,
        hum2Gain,
        this.lpFilter,
        this.rumbleGain,
        this.bedGain,
        this.masterGain,
        this.gameVol,
        this.musicVol,
        this.outGain
      );
    } catch (e) {
      console.warn('AudioContext failed to initialize:', e);
      this.ac = null;
    }
  }

  public wake() {
    if (this.ac && this.ac.state === 'suspended') {
      this.ac.resume().catch(() => {});
    }
  }

  public suspend() {
    if (this.ac && this.ac.state === 'running') {
      this.ac.suspend().catch(() => {});
    }
  }

  /** Stops and disconnects all active one-shot transient audio nodes (e.g., on ride restart or teardown). */
  public stopTransients() {
    for (const entry of Array.from(this.activeTransients)) {
      entry.source.onended = null;
      this.activeTransients.delete(entry);
      try {
        entry.source.stop();
      } catch {
        /* already stopped */
      }
      for (const n of entry.nodes) {
        try {
          n.disconnect();
        } catch {
          /* already disconnected */
        }
      }
    }
  }

  /**
   * Stops transient ride sounds and immediately silences all persistent train ambience buses
   * (bed hum, rumble, open-air wind, gangway roar, master game bus) while cancelling pending
   * gain automation. Preserves the shared AudioContext for legitimate remounts without creating
   * duplicate persistent sources.
   */
  public silenceRide() {
    this.rideSilenced = true;
    this.stopTape();
    this.stopPaVoice();
    this.easAudio?.stopAll();
    this.stopLastLocalAnnouncement(0);
    this.pauseMusic?.stop();
    this.rideMusic?.setPaused(true);
    this.openAirLevel = 0;
    this.gangwayRoarLevel = 0;
    if (this.evpAudio) {
      this.evpAudio.update({ raised: false, recording: false, meter: 0, lock: null, voice: 0 });
    }
    this.stopTransients();
    if (this.ac) {
      const now = this.ac.currentTime;
      this.snapParam(this.openAirGain?.gain, 0);
      this.snapParam(this.gangwayRoarGain?.gain, 0);
      this.snapParam(this.rumbleGain?.gain, 0);
      this.snapParam(this.bedGain?.gain, 0);
      this.snapParam(this.masterGain?.gain, 0);
      if (this.lpFilter && typeof this.lpFilter.frequency.cancelScheduledValues === 'function') {
        this.lpFilter.frequency.cancelScheduledValues(now);
      }
    }
  }

  /**
   * Restores persistent ride ambience after teardown/remount or when starting a new ride.
   * Respects mute (`outGain`), user volume settings (`gameVol`/`musicVol`), and avoids
   * duplicate source creation.
   */
  public restoreRideAmbience(masterLevel: number = 0.85, bedLevel: number = 1.0, rampTime: number = 0.25) {
    this.rideSilenced = false;
    this.ducked = false;
    this.masterVolume = masterLevel;
    if (!this.ac) return;
    const now = this.ac.currentTime;
    this.applyVolumeSettings();
    if (this.outGain) {
      if (typeof this.outGain.gain.cancelScheduledValues === 'function') {
        this.outGain.gain.cancelScheduledValues(now);
      }
      this.outGain.gain.setTargetAtTime(this.isMuted ? 0 : 1, now, 0.04);
    }
    if (this.masterGain) {
      if (typeof this.masterGain.gain.cancelScheduledValues === 'function') {
        this.masterGain.gain.cancelScheduledValues(now);
      }
      this.masterGain.gain.setTargetAtTime(masterLevel, now, rampTime);
    }
    if (this.bedGain) {
      if (typeof this.bedGain.gain.cancelScheduledValues === 'function') {
        this.bedGain.gain.cancelScheduledValues(now);
      }
      this.bedGain.gain.setTargetAtTime(bedLevel, now, rampTime);
    }
    if (this.rumbleGain) {
      if (typeof this.rumbleGain.gain.cancelScheduledValues === 'function') {
        this.rumbleGain.gain.cancelScheduledValues(now);
      }
      this.rumbleGain.gain.setTargetAtTime(0.04, now, rampTime);
    }
  }

  /** Read-only handle to the final output node for instrumented lifecycle audio measurement. */
  public getOutputNode(): GainNode | null {
    return this.outGain;
  }

  /** Read-only handle to the shared AudioContext for instrumented lifecycle audio measurement. */
  public getAudioContext(): AudioContext | null {
    return this.ac;
  }

  public isRideSilenced(): boolean {
    return this.rideSilenced;
  }

  /** Full audio graph teardown (used in lifecycle tests or explicit shutdown). */
  public dispose() {
    this.silenceRide();
    this.unsubscribeSettings?.();
    this.unsubscribeSettings = null;
    this.evpAudio?.dispose();
    this.evpAudio = null;
    for (const s of this.persistentSources) {
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    for (const n of this.persistentNodes) {
      try {
        n.disconnect();
      } catch {
        /* already disconnected */
      }
    }
    this.persistentSources.length = 0;
    this.persistentNodes.length = 0;
    const ac = this.ac;
    this.ac = null;
    this.outGain = null;
    this.masterGain = null;
    this.gameVol = null;
    this.musicVol = null;
    this.bedGain = null;
    this.rumbleGain = null;
    this.lpFilter = null;
    this.openAirGain = null;
    this.openAirLevel = 0;
    this.gangwayRoarGain = null;
    this.gangwayRoarLevel = 0;
    this.pauseMusic = null;
    this.rideMusic = null;
    this.intercomVoice = null;
    this.paVoice = null;
    this.lastLocalAnnouncement = null;
    this.whiteBuffer = null;
    this.brownBuffer = null;
    this.ducked = false;
    this.rideSilenced = false;
    if (ac && typeof ac.close === 'function' && ac.state !== 'closed') {
      ac.close().catch(() => {});
    }
  }

  public toggleMute(): boolean {
    this.setMute(!this.isMuted);
    return this.isMuted;
  }

  public setMute(muted: boolean) {
    this.isMuted = muted;
    if (this.ac && this.outGain) {
      this.outGain.gain.setTargetAtTime(muted ? 0 : 1, this.ac.currentTime, 0.05);
    }
  }

  private applyVolumeSettings() {
    if (!this.ac || !this.gameVol || !this.musicVol) return;
    const v = settings.get();
    // Short ramp so dragging a slider doesn't click.
    this.gameVol.gain.setTargetAtTime(v.gameVolume, this.ac.currentTime, 0.03);
    this.musicVol.gain.setTargetAtTime(v.musicVolume, this.ac.currentTime, 0.03);
  }

  private evpAudio: EvpAudio | null = null;

  /** The EVP recorder's sound (hiss, tuning whistle, voices). Built on first use. */
  public evpUpdate(state: EvpSoundState) {
    if (!this.ac || !this.masterGain || !this.whiteBuffer) return;
    if (!this.evpAudio) {
      if (!state.raised) return;
      this.evpAudio = new EvpAudio(this.ac, this.masterGain, this.whiteBuffer);
    }
    this.evpAudio.update(state);
  }

  private tape: TapePlayback | null = null;

  /** Play a tape out loud (see tapePlayback.ts). Returns its duration in seconds, 0 if audio is off. */
  public playTape(voiceTier: number): number {
    this.stopTape();
    this.stopPaVoice();
    if (!this.ac || !this.gameVol || !this.whiteBuffer) return 0;
    this.tape = new TapePlayback(this.ac, this.gameVol, this.whiteBuffer, voiceTier);
    return this.tape.duration;
  }

  public stopTape() {
    this.tape?.stop();
    this.tape = null;
  }

  /** For tests: the playback's output level (0 when nothing is playing). */
  public getTapeLevel(): number {
    return this.tape?.level ?? 0;
  }

  public getEvpAudio(): EvpAudio | null {
    return this.evpAudio;
  }

  public getMuted(): boolean {
    return this.isMuted;
  }

  /** Run-level volume of the game bus (e.g. 0.2 on the report screen). Kept while ducked for pause. */
  public setMasterLevel(level: number, rampTime: number = 0.3) {
    this.masterVolume = level;
    if (level > 0) this.rideSilenced = false;
    if (this.ac && this.masterGain && !this.ducked) {
      const now = this.ac.currentTime;
      if (typeof this.masterGain.gain.cancelScheduledValues === 'function') {
        this.masterGain.gain.cancelScheduledValues(now);
      }
      this.masterGain.gain.setTargetAtTime(level, now, rampTime);
    }
  }

  /**
   * Pause: fade the game and the ride's music out, and the clean pause tune in. The ride's music
   * keeps its place (it runs on game time) and picks up where it was on resume.
   * The audio context keeps running; use suspend() instead when the tab is hidden.
   */
  public enterPause() {
    if (!this.ac || !this.masterGain) return;
    this.ducked = true;
    this.stopPaVoice();
    this.masterGain.gain.setTargetAtTime(0, this.ac.currentTime, 0.12);
    this.rideMusic?.setPaused(true);
    this.pauseMusic?.start();
  }

  /** Resume: fade the pause tune out and the game (and the ride's music) back in. */
  public exitPause() {
    if (!this.ac || !this.masterGain) return;
    this.ducked = false;
    this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ac.currentTime, 0.3);
    this.rideMusic?.setPaused(false);
    this.pauseMusic?.stop();
  }

  /** The ride's music, every frame the game runs (see rideMusic.ts). */
  public updateRideMusic(dt: number, cue: RideMusicCue) {
    this.rideMusic?.update(dt, cue);
  }

  /** A new ride: the ride's music goes back to the top of the tune. */
  public resetRideMusic() {
    this.rideMusic?.reset();
  }

  /** For tests. */
  public getRideMusic(): RideMusic | null {
    return this.rideMusic;
  }

  /** For tests and the debug overlay. */
  public getPauseMusic(): PauseMusic | null {
    return this.pauseMusic;
  }

  /** One garbled background announcement, shaped by sanity tier. Returns its duration (s), 0 if audio is off. */
  public intercom(tier: number): number {
    return this.intercomVoice ? this.intercomVoice.play(tier) : 0;
  }

  public getIntercom(): Intercom | null {
    return this.intercomVoice;
  }

  /** Speak one intelligible PA announcement through the car speaker. Returns duration (s), 0 if audio is off. */
  public speakPA(text: string, opts?: { chime?: boolean }): number {
    return this.paVoice ? this.paVoice.speak(text, opts) : 0;
  }

  public stopPaVoice() {
    this.paVoice?.stop();
  }

  public getPaVoice(): PaVoice | null {
    return this.paVoice;
  }

  /**
   * The 'last-local-announcement': the distorted late-night conductor announcement, played once
   * during the intro.
   */
  public startLastLocalAnnouncement(t0?: number) {
    this.lastLocalAnnouncement?.start(t0);
  }

  public stopLastLocalAnnouncement(fadeDuration: number = 0.8) {
    this.lastLocalAnnouncement?.stop(fadeDuration);
  }

  public getLastLocalAnnouncement(): LastLocalAnnouncementLoop | null {
    return this.lastLocalAnnouncement;
  }

  public setBedLevel(level: number, rampTime: number = 0.3) {
    if (this.rideSilenced && level <= 0.0001) return;
    if (this.ac && this.bedGain) {
      const now = this.ac.currentTime;
      if (typeof this.bedGain.gain.cancelScheduledValues === 'function') {
        this.bedGain.gain.cancelScheduledValues(now);
      }
      this.bedGain.gain.setTargetAtTime(level, now, rampTime);
    }
  }

  public updateTrainSpeed(speedRatio: number) {
    if (this.rideSilenced || !this.ac || !this.rumbleGain || !this.lpFilter) return;
    const now = this.ac.currentTime;
    const targetRumble = 0.03 + 0.1 * speedRatio;
    const targetLp = 220 + 360 * speedRatio;
    this.rumbleGain.gain.setTargetAtTime(targetRumble, now, 0.15);
    this.lpFilter.frequency.setTargetAtTime(targetLp, now, 0.15);
  }

  public clack() {
    if (!this.ac || !this.masterGain) return;
    const t = this.ac.currentTime;
    [0, 0.12].forEach((offset) => {
      this.noiseHit(t + offset, 0.08, 950, 1.3, 0.28);
      this.noiseHit(t + offset, 0.14, 130, 0.9, 0.5);
    });
  }

  public chime(altered: boolean = false): boolean {
    if (!this.ac || !this.masterGain) return false;
    const t = this.ac.currentTime;
    // MTA iconic two-tone chime
    this.tone(659, t, 0.9, 0.07);
    this.tone(altered ? 622 : 523, t + 0.45, 1.25, 0.07);
    return this.ac.state === 'running' && !this.isMuted
      && (this.gameVol?.gain.value ?? 0) > 0 && this.masterGain.gain.value > 0;
  }

  public blip() {
    if (!this.ac) return;
    this.tone(740, this.ac.currentTime, 0.12, 0.025, 'triangle');
  }

  /** Lub-dub. The gap shrinks with the beat period so fast heartbeats don't overlap. */
  public thump(period: number = 1.05) {
    if (!this.ac) return;
    const t = this.ac.currentTime;
    const gap = Math.min(0.24, period * 0.38);
    const len = Math.min(0.22, period * 0.35);
    this.tone(52, t, len, 0.22);
    this.tone(48, t + gap, len + 0.03, 0.16);
  }

  private stepSide = 1;

  /**
   * Surface-aware footstep: damped rubber sole on vinyl car floor vs. hollow metallic clank
   * on the inter-car gangway steel bridge plate. Subtle alternating stereo pan.
   */
  public step(surface: 'car' | 'gangway' = 'car') {
    if (!this.ac || !this.masterGain) return;
    const t = this.ac.currentTime;
    this.stepSide = -this.stepSide;
    const pan = this.stepSide * (0.18 + Math.random() * 0.14);

    if (surface === 'gangway') {
      // Hollow steel bridge plate thud + metallic ring overtone
      this.noiseHit(t, 0.075, 190 + Math.random() * 35, 1.4, 0.24, pan);
      this.noiseHit(t + 0.006, 0.065, 960 + Math.random() * 140, 5.5, 0.16, pan);
      this.noiseHit(t + 0.01, 0.045, 2280 + Math.random() * 260, 10, 0.065, pan);
    } else {
      // Damped sneaker/boot heel on speckled MTA vinyl floor + subtle grit scuff
      this.noiseHit(t, 0.085, 290 + Math.random() * 60, 1.1, 0.17, pan);
      this.noiseHit(t + 0.012, 0.045, 1180 + Math.random() * 220, 2.2, 0.055, pan);
    }
  }

  /**
   * Subtle coat/fiberglass settle sound when sitting onto or standing up from a subway bench.
   */
  public seatFoley(action: 'sit' | 'stand') {
    if (!this.ac || !this.masterGain) return;
    const t = this.ac.currentTime;
    if (action === 'sit') {
      // Soft fabric shift + damped hollow fiberglass bench thump
      this.noiseHit(t, 0.14, 620, 1.4, 0.075);
      this.noiseHit(t + 0.04, 0.11, 165, 1.2, 0.14);
    } else {
      // Cloth rustle + crisp sole plant onto floor
      this.noiseHit(t, 0.12, 860, 1.6, 0.065);
      this.noiseHit(t + 0.05, 0.075, 290, 1.2, 0.11);
    }
  }

  /**
   * Synchronize Web Audio AudioListener pose to the player's 3D camera.
   * Allocation-free; gracefully handles both modern AudioParam listeners and
   * legacy/mocked contexts without throwing.
   */
  public updateListener(x: number, y: number, z: number, yaw: number, pitch: number): void {
    const listener = this.ac?.listener;
    if (!listener) return;
    const fx = -Math.sin(yaw) * Math.cos(pitch);
    const fy = Math.sin(pitch);
    const fz = -Math.cos(yaw) * Math.cos(pitch);
    const now = this.ac!.currentTime;
    try {
      if (listener.positionX && typeof listener.positionX.setValueAtTime === 'function') {
        listener.positionX.setValueAtTime(x, now);
        listener.positionY.setValueAtTime(y, now);
        listener.positionZ.setValueAtTime(z, now);
      } else if (typeof listener.setPosition === 'function') {
        listener.setPosition(x, y, z);
      }
      if (listener.forwardX && typeof listener.forwardX.setValueAtTime === 'function') {
        listener.forwardX.setValueAtTime(fx, now);
        listener.forwardY.setValueAtTime(fy, now);
        listener.forwardZ.setValueAtTime(fz, now);
        listener.upX.setValueAtTime(0, now);
        listener.upY.setValueAtTime(1, now);
        listener.upZ.setValueAtTime(0, now);
      } else if (typeof listener.setOrientation === 'function') {
        listener.setOrientation(fx, fy, fz, 0, 1, 0);
      }
    } catch {
      /* ignore browser listener quirks */
    }
  }

  /**
   * Build a 3D HRTF PannerNode for world-positioned sound sources, falling back
   * cleanly to StereoPannerNode when createPanner is unavailable or only a stereo pan is supplied.
   */
  public createSpatialNode(
    pos?: { x: number; y: number; z: number },
    fallbackPan?: number
  ): AudioNode | null {
    if (!this.ac) return null;
    if (pos && typeof this.ac.createPanner === 'function') {
      const panner = this.ac.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = 1.4;
      panner.maxDistance = 32;
      panner.rolloffFactor = 1.1;
      const now = this.ac.currentTime;
      if (panner.positionX && typeof panner.positionX.setValueAtTime === 'function') {
        panner.positionX.setValueAtTime(pos.x, now);
        panner.positionY.setValueAtTime(pos.y, now);
        panner.positionZ.setValueAtTime(pos.z, now);
      } else if (typeof panner.setPosition === 'function') {
        panner.setPosition(pos.x, pos.y, pos.z);
      }
      return panner;
    }
    if (fallbackPan !== undefined && typeof this.ac.createStereoPanner === 'function') {
      const sp = this.ac.createStereoPanner();
      sp.pan.value = Math.max(-1, Math.min(1, fallbackPan));
      return sp;
    }
    return null;
  }

  /**
   * Subtle 3D-spatialized (or stereo-panned) distant knock on a cab partition or metal bulkhead.
   */
  public bulkheadKnock(pan: number = 0, pos?: { x: number; y: number; z: number }) {
    if (!this.ac || !this.masterGain) return;
    const t = this.ac.currentTime;
    for (const offset of [0, 0.24]) {
      this.noiseHit(t + offset, 0.08, 220, 2.4, 0.12, pan, pos);
      this.noiseHit(t + offset, 0.05, 840, 6.0, 0.045, pan, pos);
    }
  }

  /**
   * Faint trailing footstep echo heard behind the player in empty adjacent cars (Cars A & C).
   */
  public distantFootstep(pan: number = 0, pos?: { x: number; y: number; z: number }) {
    if (!this.ac || !this.masterGain) return;
    const t = this.ac.currentTime;
    this.noiseHit(t, 0.09, 340, 1.8, 0.075, pan, pos);
    const secondPos = pos ? { x: pos.x * 0.88, y: pos.y, z: pos.z } : undefined;
    this.noiseHit(t + 0.42, 0.085, 310, 1.8, 0.05, pan * 0.7, secondPos);
  }

  /** Short 3D-spatialized tonal pulse (relay chime, distant voicemail cut, glass hum). */
  public spatialTone(
    freq: number,
    dur: number,
    gainLevel: number,
    pos?: { x: number; y: number; z: number },
    fallbackPan: number = 0,
    type: OscillatorType = 'sine'
  ) {
    if (!this.ac || !this.masterGain) return;
    const t = this.ac.currentTime;
    const osc = this.ac.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);

    const gain = this.ac.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(gainLevel, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    const nodes: AudioNode[] = [osc, gain];
    let outNode: AudioNode = gain;
    const spatial = this.createSpatialNode(pos, fallbackPan);
    if (spatial) {
      outNode = gain.connect(spatial);
      nodes.push(spatial);
    }
    osc.connect(gain);
    outNode.connect(this.masterGain);
    this.trackTransient(osc, nodes);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  /**
   * Subtle, randomized environmental glitch or metallic sound played whenever a flag
   * registers. It plays for every flag, right or wrong: flags are private, and accuracy
   * is only revealed in the travel report, so the sound must not confirm a real anomaly.
   */
  public flagRegistered() {
    if (!this.ac || !this.masterGain) return;
    const t = this.ac.currentTime;
    const variation = Math.floor(Math.random() * 5);
    const pan = Math.random() * 1.6 - 0.8;

    switch (variation) {
      case 0: {
        // Metallic Resonant Tine Ring (eerie, high harmonic chime)
        const f1 = 1480 + (Math.random() * 120 - 60);
        const f2 = f1 * 1.51; // slightly dissonant overtone
        this.tone(f1, t, 0.65, 0.045, 'sine');
        this.tone(f2, t, 0.45, 0.025, 'triangle');
        // Subtle metallic attack ping
        this.noiseHit(t, 0.04, 2800, 16, 0.06, pan);
        break;
      }
      case 1: {
        // Environmental Tape / Electrical Frequency Glitch
        this.noiseHit(t, 0.035, 3400, 8, 0.07, pan);
        this.noiseHit(t + 0.05, 0.025, 1800, 12, 0.05, -pan);

        const osc = this.ac.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(680, t + 0.02);
        osc.frequency.exponentialRampToValueAtTime(240, t + 0.28);

        const filter = this.ac.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(900, t + 0.02);
        filter.frequency.exponentialRampToValueAtTime(300, t + 0.28);

        const gain = this.ac.createGain();
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(0.04, t + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);

        let outNode: AudioNode = gain;
        const nodes: AudioNode[] = [osc, filter, gain];
        if (this.ac.createStereoPanner) {
          const panner = this.ac.createStereoPanner();
          panner.pan.value = pan;
          outNode = gain.connect(panner);
          nodes.push(panner);
        }

        osc.connect(filter).connect(gain);
        outNode.connect(this.masterGain);
        this.trackTransient(osc, nodes);
        osc.start(t + 0.02);
        osc.stop(t + 0.3);
        break;
      }
      case 2: {
        // Metallic Resonant Subway Scrape / Shiver
        if (this.whiteBuffer) {
          const s = this.ac.createBufferSource();
          s.buffer = this.whiteBuffer;
          const f = this.ac.createBiquadFilter();
          f.type = 'bandpass';
          f.Q.value = 24;
          f.frequency.setValueAtTime(2600, t);
          f.frequency.exponentialRampToValueAtTime(1450, t + 0.45);

          const g = this.ac.createGain();
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(0.055, t + 0.04);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);

          let outNode: AudioNode = g;
          const nodes: AudioNode[] = [s, f, g];
          if (this.ac.createStereoPanner) {
            const panner = this.ac.createStereoPanner();
            panner.pan.value = pan;
            outNode = g.connect(panner);
            nodes.push(panner);
          }

          s.connect(f).connect(g);
          outNode.connect(this.masterGain);
          this.trackTransient(s, nodes);
          s.start(t, Math.random());
          s.stop(t + 0.5);
        }

        // Sub/metallic hollow undertone with eerie beat frequency
        this.tone(1185, t, 0.4, 0.03, 'sine');
        this.tone(1202, t, 0.4, 0.03, 'sine');
        break;
      }
      case 3: {
        // Fluorescent Ballast Surge & Resonant Metal Ping
        this.noiseHit(t, 0.025, 3200, 20, 0.05, pan);
        this.tone(120, t, 0.22, 0.04, 'sawtooth');
        this.tone(2140, t, 0.5, 0.03, 'sine');
        break;
      }
      case 4:
      default: {
        // Mechanical Relay Snap & Damped Steel Ring
        this.noiseHit(t, 0.015, 1600, 5, 0.08, pan);
        this.tone(880 + Math.random() * 80, t + 0.01, 0.35, 0.035, 'triangle');
        this.tone(1760 + Math.random() * 160, t + 0.01, 0.2, 0.02, 'sine');
        break;
      }
    }
  }

  /**
   * A train passing the other way: the roar builds and opens up as it reaches you, a whoosh as
   * the front goes by, wheels clattering past, then it falls away behind. `duration` is the
   * whole pass (PassingTrain.duration).
   */
  public passingTrain(duration: number) {
    if (!this.ac || !this.whiteBuffer || !this.masterGain) return;
    const t = this.ac.currentTime;
    const peak = t + duration * 0.42;
    const end = t + duration;
    const src = this.ac.createBufferSource();
    src.buffer = this.whiteBuffer;
    src.loop = true;
    const lp = this.ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(220, t);
    lp.frequency.linearRampToValueAtTime(950, peak);
    lp.frequency.linearRampToValueAtTime(260, end);
    const gain = this.ac.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.11, peak);
    gain.gain.setValueAtTime(0.11, t + duration * 0.72);
    gain.gain.linearRampToValueAtTime(0.0001, end);
    src.connect(lp).connect(gain).connect(this.masterGain);
    this.trackTransient(src, [src, lp, gain]);
    src.start(t, Math.random() * 1.5);
    src.stop(end + 0.1);
    // The front going by.
    this.noiseHit(peak - 0.05, 0.9, 1400, 0.8, 0.05);
    // Wheel sets clattering past.
    const n = Math.floor((duration * 0.3) / 0.27);
    for (let i = 0; i < n; i++) this.noiseHit(peak + i * 0.27, 0.06, 2600, 6, 0.028);
  }

  public screech(duration: number, volume: number = 0.08) {
    if (!this.ac || !this.whiteBuffer || !this.masterGain) return;
    const t = this.ac.currentTime;
    const src = this.ac.createBufferSource();
    src.buffer = this.whiteBuffer;
    src.loop = true;

    const filter = this.ac.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 22;
    filter.frequency.setValueAtTime(3300, t);
    filter.frequency.linearRampToValueAtTime(2100, t + duration);

    const gain = this.ac.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.8);
    gain.gain.linearRampToValueAtTime(volume * 0.6, t + duration - 0.6);
    gain.gain.linearRampToValueAtTime(0.0001, t + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    this.trackTransient(src, [src, filter, gain]);
    src.start(t);
    src.stop(t + duration + 0.1);
  }

  /**
   * Metallic wheel flange rail squeal: sharp dual-resonant friction acoustic
   * produced when wheels press against curved or decelerating steel tracks.
   */
  public wheelFlangeSqueal(duration: number = 2.2, intensity: number = 0.085) {
    if (!this.ac || !this.whiteBuffer || !this.masterGain) return;
    const t = this.ac.currentTime;

    const src = this.ac.createBufferSource();
    src.buffer = this.whiteBuffer;
    src.loop = true;

    // Primary resonant bandpass sweep
    const bp1 = this.ac.createBiquadFilter();
    bp1.type = 'bandpass';
    bp1.Q.value = 26;
    bp1.frequency.setValueAtTime(2150, t);
    bp1.frequency.linearRampToValueAtTime(2750, t + duration * 0.45);
    bp1.frequency.linearRampToValueAtTime(1950, t + duration);

    // Harmonic overtone peak
    const bp2 = this.ac.createBiquadFilter();
    bp2.type = 'bandpass';
    bp2.Q.value = 34;
    bp2.frequency.setValueAtTime(3550, t);
    bp2.frequency.linearRampToValueAtTime(4100, t + duration * 0.5);
    bp2.frequency.linearRampToValueAtTime(3200, t + duration);

    // Slip-stick friction tone with frequency modulation
    const osc = this.ac.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(2280, t);
    osc.frequency.linearRampToValueAtTime(2650, t + duration * 0.5);
    osc.frequency.linearRampToValueAtTime(2040, t + duration);

    const mod = this.ac.createOscillator();
    mod.type = 'sine';
    mod.frequency.value = 38;
    const modGain = this.ac.createGain();
    modGain.gain.value = 160;
    mod.connect(modGain);
    modGain.connect(osc.frequency);

    const oscGain = this.ac.createGain();
    oscGain.gain.value = intensity * 0.4;

    const mainGain = this.ac.createGain();
    mainGain.gain.setValueAtTime(0.0001, t);
    mainGain.gain.linearRampToValueAtTime(intensity, t + 0.25);
    mainGain.gain.linearRampToValueAtTime(intensity * 0.85, t + duration - 0.3);
    mainGain.gain.linearRampToValueAtTime(0.0001, t + duration);

    src.connect(bp1);
    bp1.connect(mainGain);
    src.connect(bp2);
    bp2.connect(mainGain);
    osc.connect(oscGain);
    oscGain.connect(mainGain);
    mainGain.connect(this.masterGain);

    this.trackTransient(src, [src, bp1, bp2, mainGain]);
    this.trackTransient(osc, [osc, oscGain]);
    this.trackTransient(mod, [mod, modGain]);
    src.start(t);
    src.stop(t + duration + 0.1);
    osc.start(t);
    osc.stop(t + duration + 0.1);
    mod.start(t);
    mod.stop(t + duration + 0.1);
  }

  /**
   * Electrical third-rail power gap arc: high-frequency discharge pop and
   * 60Hz magnetic rectifier hum surge as shoes bridge track gaps.
   */
  public thirdRailSpark() {
    if (!this.ac || !this.whiteBuffer || !this.masterGain) return;
    const t = this.ac.currentTime;

    // Contact arc crackle
    const src = this.ac.createBufferSource();
    src.buffer = this.whiteBuffer;
    const hp = this.ac.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 4600;
    const gNoise = this.ac.createGain();
    gNoise.gain.setValueAtTime(0.26, t);
    gNoise.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    src.connect(hp).connect(gNoise).connect(this.masterGain);
    this.trackTransient(src, [src, hp, gNoise]);
    src.start(t);
    src.stop(t + 0.09);

    // 60Hz line hum surge
    const buzz = this.ac.createOscillator();
    buzz.type = 'sawtooth';
    buzz.frequency.setValueAtTime(60, t);
    const gBuzz = this.ac.createGain();
    gBuzz.gain.setValueAtTime(0.16, t);
    gBuzz.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    buzz.connect(gBuzz).connect(this.masterGain);
    this.trackTransient(buzz, [buzz, gBuzz]);
    buzz.start(t);
    buzz.stop(t + 0.14);

    // Contact chirp
    const ping = this.ac.createOscillator();
    ping.type = 'triangle';
    ping.frequency.setValueAtTime(1420, t);
    ping.frequency.exponentialRampToValueAtTime(340, t + 0.08);
    const gPing = this.ac.createGain();
    gPing.gain.setValueAtTime(0.07, t);
    gPing.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    ping.connect(gPing).connect(this.masterGain);
    this.trackTransient(ping, [ping, gPing]);
    ping.start(t);
    ping.stop(t + 0.09);
  }

  /**
   * In-transit conductor PA broadcast: overdriven car speaker callout.
   */
  public conductorBroadcast(variant: number = 0) {
    if (!this.lastLocalAnnouncement) return;
    this.lastLocalAnnouncement.broadcastLine(variant, 0.22);
  }

  /**
   * Procedural whispering synthesizer. Supports low-pass filtering,
   * tier-specific formant shaping, and distant spatial placement.
   */
  public whisper(
    duration: number,
    options?: { lowpass?: boolean; cutoff?: number; tier?: number; distant?: boolean }
  ) {
    if (!this.ac || !this.whiteBuffer || !this.masterGain) return;
    const t = this.ac.currentTime;
    const src = this.ac.createBufferSource();
    src.buffer = this.whiteBuffer;
    src.loop = true;

    const tier = options?.tier ?? 2;
    const distant = options?.distant ?? (tier <= 2);
    const useLowpass = options?.lowpass ?? distant;

    // Resonant bandpass formant simulating vocal sibilance
    const filter = this.ac.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = distant ? 9 : 6;
    for (let k = 0; k < duration * 6; k++) {
      const baseFreq = distant ? 750 + Math.random() * 850 : 900 + Math.random() * 1700;
      filter.frequency.setValueAtTime(baseFreq, t + k / 6);
    }

    const gain = this.ac.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    const gainMax = distant ? 0.035 + tier * 0.015 : 0.06;
    for (let k = 0; k < duration * 5; k++) {
      gain.gain.linearRampToValueAtTime(0.01 + Math.random() * gainMax, t + k / 5 + 0.06);
      gain.gain.linearRampToValueAtTime(0.002, t + k / 5 + 0.17);
    }
    gain.gain.linearRampToValueAtTime(0.0001, t + duration);

    let chainNode: AudioNode = filter;
    const nodes: AudioNode[] = [src, filter, gain];

    // Low-pass filter for distant / muffled acoustic illusion
    if (useLowpass) {
      const lp = this.ac.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(options?.cutoff ?? (tier >= 3 ? 1100 : 700), t);
      lp.Q.value = 2.5;
      chainNode.connect(lp);
      chainNode = lp;
      nodes.push(lp);
    }

    chainNode.connect(gain);

    let output: AudioNode = gain;
    if (this.ac.createStereoPanner) {
      const panner = this.ac.createStereoPanner();
      const panStart = (Math.random() * 1.6) - 0.8;
      panner.pan.setValueAtTime(panStart, t);
      panner.pan.linearRampToValueAtTime(-panStart * 0.7, t + duration);
      output = gain.connect(panner);
      nodes.push(panner);
    }

    output.connect(this.masterGain);
    src.connect(filter);
    this.trackTransient(src, nodes);
    src.start(t);
    src.stop(t + duration + 0.1);
  }

  /**
   * Distant low-pass filtered whispering triggered when entering a higher sanity tier.
   * Produces a subtle, uneasy murmur in the background that shifts across the stereo spectrum.
   */
  public tierTransitionWhisper(newTier: number) {
    if (!this.ac || !this.masterGain || newTier <= 0) return;
    const t = this.ac.currentTime;

    // Distant whisper burst
    const dur = 2.6 + newTier * 0.6;
    this.whisper(dur, { lowpass: true, cutoff: 550 + newTier * 150, tier: newTier, distant: true });

    // Faint sub-rumble swell accompanying the perceptual drop
    const sub = this.ac.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(54 - newTier * 4, t);
    sub.frequency.exponentialRampToValueAtTime(42, t + dur);

    const subGain = this.ac.createGain();
    subGain.gain.setValueAtTime(0.0001, t);
    subGain.gain.linearRampToValueAtTime(0.035 * Math.min(1, newTier * 0.4), t + 0.8);
    subGain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    sub.connect(subGain);
    subGain.connect(this.masterGain);
    this.trackTransient(sub, [sub, subGain]);
    sub.start(t);
    sub.stop(t + dur + 0.05);
  }

  /**
   * Polaroid 600 camera shutter sound:
   * Instant shutter blade snap, high-pitch capacitor discharge whine, and motor ejection roller sound.
   */
  public polaroidShutter() {
    if (!this.ac || !this.masterGain) return;
    const t = this.ac.currentTime;

    // 1. Blade snap click (sharp high transient)
    this.noiseHit(t, 0.045, 3800, 4, 0.35);
    this.noiseHit(t + 0.015, 0.035, 1400, 2, 0.25);

    // 2. High voltage Xenon flash discharge buzz/whine
    const flashOsc = this.ac.createOscillator();
    flashOsc.type = 'sawtooth';
    flashOsc.frequency.setValueAtTime(4200, t);
    flashOsc.frequency.exponentialRampToValueAtTime(180, t + 0.2);

    const flashGain = this.ac.createGain();
    flashGain.gain.setValueAtTime(0.001, t);
    flashGain.gain.linearRampToValueAtTime(0.08, t + 0.01);
    flashGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);

    flashOsc.connect(flashGain).connect(this.masterGain);
    this.trackTransient(flashOsc, [flashOsc, flashGain]);
    flashOsc.start(t);
    flashOsc.stop(t + 0.25);

    // 3. Film ejection motorized roller whir (mechanical gear motor ramp)
    const motorT = t + 0.25;
    const motorOsc = this.ac.createOscillator();
    motorOsc.type = 'triangle';
    motorOsc.frequency.setValueAtTime(320, motorT);
    motorOsc.frequency.linearRampToValueAtTime(540, motorT + 0.15);
    motorOsc.frequency.linearRampToValueAtTime(480, motorT + 0.55);

    const motorGain = this.ac.createGain();
    motorGain.gain.setValueAtTime(0.0001, motorT);
    motorGain.gain.linearRampToValueAtTime(0.065, motorT + 0.05);
    motorGain.gain.setValueAtTime(0.065, motorT + 0.45);
    motorGain.gain.exponentialRampToValueAtTime(0.0001, motorT + 0.65);

    motorOsc.connect(motorGain).connect(this.masterGain);
    this.trackTransient(motorOsc, [motorOsc, motorGain]);
    motorOsc.start(motorT);
    motorOsc.stop(motorT + 0.7);

    // Gear texture noise during ejection
    if (this.whiteBuffer) {
      const gearSrc = this.ac.createBufferSource();
      gearSrc.buffer = this.whiteBuffer;
      const gearFilt = this.ac.createBiquadFilter();
      gearFilt.type = 'bandpass';
      gearFilt.frequency.setValueAtTime(800, motorT);
      gearFilt.Q.value = 8;
      const gearG = this.ac.createGain();
      gearG.gain.setValueAtTime(0.001, motorT);
      gearG.gain.linearRampToValueAtTime(0.04, motorT + 0.06);
      gearG.gain.exponentialRampToValueAtTime(0.0001, motorT + 0.6);

      gearSrc.connect(gearFilt).connect(gearG).connect(this.masterGain);
      this.trackTransient(gearSrc, [gearSrc, gearFilt, gearG]);
      gearSrc.start(motorT);
      gearSrc.stop(motorT + 0.65);
    }
  }

  /**
   * Heavy spring-loaded gangway door opening/closing sound:
   * Heavy metal handle clunk, squealing steel hinges, and rushing tunnel wind.
   */
  public doorGangway() {
    if (!this.ac || !this.masterGain) return;
    const t = this.ac.currentTime;

    // Heavy latch clack
    this.noiseHit(t, 0.08, 650, 2, 0.3);
    this.noiseHit(t + 0.02, 0.12, 180, 1.5, 0.45);

    // Squealing metallic hinge friction
    const hinge = this.ac.createOscillator();
    hinge.type = 'sawtooth';
    hinge.frequency.setValueAtTime(1450, t + 0.05);
    hinge.frequency.exponentialRampToValueAtTime(820, t + 0.35);

    const hingeGain = this.ac.createGain();
    hingeGain.gain.setValueAtTime(0.0001, t + 0.05);
    hingeGain.gain.linearRampToValueAtTime(0.05, t + 0.1);
    hingeGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);

    hinge.connect(hingeGain).connect(this.masterGain);
    this.trackTransient(hinge, [hinge, hingeGain]);
    hinge.start(t + 0.05);
    hinge.stop(t + 0.45);

    // Rush of outside wind
    if (this.brownBuffer) {
      const windSrc = this.ac.createBufferSource();
      windSrc.buffer = this.brownBuffer;
      const windFilt = this.ac.createBiquadFilter();
      windFilt.type = 'lowpass';
      windFilt.frequency.setValueAtTime(600, t + 0.1);
      windFilt.frequency.linearRampToValueAtTime(1200, t + 0.3);
      windFilt.frequency.exponentialRampToValueAtTime(300, t + 0.9);

      const windGain = this.ac.createGain();
      windGain.gain.setValueAtTime(0.0001, t + 0.1);
      windGain.gain.linearRampToValueAtTime(0.12, t + 0.35);
      windGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.95);

      windSrc.connect(windFilt).connect(windGain).connect(this.masterGain);
      this.trackTransient(windSrc, [windSrc, windFilt, windGain]);
      windSrc.start(t + 0.1);
      windSrc.stop(t + 1.0);
    }
  }

  private openAirGain: GainNode | null = null;
  private openAirLevel = 0;

  /**
   * Open air on the trestle: low wind plus rain hiss on the glass, faded by how much of the
   * train is outside (0 in the tunnel, 1 fully out). Built on first use, on the game bus.
   */
  public setOpenAir(level: number) {
    if (!this.ac || !this.masterGain || !this.whiteBuffer) return;
    level = Math.max(0, Math.min(1, level));
    if (this.rideSilenced && level > 0) return;
    if (Math.abs(level - this.openAirLevel) < 0.01 && (level === 0) === (this.openAirLevel === 0)) return;
    this.openAirLevel = level;
    if (!this.openAirGain) {
      if (level === 0) return;
      const ac = this.ac;
      this.openAirGain = ac.createGain();
      this.openAirGain.gain.value = 0;
      this.openAirGain.connect(this.masterGain);
      const src = ac.createBufferSource();
      src.buffer = this.whiteBuffer;
      src.loop = true;
      // Wind: low, slowly breathing.
      const windLp = ac.createBiquadFilter();
      windLp.type = 'lowpass';
      windLp.frequency.value = 420;
      const windGain = ac.createGain();
      windGain.gain.value = 0.55;
      const lfo = ac.createOscillator();
      lfo.frequency.value = 0.13;
      const lfoAmt = ac.createGain();
      lfoAmt.gain.value = 0.25;
      lfo.connect(lfoAmt).connect(windGain.gain);
      lfo.start();
      // Rain on glass: a soft high hiss.
      const rainHp = ac.createBiquadFilter();
      rainHp.type = 'highpass';
      rainHp.frequency.value = 3800;
      const rainGain = ac.createGain();
      rainGain.gain.value = 0.22;
      src.connect(windLp).connect(windGain).connect(this.openAirGain);
      src.connect(rainHp).connect(rainGain).connect(this.openAirGain);
      src.start();
      this.persistentSources.push(src, lfo);
      this.persistentNodes.push(src, windLp, windGain, lfo, lfoAmt, rainHp, rainGain, this.openAirGain);
    }
    this.openAirGain.gain.setTargetAtTime(level * 0.14, this.ac.currentTime, 0.4);
  }

  public getOpenAirLevel(): number {
    return this.openAirLevel;
  }

  private gangwayRoarGain: GainNode | null = null;
  private gangwayRoarLevel = 0;
  private carEnclosureIndex = 1;
  private carEnclosureInGangway = false;

  /**
   * Subtle spatial acoustic shift across the 3-car consist:
   * - Car A (0): tighter lead cab cavity resonance
   * - Car B (1): neutral mid-car room response
   * - Car C (2): slightly warmer rear compressor drone
   * - Gangway: open-air metallic resonance
   */
  public setCarEnclosure(carIndex: number, inGangway: boolean) {
    if (this.carEnclosureIndex === carIndex && this.carEnclosureInGangway === inGangway) return;
    this.carEnclosureIndex = carIndex;
    this.carEnclosureInGangway = inGangway;
    if (!this.ac || !this.lpFilter) return;
    const now = this.ac.currentTime;
    const q = inGangway ? 1.85 : carIndex === 0 ? 1.25 : carIndex === 2 ? 0.95 : 1.0;
    this.lpFilter.Q.setTargetAtTime(q, now, 0.16);
  }

  public getCarEnclosureState(): { carIndex: number; inGangway: boolean } {
    return { carIndex: this.carEnclosureIndex, inGangway: this.carEnclosureInGangway };
  }

  /** Soft pneumatic valve release + latch thump when platform doors start sliding open or shut. */
  public doorPneumatic(opening: boolean) {
    if (!this.ac || !this.masterGain) return;
    const now = this.ac.currentTime;
    // Brief compressed-air valve hiss followed by mechanical track engagement
    this.noiseHit(now, opening ? 0.22 : 0.16, opening ? 2400 : 1750, 2.2, opening ? 0.032 : 0.026);
    this.tone(opening ? 96 : 74, now + (opening ? 0.03 : 0.11), 0.11, 0.038, 'triangle');
  }

  /** Faint distant steel gangway chain rattle from an adjacent car (global ambient horror cue). */
  public distantGangwayRattle(pan: number, pos?: { x: number; y: number; z: number }) {
    if (!this.ac || !this.masterGain) return;
    const now = this.ac.currentTime;
    this.noiseHit(now, 0.09, 1380, 3.8, 0.035, pan, pos);
    this.noiseHit(now + 0.13, 0.12, 920, 3.1, 0.028, pan, pos);
    this.noiseHit(now + 0.29, 0.08, 1620, 4.2, 0.02, pan, pos);
  }

  /** Brief faint intercom carrier static hiss (strictly observational ambient cue). */
  public uncannyPaStatic() {
    if (!this.ac || !this.masterGain) return;
    const now = this.ac.currentTime;
    this.noiseHit(now, 0.18, 1950, 2.4, 0.024);
    this.tone(620, now + 0.04, 0.14, 0.012, 'sine');
    this.noiseHit(now + 0.34, 0.14, 1550, 2.8, 0.018);
  }

  /** Spatialized passenger phone alert buzz & notification chirp during EAS Phase 1. */
  public easPhoneAlert(pos?: { x: number; y: number; z: number }, pan = 0, pitchJitter = 0) {
    if (this.rideSilenced) return;
    this.easAudio?.playPhoneAlert(pos, pan, pitchJitter);
  }

  /** Broadcast-style fictional transit emergency attention tone from an overhead PA speaker. */
  public easWarningTone(tier: 1 | 2 | 3, speakerPos?: { x: number; y: number; z: number }) {
    if (this.rideSilenced) return;
    this.easAudio?.playWarningTone(tier, speakerPos);
  }

  /** Three-burst fictional End-of-Message sign-off when the EAS broadcast clears. */
  public easEndOfMessage(speakerPos?: { x: number; y: number; z: number }) {
    if (this.rideSilenced) return;
    this.easAudio?.playEndOfMessage(speakerPos);
  }

  /** Deteriorating synthetic PA voice cadence from an overhead speaker. */
  public easSyntheticCadence(distortionTier: 0 | 1 | 2 | 3, speakerPos?: { x: number; y: number; z: number }) {
    if (this.rideSilenced) return;
    this.easAudio?.playSyntheticBroadcastCadence(distortionTier, speakerPos);
  }

  /** Breaker relay clunk when overhead power drops or returns at EAS climax. */
  public easPowerRelay(powerOn: boolean) {
    if (this.rideSilenced) return;
    this.easAudio?.playPowerRelay(powerOn);
  }

  /**
   * Exterior tunnel wind and rail clatter swell when opening a gangway door or crossing
   * between cars. Uses a lazily allocated persistent bus on `masterGain` (zero per-frame allocs).
   */
  public gangwayWind(intensity: number) {
    if ((this.rideSilenced && intensity > 0) || !this.ac || !this.rumbleGain || !this.masterGain) return;
    const clamped = Math.max(0, Math.min(1, intensity));
    const now = this.ac.currentTime;
    const carOffset = this.carEnclosureIndex === 0 ? 35 : this.carEnclosureIndex === 2 ? -25 : 0;
    const targetLp = Math.max(180, 300 + carOffset + 420 * clamped);
    this.lpFilter?.frequency.setTargetAtTime(targetLp, now, 0.12);

    if (Math.abs(clamped - this.gangwayRoarLevel) < 0.01 && (clamped === 0) === (this.gangwayRoarLevel === 0)) return;
    this.gangwayRoarLevel = clamped;

    if (!this.gangwayRoarGain && clamped > 0 && this.brownBuffer && this.whiteBuffer) {
      const ac = this.ac;
      this.gangwayRoarGain = ac.createGain();
      this.gangwayRoarGain.gain.value = 0;
      this.gangwayRoarGain.connect(this.masterGain);

      // Rushing tunnel air draft (low-mid brown noise)
      const draftSrc = ac.createBufferSource();
      draftSrc.buffer = this.brownBuffer;
      draftSrc.loop = true;
      const draftBp = ac.createBiquadFilter();
      draftBp.type = 'bandpass';
      draftBp.frequency.value = 340;
      draftBp.Q.value = 0.7;
      const draftG = ac.createGain();
      draftG.gain.value = 0.75;
      draftSrc.connect(draftBp).connect(draftG).connect(this.gangwayRoarGain);
      draftSrc.start();

      // Exterior rail roar & steel clatter hiss (bandpassed white noise)
      const railSrc = ac.createBufferSource();
      railSrc.buffer = this.whiteBuffer;
      railSrc.loop = true;
      const railBp = ac.createBiquadFilter();
      railBp.type = 'bandpass';
      railBp.frequency.value = 1150;
      railBp.Q.value = 1.1;
      const railG = ac.createGain();
      railG.gain.value = 0.26;
      railSrc.connect(railBp).connect(railG).connect(this.gangwayRoarGain);
      railSrc.start();
      this.persistentSources.push(draftSrc, railSrc);
      this.persistentNodes.push(draftSrc, draftBp, draftG, railSrc, railBp, railG, this.gangwayRoarGain);
    }

    if (this.gangwayRoarGain) {
      this.gangwayRoarGain.gain.setTargetAtTime(clamped * 0.16, now, 0.14);
    }
  }

  private noiseHit(
    t: number,
    dur: number,
    freq: number,
    q: number,
    gainLevel: number,
    pan?: number,
    pos?: { x: number; y: number; z: number }
  ) {
    if (!this.ac || !this.whiteBuffer || !this.masterGain) return;
    const src = this.ac.createBufferSource();
    src.buffer = this.whiteBuffer;

    const filter = this.ac.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    filter.Q.value = q;

    const gain = this.ac.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(gainLevel, t + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    let node: AudioNode = gain;
    const nodes: AudioNode[] = [src, filter, gain];
    const spatial = this.createSpatialNode(pos, pan);
    if (spatial) {
      node = gain.connect(spatial);
      nodes.push(spatial);
    }

    src.connect(filter);
    filter.connect(gain);
    node.connect(this.masterGain);

    this.trackTransient(src, nodes);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.05);
  }

  private tone(freq: number, t: number, dur: number, gainLevel: number, type: OscillatorType = 'sine') {
    if (!this.ac || !this.masterGain) return;
    const osc = this.ac.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);

    const gain = this.ac.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(gainLevel, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(gain);
    gain.connect(this.masterGain);
    this.trackTransient(osc, [osc, gain]);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }
}

export const audioEngine = new AudioEngine();
