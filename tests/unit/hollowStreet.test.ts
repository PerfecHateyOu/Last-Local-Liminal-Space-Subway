import { test } from 'bun:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GameEngine } from '../../src/game/gameState';
import { CAMPAIGN_CHECKPOINT_KEY } from '../../src/game/campaignCheckpoints';
import { practice } from '../../src/game/practice';
import { evp } from '../../src/game/evpManager';
import { installCanvasMock } from './canvasMock';

function play(run: (g: GameEngine, advance: (seconds: number) => void, pick: (text: string) => void) => void) {
  const restore = installCanvasMock();
  const previous = { ...practice };
  const g = new GameEngine(new THREE.Scene(), new THREE.PerspectiveCamera(), {} as THREE.WebGLRenderer);
  const advance = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 20); i++) g.update(0.05);
  };
  const pick = (text: string) => {
    const index = g.choice?.items.findIndex(o => o.txt.includes(text)) ?? -1;
    assert.ok(index >= 0, text + ' missing at ' + g.phase + ' ' + g.segIdx + ' ' + g.hollow?.card?.heading);
    g.pickChoiceIndex(index);
  };
  try {
    localStorage.setItem(CAMPAIGN_CHECKPOINT_KEY, 'untouched');
    g.startIntro({ hollow: true });
    g.skipCutscene();
    assert.ok(g.isPractice);
    run(g, advance, pick);
    assert.equal(localStorage.getItem(CAMPAIGN_CHECKPOINT_KEY), 'untouched');
  } finally {
    evp.newRun();
    g.dispose();
    Object.assign(practice, previous);
    restore();
  }
}

test('Bedford evidence, honest reply and Myrtle retry stay off the campaign record', () => {
  play((g, advance, pick) => {
    pick('Check the call');
    pick('Pocket');
    assert.equal(g.segIdx, 4);
    g.arrive();
    advance(3.5);
    pick('Step off');
    g.skipCutscene();
    pick('Read the timestamp');
    pick('Compare');
    pick('Keep the receipt');
    advance(4);
    assert.equal(g.segIdx, 5);
    assert.ok(evp.hasRecorder);
    assert.ok(g.active.some(a => a.id === 'mapstop' && a.desc.includes('Hollow St')));
    g.arrive();
    advance(3.5);
    pick('Stay on');
    const before = g.sus;
    pick('two dates');
    assert.equal(g.sus, before + 10);
    assert.match(g.hollow!.card!.lines[0], /coffee/);
    pick('Retry from Myrtle');
    assert.equal(g.segIdx, 5);
    assert.equal(g.hollow?.challenged, false);
    assert.ok(g.hollow?.compared && evp.hasRecorder);
    g.arrive();
    advance(3.5);
    pick('Stay on');
    pick('Keep it');
    assert.match(g.hollow!.card!.lines[0], /corner piece/);
    pick('Continue toward');
    advance(3);
    assert.equal(g.seg?.stop, 7);
    assert.equal(g.hollow, null);
  });
});

test('refusing the haven leaves the recorder fallback and a recoverable trial', () => {
  play((g, advance, pick) => {
    pick('Keep the screen');
    advance(41);
    pick('Stay on');
    advance(13);
    assert.equal(g.segIdx, 5);
    assert.ok(evp.hasRecorder);
    assert.equal(g.hollow?.receipt, false);
    advance(22);
    pick('Step off');
    g.skipCutscene();
    for (let i = 0; i < 4; i++) {
      const wrong = g.choice!.items.findIndex(o => o.val !== g.trial!.correct);
      assert.equal(g.choice!.window, Infinity);
      g.pickChoiceIndex(wrong);
      advance(1);
    }
    advance(7);
    assert.match(g.hollow!.card!.lines.join(' '), /Entered the trial/);
    pick('Retry from Myrtle');
    assert.equal(evp.hasRecorder, false);
    assert.equal(g.trials.length, 0);
    advance(7);
    assert.ok(evp.hasRecorder);
    g.arrive();
    advance(3.5);
    pick('Stay on');
    assert.match(g.hollow!.card!.lines.join(' '), /No time evidence/);
    pick('Replay from Bedford');
    g.skipCutscene();
    assert.match(g.hollow!.card!.heading, /Bedford/);
  });
});

test('a private map mark unlocks the challenge even without a receipt', () => {
  play((g, advance, pick) => {
    pick('Keep the screen');
    g.arrive();
    advance(3.5);
    pick('Stay on');
    advance(7);
    const map = g.active.find(a => a.id === 'mapstop')!;
    map.at = g.GT;
    g.segFlags.push({ tid: map.tids[0], gt: g.GT });
    g.arrive();
    advance(3.5);
    pick('Stay on');
    pick('Hollow St');
    assert.match(g.hollow!.card!.lines.join(' '), /Map marked privately/);
    assert.match(g.hollow!.card!.lines[0], /tile/);
  });
});
