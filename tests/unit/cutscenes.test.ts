import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { buildCutscene, CutscenePlayer, type CutsceneId } from '../../src/game/cutscenes';

test('all four scene definitions build with sane beats and shots', () => {
  const ids: CutsceneId[] = ['intro', 'haven', 'trial', 'arrival'];
  for (const id of ids) {
    const def = buildCutscene(id);
    assert.equal(def.id, id);
    assert.ok(def.title.length > 0);
    assert.ok(def.beats.length >= 3);
    for (const beat of def.beats) {
      assert.ok(beat.dur > 0 && Number.isFinite(beat.dur));
      assert.ok(Number.isFinite(beat.shot.yaw) && Number.isFinite(beat.shot.pitch));
      if (beat.shot.eye) {
        assert.equal(beat.shot.eye.length, 3);
        assert.ok(beat.shot.eye.every(Number.isFinite));
      }
    }
  }
});

test('intro keeps boarding and counts the stops on a fresh ride, while chapter starts keep the short intro', () => {
  const fresh = buildCutscene('intro', { chapterStart: false, looped: false });
  const chapter = buildCutscene('intro', { chapterStart: true, looped: false });

  for (const intro of [fresh, chapter]) {
    assert.ok(intro.beats.some((beat) => beat.sub?.includes('You board at')));
    assert.ok(intro.beats.some((beat) => beat.sub?.includes('Grab a seat right here.')));
  }
  assert.match(fresh.beats.find((beat) => beat.dialogue?.speaker === 'Dad')!.dialogue!.line, /Thirteen stops.*Court Square/);
  assert.equal(new CutscenePlayer(fresh).interactive, true);
  assert.equal(new CutscenePlayer(chapter).interactive, false);
});

test('intro looped adds the repeat beat after Mom and omits the look-around hint', () => {
  const looped = buildCutscene('intro', { looped: true });
  const momIdx = looped.beats.findIndex((b) => b.sub?.includes('Stay where we can see you'));
  const repeatIdx = looped.beats.findIndex((b) => b.sub?.includes('He said that last time, too.'));

  assert.ok(momIdx >= 0);
  assert.equal(repeatIdx, momIdx + 1);
  assert.ok(looped.beats.every((b) => !b.hint));
});

test('haven replays the existing lines and hands over the recorder', () => {
  const haven = buildCutscene('haven');
  assert.ok(haven.beats.some((b) => b.sub?.includes('Feels good to stand up, right?')));
  assert.ok(haven.beats.some((b) => b.sub?.includes('Couple more stops after this.')));
  assert.ok(haven.beats.some((b) => b.action?.type === 'giveRecorder' && b.action.where === 'haven'));
});

test('CutscenePlayer throws on an empty definition or non-positive beat duration', () => {
  assert.throws(() => new CutscenePlayer({ id: 'intro', title: 'Empty', beats: [] }));
  assert.throws(() =>
    new CutscenePlayer({
      id: 'intro',
      title: 'Zero',
      beats: [{ dur: 0, shot: { yaw: 0, pitch: 0 } }],
    })
  );
  assert.throws(() =>
    new CutscenePlayer({
      id: 'intro',
      title: 'Negative',
      beats: [{ dur: -1, shot: { yaw: 0, pitch: 0 } }],
    })
  );
});

test('CutscenePlayer advances beats in order and finishes at the total duration', () => {
  const player = new CutscenePlayer({
    id: 'trial',
    title: 'Test',
    beats: [
      { dur: 1.0, shot: { yaw: 0, pitch: 0 } },
      { dur: 1.5, shot: { yaw: 0.2, pitch: 0 } },
      { dur: 0.5, shot: { yaw: 0, pitch: 0 } },
    ],
  });
  assert.equal(player.totalDuration, 3.0);
  assert.equal(player.index, 0);

  let beatsSeen = 0;
  let finished = false;
  for (let i = 0; i < 60 && !finished; i++) {
    const ev = player.update(0.05);
    if (ev === 'beat') beatsSeen += 1;
    if (ev === 'finished') finished = true;
  }

  assert.equal(beatsSeen, 2);
  assert.equal(finished, true);
  assert.equal(player.finished, true);
  assert.ok(Math.abs(player.elapsed - 3.0) < 1e-9);
});

test('CutscenePlayer never jumps a beat on a huge dt step', () => {
  const player = new CutscenePlayer({
    id: 'arrival',
    title: 'Huge DT',
    beats: [
      { dur: 1.0, shot: { yaw: 0, pitch: 0 } },
      { dur: 1.0, shot: { yaw: 0.3, pitch: 0 }, action: { type: 'openDoors' } },
      { dur: 1.0, shot: { yaw: 0, pitch: 0 } },
    ],
  });

  assert.equal(player.update(999), 'beat');
  assert.equal(player.index, 1);
  assert.equal(player.finished, false);
  assert.equal(player.currentBeat.action?.type, 'openDoors');

  assert.equal(player.update(999), 'beat');
  assert.equal(player.index, 2);
  assert.equal(player.finished, false);

  assert.equal(player.update(999), 'finished');
  assert.equal(player.finished, true);
});

test('skip() returns every remaining action in order and skipping twice is a no-op', () => {
  const player = new CutscenePlayer(buildCutscene('intro'));
  // Beat 0 has started; remaining actions include chime and closeDoors in order.
  const first = player.skip();
  assert.deepEqual(
    first.map((a) => a.type),
    ['chime', 'closeDoors']
  );
  assert.equal(player.finished, true);

  const second = player.skip();
  assert.deepEqual(second, []);
});

function finishIntro(path: number[]) {
  const player = new CutscenePlayer(buildCutscene('intro'));
  let prompt = 0;
  const actions: string[] = [];
  for (let step = 0; !player.finished && step < 30; step++) {
    const choices = player.dialogue?.choices;
    if (choices) {
      const choice = path[prompt++];
      const index = player.index;
      assert.equal(player.update(300), null);
      assert.equal(player.advance(), null);
      assert.equal(player.choose(choices.length), null);
      assert.equal(player.choose(choice), 'beat');
      assert.deepEqual(player.dialogue, { speaker: 'You', line: choices[choice].line });
      assert.equal(player.choose(choice), null);
      assert.equal(player.index, index);
    } else {
      const action = player.currentBeat.action;
      if (action) actions.push(action.type);
      const event = player.dialogue ? player.advance() : player.update(300);
      assert.notEqual(event, null);
    }
  }
  assert.equal(prompt, path.length);
  assert.equal(player.finished, true);
  assert.deepEqual(actions, ['chime', 'closeDoors']);
  return player;
}

test('every family dialogue path resolves with the documented suspicion and sanity deltas', () => {
  for (const [first, firstSus] of [0, 0, 4].entries()) {
    for (const [second, secondSus] of [0, 4, 8].entries()) {
      for (const [third, thirdSus] of [0, 4].entries()) {
        const player = finishIntro([first, second, third]);
        const suspicion = firstSus + secondSus + thirdSus;
        const loss = (second === 2 ? 3 : 0) + (third === 0 ? 2 : 0);
        assert.deepEqual(player.dialogueOutcome(0, 100), { suspicion, sanity: 100 - loss });
        assert.deepEqual(player.dialogueOutcome(48, 1), {
          suspicion: Math.min(49, 48 + suspicion),
          sanity: Math.max(0, 1 - loss),
        });
      }
    }
  }
});

test('skipping at any unfinished step resets earlier choices to the fully watched calm path', () => {
  const def = buildCutscene('intro');
  const calm = finishIntro([0, 0, 0]).dialogueOutcome(0, 100);
  assert.deepEqual(calm, { suspicion: 0, sanity: 98 });

  let steps = 0;
  // Try skipping after every possible screen along the highest-suspicion path.
  while (true) {
    const player = new CutscenePlayer(def);
    for (let i = 0; !player.finished && i < steps; i++) {
      const choices = player.dialogue?.choices;
      if (choices) player.choose(choices.length - 1);
      else if (player.dialogue) player.advance();
      else player.update(300);
    }
    if (player.finished) break;
    player.skip();
    assert.equal(player.finished, true);
    assert.deepEqual(player.dialogueOutcome(0, 100), calm);
    steps++;
    assert.ok(steps < 30);
  }
});
