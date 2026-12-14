import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { GameEngine } from '../../src/game/gameState';
import { settings } from '../../src/settings';

test('door tick preserves dimmed cabin, independent tube outages and reduced-effects cue', () => {
  const original = settings.get().screenEffects;
  const cb = {
    carLights: [{ intensity: 0, color: { setHex() {} } }],
    hemiLight: { intensity: 0 },
    lightSegs: [true, false, false].map(doorTube => ({ doorTube, m: { visible: true } })),
  };
  const engine = Object.assign(Object.create(GameEngine.prototype), {
    carBuilder: cb, GT: 10, flickerUntil: -1, dim: 0.65, tier: 2,
    ambientHorror: { stutterTubeIndex: -1 }, bulbOut: [-1, -1, 15],
  });
  const read = () => {
    engine.applyLighting();
    return {
      car: cb.carLights[0].intensity, hemi: cb.hemiLight.intensity,
      tubes: cb.lightSegs.map(l => l.m.visible), caption: engine.doorTickCaption,
    };
  };
  try {
    settings.set({ screenEffects: 'full' });
    const before = read();
    assert.ok(before.car > 0 && before.hemi > 0);
    assert.deepEqual(before.tubes, [true, true, false]);
    engine.flickerUntil = 10.16;
    assert.deepEqual(read(), { ...before, tubes: [false, true, false] });
    settings.set({ screenEffects: 'reduced' });
    assert.deepEqual(read(), { ...before, caption: true });
    engine.GT = 11;
    assert.deepEqual(read(), { ...before, caption: true });
    engine.GT = 12.2;
    assert.deepEqual(read(), before);
    settings.set({ screenEffects: 'full' });
    assert.deepEqual(read(), before);
  } finally {
    settings.set({ screenEffects: original });
  }
});
