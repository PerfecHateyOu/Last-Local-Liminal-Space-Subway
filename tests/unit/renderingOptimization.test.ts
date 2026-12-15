import { describe, expect, it } from 'bun:test';
import * as THREE from 'three';
import { SubwayCarBuilder } from '../../src/graphics/subwayCarBuilder';
import { probeSoftwareWebGL } from '../../src/graphics/adaptiveGraphics';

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

describe('Checkpoint A1: Rendering & resource optimization', () => {
  it('instances repeated tunnel, station, trestle, and gangway props while respecting the <= 6 point light budget', () => {
    const restore = installCanvasMock();
    try {
      const scene = new THREE.Scene();
      const builder = new SubwayCarBuilder(scene, 1);
      builder.buildScene();

      const stats = builder.getSceneStats();
      // Tunnel (5) + Station A/B (~18) + Trestle (5) + Gangways (3) + Seat/Astra instances
      expect(stats.instancedMeshCount).toBeGreaterThanOrEqual(25);
      expect(stats.totalInstances).toBeGreaterThanOrEqual(250);
      expect(stats.visiblePointLights).toBeLessThanOrEqual(6);
      expect(stats.triangleCount).toBeGreaterThan(0);
      expect(stats.geometryCount).toBeGreaterThan(0);
      expect(stats.materialCount).toBeGreaterThan(0);

      // Verify platform commuter silhouette contract (4 per station = 8 total)
      let silhouetteCount = 0;
      builder.stA.g.traverse((o) => {
        if (o.userData?.platformSilhouette) silhouetteCount++;
      });
      builder.stB.g.traverse((o) => {
        if (o.userData?.platformSilhouette) silhouetteCount++;
      });
      expect(silhouetteCount).toBe(8);

      builder.dispose();
    } finally {
      restore();
    }
  });

  it('scrolls instanced tunnel items cleanly and preserves trackside signal contracts', () => {
    const restore = installCanvasMock();
    try {
      const scene = new THREE.Scene();
      const builder = new SubwayCarBuilder(scene, 1);
      builder.buildScene();

      expect(builder.tunnelItems.length).toBeGreaterThanOrEqual(60);
      const signals = builder.tunnelItems.filter((it) => it.m.children.length > 0);
      expect(signals.length).toBeGreaterThanOrEqual(10);

      const bestOut: [number, number] = [999, 999];
      builder.updateTunnel(0, () => true, bestOut);
      const beforeX = builder.tunnelItems.map((it) => it.m.position.x);

      builder.updateTunnel(18.5, () => true, bestOut);
      const afterX = builder.tunnelItems.map((it) => it.m.position.x);

      // Positions must advance as train moves
      const movedCount = beforeX.filter((x, i) => Math.abs(x - afterX[i]) > 0.1).length;
      expect(movedCount).toBe(builder.tunnelItems.length);
      expect(Math.abs(bestOut[0])).toBeLessThan(999);

      // Open-air viaduct hides tunnel items
      builder.updateTunnel(40, () => false, bestOut);
      expect(builder.tunnelItems.every((it) => it.m.visible === false)).toBe(true);

      // Reset restores visibility cleanly
      builder.resetTunnelVisibility();
      expect(builder.tunnelItems.every((it) => it.m.visible === true)).toBe(true);

      builder.dispose();
    } finally {
      restore();
    }
  });

  it('performs occlusion-safe opposite-car culling without hiding cars visible from Car B or through open doors', () => {
    const restore = installCanvasMock();
    try {
      const scene = new THREE.Scene();
      const builder = new SubwayCarBuilder(scene, 1);
      builder.buildScene();

      // Inside Car B: both adjacent cars remain visible
      builder.updateCarCulling(0);
      expect(builder.carAGroup.visible).toBe(true);
      expect(builder.carCGroup.visible).toBe(true);

      // Deep in Car A with rear door closed: Car C can be safely culled
      builder.updateCarCulling(-18);
      expect(builder.carAGroup.visible).toBe(true);
      expect(builder.carCGroup.visible).toBe(false);

      // If rear door opens, Car C immediately becomes visible again
      builder.toggleRearDoor();
      builder.updateCarCulling(-18);
      expect(builder.carCGroup.visible).toBe(true);
      builder.toggleRearDoor();

      // Deep in Car C with front door closed: Car A can be safely culled
      builder.updateCarCulling(18);
      expect(builder.carCGroup.visible).toBe(true);
      expect(builder.carAGroup.visible).toBe(false);

      // If front door opens, Car A immediately becomes visible again
      builder.toggleFrontDoor();
      builder.updateCarCulling(18);
      expect(builder.carAGroup.visible).toBe(true);

      builder.dispose();
    } finally {
      restore();
    }
  });

  it('survives repeated scene build and disposal cycles with zero leftover scene children', () => {
    const restore = installCanvasMock();
    try {
      const scene = new THREE.Scene();
      for (let i = 0; i < 5; i++) {
        const builder = new SubwayCarBuilder(scene, 1);
        builder.buildScene();
        expect(scene.children.length).toBeGreaterThan(0);
        builder.dispose();
        expect(scene.children.length).toBe(0);
      }
    } finally {
      restore();
    }
  });
  it('eliminates PBR Standard shaders, keeps batched draw calls lean, and reuses hot-loop buffers', () => {
    const restore = installCanvasMock();
    try {
      const scene = new THREE.Scene();
      const builder = new SubwayCarBuilder(scene, 1);
      builder.buildScene();

      let drawCalls = 0;
      let standardMaterials = 0;
      const geos = new Set<THREE.BufferGeometry>();
      scene.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          drawCalls++;
          const m = o as THREE.Mesh;
          if (m.geometry) geos.add(m.geometry);
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of mats) {
            if (mat && mat.type === 'MeshStandardMaterial') standardMaterials++;
          }
        }
      });

      // Zero MeshStandardMaterial avoids compiling the heavy PBR shader for a handful of meshes
      expect(standardMaterials).toBe(0);
      // Batched cab, station, door, bulkhead, and prop meshes stay well below the 858 pre-optimization baseline
      expect(drawCalls).toBeLessThanOrEqual(665);
      expect(geos.size).toBeLessThanOrEqual(520);

      // Hot-loop accessors reuse their backing arrays instead of allocating per frame
      const t1 = builder.getActiveTargets(0);
      const t2 = builder.getActiveTargets(0);
      expect(t1).toBe(t2);
      const p1 = builder.getAllPassengers();
      const p2 = builder.getAllPassengers();
      expect(p1).toBe(p2);
      expect(p1.length).toBeGreaterThan(0);

      // Software WebGL probe returns a boolean gracefully even without a real WebGL context
      expect(typeof probeSoftwareWebGL()).toBe('boolean');

      builder.dispose();
    } finally {
      restore();
    }
  });
});
