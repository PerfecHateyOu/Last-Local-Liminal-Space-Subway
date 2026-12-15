/**
 * Broadcast-Style Fictional Transit Emergency Alert Audio Synthesizer for Last Local.
 *
 * Designed to sound unmistakably harsh, urgent, and authentic through a subway car's
 * overhead PA horn while staying strictly outside regulated FCC/SAME specifications:
 * - Data-screech telemetry bursts: 1180 Hz / 1640 Hz @ 320 baud synthetic non-SAME framing
 *   (NOT FCC SAME 1562.5 Hz / 2083.3 Hz @ 520.833 baud or ZCZC/NNNN headers).
 * - Dual-tone attention sustain: 710 Hz + 818 Hz (108 Hz rough beating dissonance),
 *   intentionally distinct from the FCC/WEA 853 Hz + 960 Hz attention signal.
 *
 * All playback respects the dedicated `easWarningVolume` setting so players
 * sensitive to alarm tones can lower or mute them independently.
 */
import { settings } from '../settings';

export const EAS_SAFE_FREQS = {
  /** Fictional transit packet FSK frequencies (non-SAME). */
  dataMarkHz: 1180,
  dataSpaceHz: 1640,
  dataBaud: 320,
  /** Fictional piercing dual-tone attention pairs per escalation tier (non-FCC 853/960 Hz). */
  attentionTier1: [710, 818] as readonly [number, number],
  attentionTier2: [688, 796] as readonly [number, number],
  attentionTier3: [640, 748] as readonly [number, number],
} as const;

export class EasAudio {
  private readonly ac: AudioContext;
  private readonly dest: AudioNode;
  private readonly whiteBuffer: AudioBuffer | null;
  private readonly activeNodes = new Set<{ src: AudioScheduledSourceNode; nodes: AudioNode[] }>();
  private readonly burstBuffers = new Map<string, AudioBuffer>();
  private paCurve: Float32Array<ArrayBuffer> | null = null;

  constructor(ac: AudioContext, dest: AudioNode, whiteBuffer: AudioBuffer | null) {
    this.ac = ac;
    this.dest = dest;
    this.whiteBuffer = whiteBuffer;
  }

  private track(src: AudioScheduledSourceNode, nodes: AudioNode[]) {
    const entry = { src, nodes };
    this.activeNodes.add(entry);
    src.onended = () => {
      src.onended = null;
      this.activeNodes.delete(entry);
      for (const n of nodes) {
        try {
          n.disconnect();
        } catch {
          /* already disconnected */
        }
      }
    };
  }

  public stopAll() {
    for (const entry of Array.from(this.activeNodes)) {
      entry.src.onended = null;
      this.activeNodes.delete(entry);
      try {
        entry.src.stop();
      } catch {
        /* ignore */
      }
      for (const n of entry.nodes) {
        try {
          n.disconnect();
        } catch {
          /* ignore */
        }
      }
    }
  }

  private warningScale(): number {
    const v = settings.get().easWarningVolume;
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.85;
  }

  /** Lazy soft-clipping waveshaper curve simulating an overdriven subway ceiling PA horn. */
  private getPaSaturationCurve(): Float32Array<ArrayBuffer> {
    if (this.paCurve) return this.paCurve;
    const n = 256;
    const curve = new Float32Array(new ArrayBuffer(n * 4));
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / (n - 1) - 1;
      curve[i] = Math.tanh(x * 2.6);
    }
    this.paCurve = curve;
    return curve;
  }

  /**
   * Build and cache a harsh non-SAME digital FSK-style telemetry screech buffer.
   * Uses 1180 Hz / 1640 Hz at 320 baud with a deterministic synthetic bit pattern
   * (no 0xAB preamble, no ZCZC/NNNN header — cannot trigger real SAME hardware).
   */
  private getTelemetryBurstBuffer(durationSec: number, seed: number, pitchScale = 1): AudioBuffer | null {
    if (typeof this.ac.createBuffer !== 'function') return null;
    const key = `${durationSec.toFixed(2)}_${seed}_${pitchScale.toFixed(3)}`;
    const cached = this.burstBuffers.get(key);
    if (cached) return cached;

    const sr = Math.max(8000, this.ac.sampleRate || 44100);
    const length = Math.max(1, Math.floor(sr * durationSec));
    const buf = this.ac.createBuffer(1, length, sr);
    const data = buf.getChannelData(0);

    const samplesPerBit = Math.max(1, Math.floor(sr / EAS_SAFE_FREQS.dataBaud));
    const fMark = EAS_SAFE_FREQS.dataMarkHz * pitchScale;
    const fSpace = EAS_SAFE_FREQS.dataSpaceHz * pitchScale;

    let state = (seed * 2654435761) >>> 0 || 0x5a3c19e7;
    let phase = 0;
    let bitFreq = fMark;

    for (let i = 0; i < length; i++) {
      if (i % samplesPerBit === 0) {
        // xorshift32 deterministic non-SAME bitstream
        state ^= state << 13;
        state ^= state >>> 17;
        state ^= state << 5;
        bitFreq = (state & 1) !== 0 ? fMark : fSpace;
      }
      // Slight voltage droop near the end of higher-tier bursts
      const progress = i / length;
      const sag = pitchScale < 0.96 ? 1 - 0.035 * progress : 1;
      phase += (2 * Math.PI * bitFreq * sag) / sr;

      // Fundamental + odd harmonic edge for that harsh broadcast modem screech
      const raw = Math.sin(phase) * 0.78 + Math.sin(phase * 3) * 0.22;
      // Clean 4ms fade at start/end so bursts snap without DC clicks
      const edge = Math.min(1, i / (sr * 0.004), (length - 1 - i) / (sr * 0.004));
      data[i] = Math.tanh(raw * 1.45) * edge;
    }

    this.burstBuffers.set(key, buf);
    return buf;
  }

  private connectSpatial(out: AudioNode, pos?: { x: number; y: number; z: number }, pan = 0): AudioNode[] {
    const extra: AudioNode[] = [];
    if (pos && typeof this.ac.createPanner === 'function') {
      const p = this.ac.createPanner();
      p.panningModel = 'HRTF';
      p.distanceModel = 'inverse';
      p.refDistance = 1.6;
      p.maxDistance = 26;
      p.rolloffFactor = 1.05;
      p.positionX.setValueAtTime(pos.x, this.ac.currentTime);
      p.positionY.setValueAtTime(pos.y, this.ac.currentTime);
      p.positionZ.setValueAtTime(pos.z, this.ac.currentTime);
      out.connect(p);
      p.connect(this.dest);
      extra.push(p);
      return extra;
    }
    if (typeof this.ac.createStereoPanner === 'function') {
      const sp = this.ac.createStereoPanner();
      sp.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), this.ac.currentTime);
      out.connect(sp);
      sp.connect(this.dest);
      extra.push(sp);
      return extra;
    }
    out.connect(this.dest);
    return extra;
  }

  /**
   * Spatialized passenger smartphone emergency buzz + piercing handheld dual-tone pulse.
   * Triggered slightly out of sync across seats during Phase 1 so the entire car erupts.
   */
  public playPhoneAlert(pos?: { x: number; y: number; z: number }, pan = 0, pitchJitter = 0) {
    const scale = this.warningScale();
    if (scale <= 0.001) return;
    const now = this.ac.currentTime;

    // 1) Crisp pocket vibration motor pulses (2 rapid 145 Hz buzzes)
    for (let i = 0; i < 2; i++) {
      const t0 = now + i * 0.28;
      const osc = this.ac.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(144 + pitchJitter * 12, t0);

      const lp = this.ac.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(360, t0);

      const g = this.ac.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.065 * scale, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.18);

      osc.connect(lp);
      lp.connect(g);
      const extra = this.connectSpatial(g, pos, pan);
      this.track(osc, [osc, lp, g, ...extra]);
      osc.start(t0);
      osc.stop(t0 + 0.21);
    }

    // 2) Urgent tinny smartphone emergency double-pulse (non-FCC 710 Hz + 818 Hz)
    const [f1, f2] = EAS_SAFE_FREQS.attentionTier1;
    const jitterRatio = 1 + pitchJitter * 0.018;
    for (let pulse = 0; pulse < 2; pulse++) {
      const t0 = now + 0.03 + pulse * 0.36;
      const dur = 0.24;
      for (const baseF of [f1 * jitterRatio, f2 * jitterRatio]) {
        const osc = this.ac.createOscillator();
        osc.type = 'square';
        osc.frequency.setValueAtTime(baseF, t0);

        const hp = this.ac.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(620, t0);

        const bp = this.ac.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1750, t0);
        bp.Q.setValueAtTime(1.4, t0);

        const g = this.ac.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.038 * scale, t0 + 0.006);
        g.gain.setValueAtTime(0.036 * scale, t0 + dur - 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

        osc.connect(hp);
        hp.connect(bp);
        bp.connect(g);
        const extra = this.connectSpatial(g, pos, pan);
        this.track(osc, [osc, hp, bp, g, ...extra]);
        osc.start(t0);
        osc.stop(t0 + dur + 0.03);
      }
    }
  }

  /**
   * Play a sequence of 3 harsh non-SAME telemetry data-screech bursts through the overhead PA horn.
   */
  private scheduleDataBursts(
    startTime: number,
    burstCount: number,
    burstDur: number,
    gapSec: number,
    seed: number,
    pitchScale: number,
    gainScale: number,
    speakerPos?: { x: number; y: number; z: number }
  ) {
    const buf = this.getTelemetryBurstBuffer(burstDur, seed, pitchScale);
    for (let b = 0; b < burstCount; b++) {
      const t0 = startTime + b * (burstDur + gapSec);
      const bp = this.ac.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1420, t0);
      bp.Q.setValueAtTime(1.15, t0);

      const g = this.ac.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(gainScale, t0 + 0.006);
      g.gain.setValueAtTime(gainScale, t0 + Math.max(0.02, burstDur - 0.015));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + burstDur);

      const chain: AudioNode[] = [bp, g];
      let tail: AudioNode = bp;
      if (typeof this.ac.createWaveShaper === 'function') {
        const shaper = this.ac.createWaveShaper();
        shaper.curve = this.getPaSaturationCurve();
        bp.connect(shaper);
        shaper.connect(g);
        chain.push(shaper);
        tail = bp;
      } else {
        bp.connect(g);
      }

      const extra = this.connectSpatial(g, speakerPos, 0);

      if (buf) {
        const src = this.ac.createBufferSource();
        src.buffer = buf;
        src.connect(tail);
        this.track(src, [src, ...chain, ...extra]);
        src.start(t0);
        src.stop(t0 + burstDur + 0.03);
      } else {
        // Fallback oscillator path for minimal mock AudioContexts without createBuffer
        const osc = this.ac.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(EAS_SAFE_FREQS.dataMarkHz * pitchScale, t0);
        osc.connect(tail);
        this.track(osc, [osc, ...chain, ...extra]);
        osc.start(t0);
        osc.stop(t0 + burstDur + 0.03);
      }
    }
  }

  /**
   * Broadcast-style fictional NYC transit emergency warning tone.
   * Structure: 3 harsh non-SAME telemetry data bursts -> piercing dissonant dual-tone
   * attention sustain (710 Hz + 818 Hz, non-FCC) through an overdriven overhead PA horn.
   * tier: 1 = initial civil alert, 2 = contradictory update, 3 = final realization.
   */
  public playWarningTone(tier: 1 | 2 | 3, speakerPos?: { x: number; y: number; z: number }) {
    const scale = this.warningScale();
    if (scale <= 0.001) return;
    const now = this.ac.currentTime;

    // 1) Three harsh non-SAME data-screech bursts ("KRRZZZT... KRRZZZT... KRRZZZT...")
    const burstDur = tier === 3 ? 0.62 : 0.56;
    const gapSec = 0.34;
    const pitchScale = tier === 3 ? 0.92 : tier === 2 ? 0.97 : 1.0;
    this.scheduleDataBursts(
      now,
      3,
      burstDur,
      gapSec,
      101 + tier * 37,
      pitchScale,
      (0.115 + tier * 0.01) * scale,
      speakerPos
    );

    // 2) Piercing dissonant dual-tone attention sustain (non-FCC 710+818 Hz family)
    const sustainStart = now + 3 * (burstDur + gapSec) - 0.06;
    const sustainDur = tier === 3 ? 3.55 : tier === 2 ? 2.95 : 3.3;
    const pair =
      tier === 3
        ? EAS_SAFE_FREQS.attentionTier3
        : tier === 2
        ? EAS_SAFE_FREQS.attentionTier2
        : EAS_SAFE_FREQS.attentionTier1;

    for (let i = 0; i < pair.length; i++) {
      const osc = this.ac.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(pair[i], sustainStart);
      if (tier === 2) {
        osc.frequency.linearRampToValueAtTime(pair[i] * 0.985, sustainStart + sustainDur);
      } else if (tier === 3) {
        // Unstable voltage sag as the broadcast abandons its official tone
        osc.frequency.linearRampToValueAtTime(pair[i] * 0.945, sustainStart + sustainDur);
      }

      // Subway PA horn resonant coloration + mild soft-clip harmonics
      const bp = this.ac.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1060, sustainStart);
      bp.Q.setValueAtTime(0.95, sustainStart);

      const g = this.ac.createGain();
      const peak = 0.088 * scale;
      g.gain.setValueAtTime(0.0001, sustainStart);
      g.gain.linearRampToValueAtTime(peak, sustainStart + 0.015);
      g.gain.setValueAtTime(peak * 0.96, sustainStart + sustainDur - 0.06);
      g.gain.exponentialRampToValueAtTime(0.0001, sustainStart + sustainDur);

      const chain: AudioNode[] = [osc, bp, g];
      if (typeof this.ac.createWaveShaper === 'function') {
        const shaper = this.ac.createWaveShaper();
        shaper.curve = this.getPaSaturationCurve();
        osc.connect(shaper);
        shaper.connect(bp);
        chain.push(shaper);
      } else {
        osc.connect(bp);
      }
      bp.connect(g);

      const extra = this.connectSpatial(g, speakerPos, 0);
      this.track(osc, [...chain, ...extra]);
      osc.start(sustainStart);
      osc.stop(sustainStart + sustainDur + 0.04);
    }

    // 3) PA carrier hum & hiss bed underneath the entire alert sequence
    if (this.whiteBuffer) {
      const src = this.ac.createBufferSource();
      src.buffer = this.whiteBuffer;
      src.loop = true;

      const bp = this.ac.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2150, now);
      bp.Q.setValueAtTime(2.2, now);

      const g = this.ac.createGain();
      const totalDur = sustainStart - now + sustainDur;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime((0.022 + tier * 0.008) * scale, now + 0.05);
      g.gain.setValueAtTime((0.02 + tier * 0.008) * scale, now + totalDur - 0.12);
      g.gain.exponentialRampToValueAtTime(0.0001, now + totalDur);

      src.connect(bp);
      bp.connect(g);
      const extra = this.connectSpatial(g, speakerPos, 0);
      this.track(src, [src, bp, g, ...extra]);
      src.start(now, Math.random() * 1.2);
      src.stop(now + totalDur + 0.05);
    }
  }

  /**
   * 3-burst End-of-Message (EOM) sign-off when the emergency broadcast clears back to normal service.
   * Uses the same safe non-SAME 1180/1640 Hz telemetry screech in crisp short bursts.
   */
  public playEndOfMessage(speakerPos?: { x: number; y: number; z: number }) {
    const scale = this.warningScale();
    if (scale <= 0.001) return;
    const now = this.ac.currentTime;
    this.scheduleDataBursts(now, 3, 0.34, 0.3, 909, 1.0, 0.095 * scale, speakerPos);
  }

  /**
   * Compressed synthetic deteriorating PA cadence cue (spatialized from ceiling speaker).
   * Pairs with readable captions + existing PA voice so the broadcast feels genuinely transmitted.
   */
  public playSyntheticBroadcastCadence(distortionTier: 0 | 1 | 2 | 3, speakerPos?: { x: number; y: number; z: number }) {
    const scale = this.warningScale();
    if (scale <= 0.001) return;
    const now = this.ac.currentTime;
    const baseF = distortionTier >= 3 ? 118 : distortionTier === 2 ? 142 : 168;
    const syllables = distortionTier >= 3 ? 6 : 8;

    for (let i = 0; i < syllables; i++) {
      const t0 = now + i * (distortionTier >= 3 ? 0.34 : 0.24);
      const dur = distortionTier >= 3 ? 0.24 : 0.17;
      const osc = this.ac.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(baseF * (0.94 + ((i * 7) % 5) * 0.03), t0);

      const formant = this.ac.createBiquadFilter();
      formant.type = 'bandpass';
      formant.frequency.setValueAtTime(780 + ((i * 313) % 920), t0);
      formant.Q.setValueAtTime(3.2 + distortionTier * 0.6, t0);

      const g = this.ac.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime((0.022 + distortionTier * 0.005) * scale, t0 + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

      osc.connect(formant);
      formant.connect(g);
      const extra = this.connectSpatial(g, speakerPos, 0);
      this.track(osc, [osc, formant, g, ...extra]);
      osc.start(t0);
      osc.stop(t0 + dur + 0.04);
    }
  }

  /** Electrical breaker relay clunk when lights go out or return at Phase 4 climax. */
  public playPowerRelay(powerOn: boolean) {
    const now = this.ac.currentTime;
    const osc = this.ac.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(powerOn ? 88 : 112, now);
    osc.frequency.exponentialRampToValueAtTime(powerOn ? 148 : 42, now + 0.16);

    const g = this.ac.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.09, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

    osc.connect(g);
    g.connect(this.dest);
    this.track(osc, [osc, g]);
    osc.start(now);
    osc.stop(now + 0.25);
  }
}
