/**
 * Ambient subway scheduling & atmosphere extracted from GameEngine:
 * passing train timing, single-tube third-rail flickers, in-transit conductor PA
 * slot planning, parents' side chat, and dynamic ride music cues.
 */
import { INTERCOM_MIN_ROOM, TA } from '../constants';

const NEXT_STOP_PA_AT = 7.0;
const NEXT_STOP_PA_S = 4.5;
const CHAT_AT = [15.0, 18.6] as const;
const CHAT_LINE_S = 3.4;
const MASK_CHECK_S = 10;
const CONDUCTOR_LINES = [
  '…stand clear of the closing doors…',
  '…next stop… transfer available…',
  '…held momentarily by the dispatcher…',
];
import { audioEngine } from '../audio/audioEngine';
import { evp } from './evpManager';
import { PassingTrain } from '../graphics/passingTrain';
import { settings } from '../settings';
import { SegmentDef } from '../types';
import type { GameEngine } from './gameState';

export function chatDialogue(G: GameEngine, [who, line]: [number, string]) {
  if (G.choice || G.restraint || G.intervening || G.phase !== 'ride') return;
  G.carBuilder.parents.forEach((p) => {
    if (!p.force && !p.frozen) {
      p.mode = 'other';
      p.until = G.GT + 3.2;
    }
  });
  const speaker = G.carBuilder.parents[who].label;
  const listener = G.carBuilder.parents[1 - who].label;
  G.setSub(`<b>${speaker}:</b> ${line} <em>(to ${listener})</em>`, CHAT_LINE_S);
}

export function planPassingTrain(G: GameEngine, seg: SegmentDef, passChance: number) {
  const anyG = G as any;
  G.carBuilder.passingTrain.stop();
  anyG.passAt = null;
  const trestle = Number.isFinite(anyG.trestleExitAt) || anyG.trestleEnterAt !== null;
  if (seg.b || seg.restraint || seg.stop === 13 || trestle || settings.effectsReduced()) return;
  const latest = TA + anyG.cruiseOf(seg) - 10 - PassingTrain.duration(anyG.topSpeed);
  if (latest > 8 && G.random('cosmetic') < passChance) {
    anyG.passAt = 8 + G.random('cosmetic') * (latest - 8);
  }
}

export function conductorSlots(
  G: GameEngine,
  seg: SegmentDef,
  conductorDuration: number,
  conductorGap: number
): [number, number][] {
  const anyG = G as any;
  const D = conductorDuration;
  const M = conductorGap;
  const blocks: [number, number][] = [[NEXT_STOP_PA_AT, NEXT_STOP_PA_AT + NEXT_STOP_PA_S]];
  if (seg.chat !== undefined) blocks.push([CHAT_AT[0], CHAT_AT[1] + CHAT_LINE_S]);
  (seg._masks || []).forEach((m) => blocks.push([m.t, m.t + MASK_CHECK_S]));
  const latest = TA + anyG.cruiseOf(seg) - INTERCOM_MIN_ROOM - D;
  let free: [number, number][] = [[1.0, latest]];
  for (const [a, b] of blocks) {
    free = free
      .flatMap(([s, e]): [number, number][] => [
        [s, Math.min(e, a - M - D)],
        [Math.max(s, b + M), e],
      ])
      .filter(([s, e]) => e > s);
  }
  return free;
}

export function pickIn(G: GameEngine, ranges: [number, number][]): number | null {
  const total = ranges.reduce((n, [s, e]) => n + (e - s), 0);
  if (total <= 0) return null;
  let r = G.random('cosmetic') * total;
  for (const [s, e] of ranges) {
    if (r <= e - s) return s + r;
    r -= e - s;
  }
  return ranges[ranges.length - 1][1];
}

export function planAtmosphere(
  G: GameEngine,
  seg: SegmentDef,
  opts: {
    tubeFlickerClear: number;
    tubeFlickerS: number;
    tubeFlickerChance: number;
    conductorChance: number;
    conductorS: number;
    conductorGap: number;
  }
) {
  const anyG = G as any;
  anyG.tubeFlickerAt = null;
  anyG.tubeFlicker = null;
  anyG.conductorAt = null;
  anyG.conductorFree = [];
  anyG.squealedThisBrake = false;

  const trestle = Number.isFinite(anyG.trestleExitAt) || anyG.trestleEnterAt !== null;
  if (seg.b || seg.restraint || seg.stop === 13 || trestle) return;

  const cruise = anyG.cruiseOf(seg);
  const earliest = TA + 3;
  const latest = TA + cruise - opts.tubeFlickerClear - opts.tubeFlickerS;
  if (
    !G.freePlay &&
    !settings.effectsReduced() &&
    latest > earliest &&
    G.random('cosmetic') < opts.tubeFlickerChance
  ) {
    anyG.tubeFlickerAt = earliest + G.random('cosmetic') * (latest - earliest);
  }
  if (cruise > 18 && G.random('cosmetic') < opts.conductorChance) {
    anyG.conductorFree = conductorSlots(G, seg, opts.conductorS, opts.conductorGap);
    anyG.conductorAt = pickIn(G, anyG.conductorFree);
  }
}

export function conductorBusy(G: GameEngine): boolean {
  const anyG = G as any;
  return (
    !!G.paText ||
    !!G.subHtml ||
    !!G.choice ||
    !!G.restraint ||
    G.intervening ||
    G.GT < anyG.intercomUntil
  );
}

export function playConductor(G: GameEngine, conductorS: number) {
  const v = Math.floor(G.random('cosmetic') * CONDUCTOR_LINES.length) + 1;
  audioEngine.conductorBroadcast(v);
  G.setPA(CONDUCTOR_LINES[v - 1], conductorS, { speak: false });
}

export function flickerOneTube(G: GameEngine, tubeFlickerS: number): number {
  const anyG = G as any;
  const segs = G.carBuilder.lightSegs;
  const COLD = 0x8cc2ff;
  const ok = segs
    .map((_l, i) => i)
    .filter(
      (i) =>
        segs[i].m.visible &&
        segs[i].mat.color.getHex() !== COLD &&
        Math.abs(segs[i].m.getWorldPosition(anyG.tmpVec1).x - G.camera.position.x) <= 9
    );
  if (!ok.length) return -1;
  const i = ok[Math.floor(G.random('cosmetic') * ok.length)];
  anyG.tubeFlicker = { i, until: G.GT + tubeFlickerS };
  audioEngine.thirdRailSpark();
  G.emitVisualCue('[Overhead ballast spark]', 2.0);
  return i;
}

export function updateMusic(G: GameEngine, dt: number) {
  const anyG = G as any;
  const seg = G.seg;
  const L = seg ? anyG.segLen(seg) : 0;
  audioEngine.updateRideMusic(dt, {
    stop: seg ? seg.stop : 1,
    phase: G.phase,
    approach: G.phase === 'ride' && !!seg && G.ts > L - 7,
    announcing: !!G.paText && G.GT < anyG.paUntil,
    listening: evp.raised || !!G.tapePlaying,
    hush:
      !G.freePlay &&
      !!seg &&
      ((seg.restraint && !G.restraintDone) || (!!seg.final && G.ts > 0.35 * L)),
    minor: !G.freePlay && G.restraintDone && !!seg && seg.stop >= 11,
  });
}
