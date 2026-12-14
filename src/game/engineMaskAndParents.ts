/**
 * Mask checks, concerned intervention, Stop 11 restraint sequence, and parent gaze AI
 * extracted from GameEngine to keep core simulation orchestration modular.
 */
import * as THREE from 'three';
import {
  MASK_DIALOGUES,
  NIGHTMARE,
  SAN,
  SUS,
  type MaskDialogue,
} from '../constants';
import { audioEngine } from '../audio/audioEngine';
import { evp } from './evpManager';
import { polaroidManager } from './polaroidManager';
import { settings } from '../settings';
import { PersonObject } from '../types';
import type { GameEngine } from './gameState';

function shuffle<T>(arr: T[], rand: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function setMaterialColor(mat: THREE.Material, hex: number) {
  const m = mat as THREE.Material & { color?: THREE.Color };
  if (m.color) m.color.setHex(hex);
}

/** Pick an unused mask check line from the current tier pool (no consecutive repeats). */
export function pickMaskLine(G: GameEngine, pool: MaskDialogue[]): MaskDialogue {
  const anyG = G as any;
  const unused = pool.filter((l) => (!l.needsSus || G.sus > 0) && !anyG.maskUsed.has(l.line));
  let candidates = unused;
  if (!candidates.length) {
    pool.forEach((l) => anyG.maskUsed.delete(l.line));
    candidates = pool.filter((l) => (!l.needsSus || G.sus > 0) && l.line !== anyG.maskLast);
    if (!candidates.length) candidates = pool;
  }
  const pick = shuffle(candidates, () => G.random('dialogue'))[0];
  anyG.maskUsed.add(pick.line);
  anyG.maskLast = pick.line;
  return pick;
}

export function releaseParent(G: GameEngine, p: PersonObject) {
  p.force = false;
  p.holdUntil = G.GT + 0.5;
  p.until = G.GT + 0.5;
}

export function startMaskCheck(G: GameEngine) {
  const t = G.tier;
  const poolIdx = t === 0 ? 0 : t <= 2 ? 1 : 2;
  const L = pickMaskLine(G, MASK_DIALOGUES[poolIdx]);
  const p = G.carBuilder.parents[L.who];
  if (!p.frozen) p.force = true;

  G.say(L.who, L.line, 3.6);
  audioEngine.blip();

  const opts = shuffle(
    [
      { txt: L.calm, val: 'calm' },
      { txt: L.off[0], val: 'off' },
      { txt: L.off[1], val: 'off' },
    ],
    () => G.random('dialogue')
  );

  const win = (t >= 2 ? 5.0 : 6.5) + (G.isTouch ? 0.5 : 0);
  const stopLabel = G.seg ? `${G.seg.stop}${G.seg.b ? 'b' : ''}` : String((G as any).bandStop);
  const parentName = p.label;

  G.presentChoice({
    items: opts,
    window: win,
    glitch: [0, 0.1, 0.25, 0.4][t],
    reshuffle: t >= 2,
    onPick: (val, _rt, pickedTxt) => {
      const anyG = G as any;
      if (!val) {
        G.addSus(SUS.timeout, 'Ignored your parents', p);
        G.addSanity(SAN.timeout, 'Mask hesitation');
        G.say(L.who, '\u2026Hello? You spacing out?', 2.8);
        releaseParent(G, p);
        if (!G.freePlay) {
          anyG.rideCollector.addDecision({
            kind: 'mask',
            stop: stopLabel,
            prompt: `${parentName} asked: "${L.line}"`,
            choice: 'No response (timed out)',
            outcome: 'Raised suspicion and lost sanity',
            correct: false,
            t: G.GT,
          });
        }
      } else if (val === 'calm') {
        G.say(L.who, ['Good.', 'Okay, good.', 'Alright.'][Math.floor(G.random('dialogue') * 3)], 2.2);
        releaseParent(G, p);
        if (!G.freePlay) {
          anyG.rideCollector.addDecision({
            kind: 'mask',
            stop: stopLabel,
            prompt: `${parentName} asked: "${L.line}"`,
            choice: pickedTxt || L.calm,
            outcome: 'Composure held',
            correct: true,
            t: G.GT,
          });
        }
      } else {
        G.addSus(SUS.maskFail, 'Off response during mask check', p);
        G.addSanity(SAN.maskFail, 'Mask slip');
        G.say(
          L.who,
          ['Why would you say that?', 'What\u2019s gotten into you?', 'Don\u2019t talk like that.'][
            Math.floor(G.random('dialogue') * 3)
          ],
          2.8
        );
        releaseParent(G, p);
        if (!G.freePlay) {
          anyG.rideCollector.addDecision({
            kind: 'mask',
            stop: stopLabel,
            prompt: `${parentName} asked: "${L.line}"`,
            choice: pickedTxt || L.off[0],
            outcome: 'Mask slip (+Suspicion, -Sanity)',
            correct: false,
            t: G.GT,
          });
        }
      }
    },
  });
}

export function triggerConcernedIntervention(G: GameEngine) {
  const anyG = G as any;
  G.intervening = true;
  G.interventions++;
  G.carBuilder.parents.forEach((p) => {
    if (!p.frozen) p.force = true;
  });

  G.sched(0, () => G.say(0, 'Hey. Look at me for a second.', 2.6));
  G.sched(2.7, () => G.say(1, 'You\u2019ve been acting strange since we got on.', 3.0));
  G.sched(5.9, () => G.say(0, 'Just sit back and breathe, okay? We\u2019re almost there.', 3.0));
  G.sched(8.4, () => {
    G.intervening = false;
    anyG.harder = 2;
    G.carBuilder.parents.forEach((p) => releaseParent(G, p));
    G.addSanity(SAN.intervention, 'Concerned intervention');
    G.sus = 40;
    const stopNum = G.seg ? G.seg.stop : 1;
    G.susLog.push({ t: G.GT, n: -20, reason: 'Concerned intervention', stop: stopNum });
    if (!G.freePlay) {
      anyG.rideCollector.addEvent({
        kind: 'suspicion',
        t: G.GT,
        stop: String(stopNum),
        title: 'Parents intervened',
        detail: 'Suspicion reached threshold; checks tightened for two stretches',
        tone: 'bad',
      });
    }
    G.notifyUI();
  });
}

export function startRestraintMoment(G: GameEngine) {
  G.activeEcho = null;
  evp.lower();
  polaroidManager.setViewfinder(false);
  const toggleHold = settings.get().holdInteractionMode === 'toggle';
  G.restraint = {
    t: 0,
    started: false,
    wait: 0,
    dur: 15,
    failed: false,
    beats: 0,
    grace: 0,
  };
  G.setHint(
    toggleHold
      ? G.isTouch
        ? 'Tap the button to hold steady. Don\u2019t react.'
        : 'Press Space to latch hold. Don\u2019t react.'
      : G.isTouch
      ? 'Hold the button. Don\u2019t let go. Don\u2019t react.'
      : 'Hold Space. Don\u2019t let go. Don\u2019t react.',
    6.0
  );
  G.notifyUI();
}

export function updateRestraint(G: GameEngine, dt: number) {
  const R = G.restraint;
  if (!R) return;

  if (R.grace > 0) {
    R.grace -= dt;
    if (!G.flagHeld) return;
  }

  if (!R.started) {
    R.wait += dt;
    if (G.flagHeld) {
      R.started = true;
    } else if (R.wait > 5.0) {
      endRestraint(G, false, 'You couldn\u2019t keep it together');
    }
    return;
  }

  if (!G.flagHeld && R.t < R.dur) {
    endRestraint(G, false, 'You let go');
    return;
  }

  R.t += dt;
  (G as any).dim = Math.max(0.4, Math.min(1, 1 - R.t / 6));

  const beat = (at: number, fn: () => void) => {
    if (R.t >= at && R.beats < at) {
      R.beats = at;
      fn();
    }
  };

  beat(1.5, () => {
    const mom = G.carBuilder.parents[0];
    mom.frozen = true;
    mom.eyes.forEach((e) => e.scale.set(2.2, 2.2, 1.8));
    setMaterialColor(mom.skMat, 0xdfd9ce);
    if (mom.phone) mom.phone.visible = false;
  });
  beat(4.0, () => G.setSub('<b>Dad:</b> No. We\u2019re not getting off. You know that.', 3.2));
  beat(7.0, () => {
    G.carBuilder.strangers.forEach((s) => (s.g.visible = false));
    G.carBuilder.crowd.forEach((c) => (c.g.visible = false));
    audioEngine.whisper(3.0);
  });
  beat(10.5, () => G.setSub('<b>Mom</b> <em>(her mouth doesn\u2019t move)</em>: You can stop pretending.', 3.4));

  if (R.t >= R.dur) {
    endRestraint(G, true, 'Held');
  }
}

export function endRestraint(G: GameEngine, ok: boolean, why: string) {
  const anyG = G as any;
  G.restraint = null;
  G.flagHeld = false;
  G.flagProg = 0;
  G.restraintDone = true;
  G.restraintOK = ok;
  G.restraintWhy = ok ? 'Held' : why;
  anyG.dim = 1;

  const liveId = (id: string) => G.active.some((a) => a.id === id && a.at !== null);
  if (!liveId('momface')) {
    const mom = G.carBuilder.parents[0];
    mom.frozen = false;
    mom.eyes.forEach((e) => e.scale.set(1, 1, 1));
    setMaterialColor(mom.skMat, mom.skin);
  }
  if (!liveId('empty')) {
    G.carBuilder.strangers.forEach((s) => (s.g.visible = true));
  }

  if (ok) {
    G.addSanity(SAN.restraintOK, 'Restraint held');
    G.setSub('<em>The lights come back. Everyone is where they were.</em>', 3.0);
  } else {
    G.addSus(15, 'Lost your composure during the restraint moment', G.carBuilder.parents[1]);
    G.addSanity(SAN.restraintFail, 'Restraint failed');
    G.setSub('<em>You flinch. Dad sees it.</em>', 3.0);
  }
  if (!G.freePlay) {
    anyG.rideCollector.addDecision({
      kind: 'restraint',
      stop: G.seg ? `${G.seg.stop}${G.seg.b ? 'b' : ''}` : '11',
      prompt: 'Restraint moment (Stop 11)',
      choice: ok ? 'Held steady' : 'Broke composure',
      outcome: ok ? 'Composure maintained (+Sanity)' : `${why} (+Suspicion, -Sanity)`,
      correct: ok,
      t: G.GT,
    });
  }
  G.notifyUI();
}

export function updateParents(G: GameEngine, dt: number, active: boolean) {
  if (G.freePlay) return;
  const anyG = G as any;
  G.carBuilder.parents.forEach((p) => {
    if (p.frozen) {
      p.facing = false;
      return;
    }
    const other = G.carBuilder.parents[1 - (p.i || 0)];
    if (p.force) {
      p.mode = 'player';
    } else if (G.GT >= (p.until || 0)) {
      if (p.mode === 'player') {
        if (G.GT >= (p.holdUntil || 0)) {
          p.mode = G.random('parents') < 0.6 ? 'phone' : 'other';
          p.until = G.GT + (4 + G.random('parents') * 5);
        }
      } else if (
        active &&
        other.mode !== 'player' &&
        G.random('parents') < 0.6 + 0.1 * G.tier + (G.nightmare ? NIGHTMARE.glance : 0)
      ) {
        p.mode = 'player';
        p.until = G.GT + (1.6 + G.random('parents') * 1.6) * (G.nightmare ? NIGHTMARE.watchHold : 1);
      } else {
        const modes = ['phone', 'phone', 'other', 'down'] as const;
        p.mode = modes[Math.floor(G.random('parents') * modes.length)];
        p.until = G.GT + (3 + G.random('parents') * 4) - G.tier * 0.6;
        if (p.mode === 'down') p.downSide = G.random('parents') < 0.5 ? -1 : 1;
      }
    }

    let ty = 0;
    let tp = 0.55;
    const routeMap = G.carBuilder.maps[0];
    const checkingMap = p.i === 1 && p.mode !== 'player' && G.GT < anyG.dadMapLookUntil && routeMap;
    if (checkingMap) {
      routeMap.mesh.getWorldPosition(anyG.tmpVec2);
      [ty, tp] = anyG.aimLocal(p, anyG.tmpVec2);
    } else if (p.mode === 'player') {
      [ty, tp] = anyG.aimLocal(p, G.camera.position);
    } else if (p.mode === 'other') {
      other.head.getWorldPosition(anyG.tmpVec2);
      [ty, tp] = anyG.aimLocal(p, anyG.tmpVec2);
    } else if (p.mode === 'down') {
      anyG.tmpVec2.set((p.downSide || 1) * 9, 1.3, -0.4);
      [ty, tp] = anyG.aimLocal(p, anyG.tmpVec2);
    } else {
      ty = p.i ? -0.12 : 0.12;
      tp = 0.6;
    }

    ty = Math.max(-1.35, Math.min(1.35, ty));
    const k = 1 - Math.exp(-5 * dt);
    p.yaw = (p.yaw || 0) + (ty - (p.yaw || 0)) * k;
    p.pitch = (p.pitch || 0.5) + (tp - (p.pitch || 0.5)) * k;
    p.head.rotation.set(p.pitch, p.yaw, 0);

    if (p.phone) p.phone.visible = p.mode === 'phone' && !checkingMap;
    const [py, pp] = anyG.aimLocal(p, G.camera.position);
    const [fy, fp] = G.nightmare ? [NIGHTMARE.facingYaw, NIGHTMARE.facingPitch] : [0.22, 0.25];
    p.facing = p.mode === 'player' && Math.abs((p.yaw || 0) - py) < fy && Math.abs((p.pitch || 0) - pp) < fp;
  });
}

export function updateCutsceneDadLook(G: GameEngine, checkingMap: boolean, blend: number) {
  const anyG = G as any;
  const dad = G.carBuilder.parents[1];
  const head = dad.head.rotation;
  let yaw = dad.yaw ?? 0;
  let pitch = dad.pitch ?? 0.5;
  const routeMap = G.carBuilder.maps[0];
  if (checkingMap && routeMap) {
    routeMap.mesh.getWorldPosition(anyG.tmpVec2);
    [yaw, pitch] = anyG.aimLocal(dad, anyG.tmpVec2);
    yaw = Math.max(-1.35, Math.min(1.35, yaw));
  }
  head.y += (yaw - head.y) * blend;
  head.x += (pitch - head.x) * blend;
  if (dad.phone) dad.phone.visible = dad.mode === 'phone' && !checkingMap;
}
