import { describe, expect, test } from 'bun:test';
import * as THREE from 'three';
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

describe('Phase 1 operator cabs and interior hardware', () => {
  test('builds lead and rear operator cabs without adding any rendered point lights', () => {
    const restore = installCanvasMock();
    try {
      const scene = new THREE.Scene();
      const builder = new SubwayCarBuilder(scene);
      builder.buildScene();
      scene.updateMatrixWorld(true);

      expect(builder.leadCab).not.toBeNull();
      expect(builder.rearCab).not.toBeNull();
      expect(builder.leadCab!.headlightCones.length).toBe(2);
      expect(builder.rearCab!.headlightCones.length).toBe(0);
      expect(builder.leadCab!.shadowFigure.visible).toBe(false);
      expect(builder.rearCab!.shadowFigure.visible).toBe(false);

      // Visible point-light budget invariant from e2e/perf.spec.ts: <= 6 (4 pooled + 2 tunnel)
      let visiblePointLights = 0;
      scene.traverse((obj) => {
        if (!(obj instanceof THREE.PointLight)) return;
        let vis = obj.visible;
        obj.traverseAncestors((a) => {
          if (!a.visible) vis = false;
        });
        if (vis) visiblePointLights++;
      });
      expect(visiblePointLights).toBeLessThanOrEqual(6);

      // Cab partitions sit at world x = ±31.4 (clear of ±30.9 player walkLimit)
      const leadPos = builder.leadCab!.group.getWorldPosition(new THREE.Vector3());
      const rearPos = builder.rearCab!.group.getWorldPosition(new THREE.Vector3());
      expect(leadPos.x).toBeCloseTo(-31.4, 4);
      expect(rearPos.x).toBeCloseTo(31.4, 4);

      // Clean disposal without throwing
      builder.leadCab!.dispose();
      builder.rearCab!.dispose();
      builder.textureGen.dispose();
    } finally {
      restore();
    }
  });
});
