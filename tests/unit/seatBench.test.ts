import { test } from 'bun:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  SEAT_PALETTE,
  SEAT_PATTERN,
  addR160BenchBay,
  buildBenchGeometry,
  createSeatMaterial,
  createSingleSeatShell,
} from '../../src/graphics/seatBench';
import { Parts } from '../../src/graphics/astraGeometry';

function withCanvasMock<T>(fn: () => T): T {
  const hadDocument = typeof document !== 'undefined';
  const previous = hadDocument ? document : undefined;
  if (!hadDocument || typeof document.createElement !== 'function') {
    const ctx = new Proxy(Object.create(null), {
      get(_t, prop) {
        if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => ctx;
        return () => undefined;
      },
      set() {
        return true;
      },
    });
    const canvas = () => ({ width: 16, height: 16, getContext: () => ctx });
    (globalThis as unknown as { document: { createElement: () => ReturnType<typeof canvas> } }).document = {
      createElement: () => canvas(),
    };
  }
  try {
    return fn();
  } finally {
    if (hadDocument) {
      (globalThis as unknown as { document: Document }).document = previous as Document;
    } else {
      delete (globalThis as unknown as { document?: Document }).document;
    }
  }
}

test('buildBenchGeometry builds a continuous watertight R160 bench with closed end caps', () => {
  const len = 3.98;
  const geo = buildBenchGeometry(len, 8, 6);
  const pos = geo.getAttribute('position');
  const nrm = geo.getAttribute('normal');
  const uv = geo.getAttribute('uv');
  assert.ok(pos && nrm && uv, 'bench has position, normal, and uv attributes');
  assert.equal(pos.count, nrm.count);
  assert.equal(pos.count, uv.count);

  let minZ = Infinity;
  let maxZ = -Infinity;
  let negZCapVerts = 0;
  let posZCapVerts = 0;
  let panVerts = 0;
  let panUpVerts = 0;
  let lipVerts = 0;
  let lipOutVerts = 0;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = nrm.getX(i);
    const ny = nrm.getY(i);
    const nz = nrm.getZ(i);
    assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z), 'finite positions');
    assert.ok(Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz), 'finite normals');

    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;

    if (Math.abs(z + len / 2) < 1e-4 && nz < -0.95) negZCapVerts++;
    if (Math.abs(z - len / 2) < 1e-4 && nz > 0.95) posZCapVerts++;

    if (Math.abs(z) < len / 2 - 0.05) {
      if (x > 0.48 && x < 0.56 && y > 0.47) {
        panVerts++;
        if (ny > 0.6) panUpVerts++;
      }
      if (x > 0.56) {
        lipVerts++;
        if (nx > 0.5) lipOutVerts++;
      }
    }
  }

  assert.ok(Math.abs(minZ + len / 2) < 1e-4, `minZ=${minZ}`);
  assert.ok(Math.abs(maxZ - len / 2) < 1e-4, `maxZ=${maxZ}`);
  assert.ok(negZCapVerts >= 15, `closed -Z end cap vertices: ${negZCapVerts}`);
  assert.ok(posZCapVerts >= 15, `closed +Z end cap vertices: ${posZCapVerts}`);
  assert.ok(panVerts > 20, `seat pan vertices: ${panVerts}`);
  assert.equal(panUpVerts, panVerts, 'entire seat pan faces upward');
  assert.ok(lipVerts > 20, `bullnose lip vertices: ${lipVerts}`);
  assert.equal(lipOutVerts, lipVerts, 'entire bullnose lip faces into aisle');
  geo.dispose();
});

test('createSingleSeatShell preserves solid closed ends and subtle contour relief', () => {
  const geo = createSingleSeatShell(10);
  const pos = geo.getAttribute('position');
  let panCenterY = Infinity;
  let panEdgeY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (Math.abs(x - 0.44) < 0.01 && y > 0.45) {
      if (Math.abs(z) < 0.03) panCenterY = Math.min(panCenterY, y);
      if (Math.abs(Math.abs(z) - 0.231) < 0.01) panEdgeY = Math.max(panEdgeY, y);
    }
  }
  assert.ok(panEdgeY > panCenterY + 0.002, `expected subtle pan contour dip: edge=${panEdgeY} center=${panCenterY}`);
  assert.ok(panCenterY > 0.468, `seat pan stays near hip height: ${panCenterY}`);
  geo.dispose();
});

test('createSeatMaterial preserves the original warm orange/amber/ochre palette on a semi-gloss fiberglass map', () => {
  withCanvasMock(() => {
    assert.deepEqual([...SEAT_PALETTE], ['#cc6428', '#d58934', '#e5ab48', '#c66b2d']);
    assert.deepEqual([...SEAT_PATTERN], [0, 1, 2, 2, 1, 0, 3, 1]);
    const std = createSeatMaterial('standard') as THREE.MeshStandardMaterial;
    const ph = createSeatMaterial('phong') as THREE.MeshPhongMaterial;
    assert.equal(std.color.getHex(), 0xffffff);
    assert.equal(ph.color.getHex(), 0xffffff);
    assert.ok(std.map instanceof THREE.CanvasTexture);
    assert.strictEqual(std.map, ph.map, 'shares cached procedural fiberglass texture');
    assert.ok(std.roughness >= 0.2 && std.roughness <= 0.35, `semi-gloss roughness ${std.roughness}`);
    assert.ok(std.metalness <= 0.1, `fiberglass stays dielectric, metalness ${std.metalness}`);
    assert.ok(ph.shininess >= 55 && ph.shininess <= 90, `semi-gloss shininess ${ph.shininess}`);
    std.dispose();
    ph.dispose();
  });
});

test('addR160BenchBay builds bench, heater riser louvers, and steel dividers without encroaching aisle', () => {
  withCanvasMock(() => {
    const parts = new Parts();
    const seatMat = createSeatMaterial('standard');
    const brushed = new THREE.MeshLambertMaterial({ color: '#c3c4b9' });
    const trim = new THREE.MeshLambertMaterial({ color: '#a9aaa1' });
    const chrome = new THREE.MeshLambertMaterial({ color: '#e2e4df' });
    const dark = new THREE.MeshLambertMaterial({ color: '#353933' });
    const rubber = new THREE.MeshLambertMaterial({ color: '#252a27' });

    const benchGeo = addR160BenchBay(parts, {
      side: -1,
      start: -2.11,
      end: 2.11,
      seatMat,
      brushed,
      trim,
      chrome,
      dark,
      rubber,
    });

    const merged = parts.batch(false);
    benchGeo.dispose();

    const box = new THREE.Box3().setFromObject(merged);
    // Side = -1 sits along x = -1.60; bench + stanchion base collar (-0.995 + 0.061) stay clear of the ±0.72m aisle
    assert.ok(box.max.x <= -0.90, `bench bay stays clear of center aisle, max.x=${box.max.x}`);
    assert.ok(box.min.y <= 0.02, `dividers and toe-kick ground to floor, min.y=${box.min.y}`);
    assert.ok(merged.children.length >= 5, `contains fiberglass bench, steel, trim, dark, rubber, chrome meshes`);

    seatMat.dispose();
    brushed.dispose();
    trim.dispose();
    chrome.dispose();
    dark.dispose();
    rubber.dispose();
  });
});
