import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
import { SubwayCarBuilder } from '../../src/graphics/subwayCarBuilder';
import { PassingTrain } from '../../src/graphics/passingTrain';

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

describe('Phase 2 route-themed stations, textured tunnels, and passing trains', () => {
  test('switches station themes cleanly across G, L, and 7 and respects graphics detail levels', () => {
    const restore = installCanvasMock();
    try {
      const scene = new THREE.Scene();
      const builder = new SubwayCarBuilder(scene);
      builder.buildScene();

      for (const routeId of ['G', 'L', '7'] as const) {
        builder.stA.setRouteTheme(routeId);
        builder.stA.setName(`Test ${routeId}`);
        expect(builder.stA.name).toBe(`Test ${routeId}`);
      }

      // Props group toggles cleanly for low vs high detail
      const props = builder.stA.g.getObjectByName('station-props')!;
      expect(props).toBeDefined();
      expect(props.visible).toBe(true);
      builder.stA.setDetailLevel('low');
      expect(props.visible).toBe(false);
      builder.stA.setDetailLevel('high');
      expect(props.visible).toBe(true);

      // Tunnel walls carry textured concrete & conduits, keeping 2 wall groups
      expect(builder.tunnelWalls.length).toBe(2);

      // PassingTrain updates cleanly and disposes without error
      const parent = new THREE.Group();
      const pt = new PassingTrain(parent);
      pt.start();
      expect(pt.active).toBe(true);
      pt.update(0.5, 14, true);
      expect(pt.group.visible).toBe(true);
      pt.update(0.5, 14, false);
      expect(pt.group.visible).toBe(false);
      pt.dispose();
    } finally {
      restore();
    }
  });
});
