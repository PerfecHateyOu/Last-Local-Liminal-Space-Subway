import { describe, test, expect } from 'bun:test';
import { EarlyArrivalCue } from '../../src/game/earlyArrivalCue';

describe('early arrival cue', () => {
  test('two normal G arrivals precede the altered Classon chime; later stops stay normal', () => {
    const cue = new EarlyArrivalCue();
    const heard: boolean[] = [];
    for (const stop of [2, 3, 4, 5, 6, 9, 12]) {
      cue.play('G', stop, altered => { heard.push(altered); return true; });
    }
    expect(heard).toEqual([false, false, true, false, false, false, false]);
  });

  test('other routes never receive the changed chime', () => {
    for (const route of ['L', '7']) {
      const cue = new EarlyArrivalCue();
      for (const stop of [2, 3, 4]) {
        cue.play(route, stop, altered => { expect(altered).toBe(false); return true; });
      }
    }
  });

  test('skips, duplicate arrivals and inaudible baselines do not unlock the change', () => {
    for (const stops of [[], [2], [3], [2, 2]]) {
      const cue = new EarlyArrivalCue();
      for (const stop of stops) cue.play('G', stop, () => true);
      cue.play('G', 4, altered => { expect(altered).toBe(false); return true; });
    }
    const cue = new EarlyArrivalCue();
    cue.play('G', 2, () => false);
    cue.play('G', 3, () => true);
    cue.play('G', 4, altered => { expect(altered).toBe(false); return true; });
  });

  test('a new ride forgets its previous baseline', () => {
    const cue = new EarlyArrivalCue();
    for (const stop of [2, 3]) cue.play('G', stop, () => true);
    cue.reset();
    cue.play('G', 4, altered => { expect(altered).toBe(false); return true; });
  });
});
