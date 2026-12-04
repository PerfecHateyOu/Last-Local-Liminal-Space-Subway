import { describe, expect, it } from 'bun:test';
import * as THREE from 'three';
import { DEFAULT_SETTINGS, settings } from '../../src/settings';
import { SubwayCarBuilder } from '../../src/graphics/subwayCarBuilder';

function installCanvasMock() {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') return () => {};
  const hadDocument = typeof document !== 'undefined';
  const previous = hadDocument ? document : undefined;
  const makeCanvas = () => {
    const c = {
      width: 16,
      height: 16,
      dataset: {} as Record<string, string>,
      getContext: () => ctx,
    };
    const ctx: Record<string, unknown> = new Proxy(Object.create(null), {
      get(_t, prop) {
        if (prop === 'canvas') return c;
        if (prop === 'measureText') return () => ({ width: 80 });
        if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => ctx;
        if (prop === 'createImageData') {
          return (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
        }
        return () => undefined;
      },
      set() {
        return true;
      },
    });
    return c;
  };
  (globalThis as unknown as { document: { createElement: (tag: string) => ReturnType<typeof makeCanvas> } }).document = {
    createElement: () => makeCanvas(),
  };
  return () => {
    if (hadDocument) {
      (globalThis as unknown as { document: Document }).document = previous as Document;
    } else {
      delete (globalThis as unknown as { document?: Document }).document;
    }
  };
}

describe('graphicsQuality setting and scene scaling', () => {
  it('defaults to auto and sanitizes invalid values safely', () => {
    expect(DEFAULT_SETTINGS.graphicsQuality).toBe('auto');
    const prev = settings.get().graphicsQuality;
    try {
      settings.set({ graphicsQuality: 'low' });
      expect(settings.get().graphicsQuality).toBe('low');

      settings.set({ graphicsQuality: 'medium' });
      expect(settings.get().graphicsQuality).toBe('medium');

      settings.set({ graphicsQuality: 'high' });
      expect(settings.get().graphicsQuality).toBe('high');

      // Invalid values fall back to default ('auto')
      settings.set({ graphicsQuality: 'ultra' as any });
      expect(settings.get().graphicsQuality).toBe('auto');
    } finally {
      settings.set({ graphicsQuality: prev });
    }
  });

  it('toggles station decorative props and lead cab cones by quality level and disposes cleanly', () => {
    const restore = installCanvasMock();
    try {
      const scene = new THREE.Scene();
      const builder = new SubwayCarBuilder(scene, 1);
      builder.buildScene();

      const propsA = builder.stA.g.getObjectByName('station-props');
      const propsB = builder.stB.g.getObjectByName('station-props');
      expect(propsA).toBeTruthy();
      expect(propsB).toBeTruthy();
      expect(builder.leadCab).toBeTruthy();
      expect(builder.leadCab!.headlightCones.length).toBeGreaterThan(0);

      builder.applyGraphicsQuality('low');
      expect(propsA!.visible).toBe(false);
      expect(propsB!.visible).toBe(false);
      expect(builder.leadCab!.headlightCones.every((c) => c.visible === false)).toBe(true);

      builder.applyGraphicsQuality('medium');
      expect(propsA!.visible).toBe(true);
      expect(propsB!.visible).toBe(true);
      expect(builder.leadCab!.headlightCones.every((c) => c.visible === true)).toBe(true);

      builder.applyGraphicsQuality('high');
      expect(propsA!.visible).toBe(true);
      expect(propsB!.visible).toBe(true);
      expect(builder.leadCab!.headlightCones.every((c) => c.visible === true)).toBe(true);

      // Full disposal removes the world group without throwing
      expect(() => builder.dispose()).not.toThrow();
      expect(scene.children.includes(builder.worldGroup)).toBe(false);
    } finally {
      restore();
    }
  });
});
