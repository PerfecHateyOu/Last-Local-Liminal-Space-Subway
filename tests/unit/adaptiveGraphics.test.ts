import { describe, expect, it } from 'bun:test';
import { AdaptiveGraphicsGovernor, detectSoftwareWebGL } from '../../src/graphics/adaptiveGraphics';

function feedFrames(
  gov: AdaptiveGraphicsGovernor,
  count: number,
  deltaMs: number,
  isHidden = false,
  active = true
) {
  let lastChange = null;
  for (let i = 0; i < count; i++) {
    const res = gov.recordFrame(deltaMs, isHidden, active);
    if (res) lastChange = res;
  }
  return lastChange;
}

describe('Checkpoint A2: AdaptiveGraphicsGovernor', () => {
  it('steps down resolution before hiding exterior props on 60 FPS devices and recovers with headroom', () => {
    const gov = new AdaptiveGraphicsGovernor({
      mode: 'auto',
      isTouch: false,
      devicePixelRatio: 2,
      targetFps: 60,
    });

    expect(gov.getState()).toEqual({ level: 3, pixelRatio: 2, propDetail: 'high' });

    // Sustained ~24ms frames (~41 FPS) should step down to level 2: lower resolution, still high props
    const step1 = feedFrames(gov, 180, 24);
    expect(step1).not.toBeNull();
    expect(step1!.level).toBe(2);
    expect(step1!.pixelRatio).toBe(1.5);
    expect(step1!.propDetail).toBe('high');

    // Cooldown elapsed + sustained 12ms headroom should recover back to level 3
    feedFrames(gov, 400, 12); // burns 6s cooldown (4.8s) -> need ~14.5s total (cooldown + 8s sustain + min samples)
    const recovered = feedFrames(gov, 900, 12);
    expect(recovered).not.toBeNull();
    expect(recovered!.level).toBe(3);
    expect(recovered!.pixelRatio).toBe(2);
  });

  it('uses target-relative thresholds so 30 FPS devices can recover graphics quality above 13ms', () => {
    const gov = new AdaptiveGraphicsGovernor({
      mode: 'auto',
      isTouch: true,
      devicePixelRatio: 2,
      targetFps: 30,
    });

    // Touch starts at level 2
    expect(gov.getState().level).toBe(2);

    // Sustained 44ms frames exceed 30 FPS budget (33.33ms * 1.15 = 38.3ms) -> step down to level 1
    const dropped = feedFrames(gov, 120, 44);
    expect(dropped).not.toBeNull();
    expect(dropped!.level).toBe(1);
    expect(dropped!.propDetail).toBe('medium');

    // Now simulate sustained 24ms frames (~41 FPS, well within 30 FPS headroom < 27.3ms, though > 13ms!)
    const recovered = feedFrames(gov, 700, 24);
    expect(recovered).not.toBeNull();
    expect(recovered!.level).toBe(2);
    expect(recovered!.propDetail).toBe('high');
  });

  it('extends recovery cooldown when thermal throttling causes a bounce down after stepping up', () => {
    const gov = new AdaptiveGraphicsGovernor({
      mode: 'auto',
      isTouch: false,
      devicePixelRatio: 2,
      targetFps: 60,
    });

    // Step down 3 -> 2
    feedFrames(gov, 180, 25);
    expect(gov.getState().level).toBe(2);

    // Recover 2 -> 3
    feedFrames(gov, 1300, 12);
    expect(gov.getState().level).toBe(3);

    // Immediately degrade again within 30s (thermal bounce) -> step down 3 -> 2
    feedFrames(gov, 600, 16); // clear 6s cooldown first
    feedFrames(gov, 180, 26);
    expect(gov.getState().level).toBe(2);

    // Now recover again -> stop on the exact frame recovery triggers and verify extended cooldown (>= 15s)
    let recovered = null;
    for (let i = 0; i < 1500 && !recovered; i++) {
      recovered = gov.recordFrame(12, false, true);
    }
    expect(recovered).not.toBeNull();
    expect(gov.getState().level).toBe(3);
    expect(gov.getMetrics().cooldownRemainingSec).toBeGreaterThanOrEqual(15);
  });

  it('locks quality deterministically in manual modes and never silently changes', () => {
    for (const mode of ['low', 'medium', 'high'] as const) {
      const gov = new AdaptiveGraphicsGovernor({
        mode,
        isTouch: false,
        devicePixelRatio: 2,
        targetFps: 60,
      });
      const initial = gov.getState();
      expect(feedFrames(gov, 400, 60)).toBeNull();
      expect(feedFrames(gov, 800, 8)).toBeNull();
      expect(gov.getState()).toEqual(initial);
    }
  });

  it('ignores hidden tabs and massive >250ms stall spikes without false downgrades', () => {
    const gov = new AdaptiveGraphicsGovernor({
      mode: 'auto',
      isTouch: false,
      devicePixelRatio: 2,
      targetFps: 60,
    });
    expect(feedFrames(gov, 300, 50, true, true)).toBeNull();
    expect(feedFrames(gov, 300, 400, false, true)).toBeNull();
    expect(feedFrames(gov, 300, 50, false, false)).toBeNull();
    expect(gov.getState().level).toBe(3);
  });

  it('handles software WebGL detection gracefully when renderer info is missing or throws', () => {
    expect(detectSoftwareWebGL(null)).toBe(false);
    expect(detectSoftwareWebGL({ getContext: () => null } as any)).toBe(false);
    expect(
      detectSoftwareWebGL({
        getContext: () => {
          throw new Error('blocked');
        },
      } as any)
    ).toBe(false);
    expect(
      detectSoftwareWebGL({
        getContext: () => ({
          RENDERER: 1,
          getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 2 }),
          getParameter: (k: number) => (k === 2 ? 'Google SwiftShader' : 'WebGL'),
        }),
      } as any)
    ).toBe(true);
    expect(
      detectSoftwareWebGL({
        getContext: () => ({
          RENDERER: 1,
          getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 2 }),
          getParameter: (k: number) => (k === 2 ? 'Apple M2 GPU' : 'WebGL'),
        }),
      } as any)
    ).toBe(false);
  });
});
