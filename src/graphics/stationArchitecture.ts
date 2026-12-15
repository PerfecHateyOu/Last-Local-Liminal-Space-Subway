/**
 * Modular NYC Station Architectural Kits & Floor Environmental Layer (Phase 5).
 *
 * - 4 distinct NYC IND/BMT station archetypes mounted onto each StationObject:
 *   1. `hoyt`     — Hoyt–Schermerhorn cavern outer-track steel archways & divider rail
 *   2. `local`    — Brooklyn Local structural cross-beams & tiled wall alcove trim
 *   3. `transfer` — Metropolitan Av vaulted L-line transfer portal & slate sign bridge
 *   4. `terminus` — Court Sq escalator canopy, lower-level chain-link gate & emergency hatch frame
 * - Floor environmental storytelling layer inside Car B:
 *   - Folded floor newspapers whose headline/dateline evolve across Acts I, II, III
 *   - Scuffed vinyl door-threshold wear decals (polygonOffset enabled, zero Z-fighting)
 *
 * Performance & Test Contracts:
 * - Strictly ZERO PointLights added.
 * - Uses InstancedMesh for repeated steel ribs/slats.
 * - Exposes explicit `dispose()` releasing every geometry, material, and canvas texture.
 */
import * as THREE from 'three';
import { t } from '../i18n';
import { mergeStaticChildren } from './staticBatch';

export type StationArchetype = 'hoyt' | 'local' | 'transfer' | 'terminus';

/** Maps any G / L / 7 station display name to its modular architectural archetype. */
export function archetypeForStation(stationName: string): StationArchetype {
  const s = stationName.toLowerCase();
  if (s.includes('hoyt') || s.includes('8 av') || s.includes('hudson')) return 'hoyt';
  if (s.includes('court') || s.includes('canarsie') || s.includes('main st')) return 'terminus';
  if (
    s.includes('metropolitan') ||
    s.includes('union sq') ||
    s.includes('times sq') ||
    s.includes('grand central') ||
    s.includes('fulton')
  ) {
    return 'transfer';
  }
  return 'local';
}

export interface StationArchitectureHandle {
  root: THREE.Group;
  getArchetype: () => StationArchetype;
  setArchetype: (arch: StationArchetype) => void;
  setDetailLevel: (level: 'low' | 'medium' | 'high') => void;
  dispose: () => void;
}

function addInstanced(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  transforms: Array<{ x: number; y: number; z: number; rx?: number; ry?: number; rz?: number; sx?: number; sy?: number; sz?: number }>,
  dummy: THREE.Object3D
): THREE.InstancedMesh {
  const inst = new THREE.InstancedMesh(geo, mat, transforms.length);
  for (let i = 0; i < transforms.length; i++) {
    const tr = transforms[i];
    dummy.position.set(tr.x, tr.y, tr.z);
    dummy.rotation.set(tr.rx ?? 0, tr.ry ?? 0, tr.rz ?? 0);
    dummy.scale.set(tr.sx ?? 1, tr.sy ?? 1, tr.sz ?? 1);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
  inst.computeBoundingSphere();
  parent.add(inst);
  return inst;
}

function makeTransferSignTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#141715';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#e7e4dc';
  ctx.fillRect(0, 6, 256, 3);
  ctx.fillStyle = '#a7a9ac';
  ctx.beginPath();
  ctx.arc(30, 36, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#111111';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('L', 30, 37);
  ctx.fillStyle = '#f2efe7';
  ctx.font = 'bold 17px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('TRANSFER · MEZZANINE', 54, 37);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildStationArchitecture(): StationArchitectureHandle {
  const root = new THREE.Group();
  root.name = 'station-architecture';
  const dummy = new THREE.Object3D();

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  const darkSteelMat = trackMat(new THREE.MeshLambertMaterial({ color: 0x202523 }));
  const grimeConcreteMat = trackMat(new THREE.MeshLambertMaterial({ color: 0x3b3d37 }));
  const rustGateMat = trackMat(new THREE.MeshLambertMaterial({ color: 0x4b3528 }));
  const slateTrimMat = trackMat(new THREE.MeshLambertMaterial({ color: 0x5c6368, emissive: 0x111315 }));
  const hazardYellowMat = trackMat(new THREE.MeshLambertMaterial({ color: 0xb99a32, emissive: 0x1d1604 }));

  // 1. HOYT–SCHERMERHORN CAVERN KIT (abandoned outer-track steel ribs & platform divider rail)
  const hoytGroup = new THREE.Group();
  hoytGroup.name = 'station-kit-hoyt';
  const archGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.22, 1.55));
  addInstanced(
    hoytGroup,
    archGeo,
    darkSteelMat,
    [-18, -12, -6, 0, 6, 12, 18].map((x) => ({ x, y: 2.94, z: -2.02 })),
    dummy
  );
  const dividerRail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(36, 0.08, 0.06)), rustGateMat);
  dividerRail.position.set(0, 1.05, -2.18);
  hoytGroup.add(dividerRail);
  root.add(hoytGroup);

  // 2. BROOKLYN LOCAL KIT (low ceiling steel cross-beams & recessed wall alcove frames)
  const localGroup = new THREE.Group();
  localGroup.name = 'station-kit-local';
  const beamGeo = trackGeo(new THREE.BoxGeometry(0.2, 0.16, 1.1));
  addInstanced(
    localGroup,
    beamGeo,
    darkSteelMat,
    [-17.5, -12.5, -7.5, -2.5, 2.5, 7.5, 12.5, 17.5].map((x) => ({ x, y: 2.88, z: -1.95 })),
    dummy
  );
  const alcoveFrameGeo = trackGeo(new THREE.BoxGeometry(2.4, 1.5, 0.05));
  addInstanced(
    localGroup,
    alcoveFrameGeo,
    grimeConcreteMat,
    [-11, 1, 11].map((x) => ({ x, y: 1.25, z: -2.21 })),
    dummy
  );
  root.add(localGroup);

  // 3. METROPOLITAN TRANSFER KIT (vaulted mezzanine transfer portal & L-line sign bridge)
  const transferGroup = new THREE.Group();
  transferGroup.name = 'station-kit-transfer';
  const portalArch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.6, 2.45, 0.18)), grimeConcreteMat);
  portalArch.position.set(-2.2, 1.24, -2.19);
  transferGroup.add(portalArch);
  const portalVoid = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(3.4, 2.05)),
    trackMat(new THREE.MeshBasicMaterial({ color: 0x090b0a }))
  );
  portalVoid.position.set(-2.2, 1.05, -2.09);
  transferGroup.add(portalVoid);

  const transferTex = makeTransferSignTexture();
  if (transferTex) texs.push(transferTex);
  const transferSignMat = trackMat(
    transferTex
      ? new THREE.MeshBasicMaterial({ map: transferTex })
      : new THREE.MeshBasicMaterial({ color: 0x8e9398 })
  );
  const signBridge = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(2.2, 0.55)), transferSignMat);
  signBridge.position.set(-2.2, 2.48, -2.06);
  transferGroup.add(signBridge);
  const transferRibs = trackGeo(new THREE.BoxGeometry(0.14, 0.24, 1.2));
  addInstanced(
    transferGroup,
    transferRibs,
    slateTrimMat,
    [-16, -8, 0, 8, 16].map((x) => ({ x, y: 2.86, z: -1.96 })),
    dummy
  );
  root.add(transferGroup);

  // 4. COURT SQ TERMINUS KIT (escalator bank canopy, lower-level chain-link gate & emergency hatch)
  const terminusGroup = new THREE.Group();
  terminusGroup.name = 'station-kit-terminus';
  // Escalator canopy frame (right end of platform)
  const canopyRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.6, 0.22, 0.85)), darkSteelMat);
  canopyRoof.position.set(7.5, 2.55, -2.02);
  canopyRoof.rotation.z = 0.22;
  terminusGroup.add(canopyRoof);
  const canopySide = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.2, 1.1, 0.08)), slateTrimMat);
  canopySide.position.set(7.5, 1.15, -2.08);
  canopySide.rotation.z = 0.22;
  terminusGroup.add(canopySide);

  // Abandoned lower-level stair gate (left end — Signal Archivist landmark)
  const gateBarsGeo = trackGeo(new THREE.BoxGeometry(0.04, 1.85, 0.04));
  addInstanced(
    terminusGroup,
    gateBarsGeo,
    rustGateMat,
    [-10.2, -9.85, -9.5, -9.15, -8.8, -8.45, -8.1, -7.75].map((x) => ({ x, y: 0.94, z: -2.14 })),
    dummy
  );
  const gateHeader = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.75, 0.14, 0.08)), hazardYellowMat);
  gateHeader.position.set(-9.0, 1.92, -2.14);
  terminusGroup.add(gateHeader);

  // Emergency surface hatch frame (center-left — Skyward Void landmark)
  const hatchFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.15, 2.15, 0.1)), rustGateMat);
  hatchFrame.position.set(0.8, 1.08, -2.18);
  terminusGroup.add(hatchFrame);
  const hatchDoor = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.92, 1.94)), darkSteelMat);
  hatchDoor.position.set(0.8, 1.08, -2.125);
  terminusGroup.add(hatchDoor);
  mergeStaticChildren(transferGroup, { trackedGeos: geos });
  mergeStaticChildren(terminusGroup, { trackedGeos: geos });
  root.add(terminusGroup);

  const kits: Record<StationArchetype, THREE.Group> = {
    hoyt: hoytGroup,
    local: localGroup,
    transfer: transferGroup,
    terminus: terminusGroup,
  };

  let activeArchetype: StationArchetype = 'local';
  let detailLevel: 'low' | 'medium' | 'high' = 'high';

  const applyVisibility = () => {
    const show = detailLevel !== 'low';
    root.visible = show;
    (Object.keys(kits) as StationArchetype[]).forEach((k) => {
      kits[k].visible = show && k === activeArchetype;
    });
  };
  applyVisibility();

  return {
    root,
    getArchetype: () => activeArchetype,
    setArchetype: (arch: StationArchetype) => {
      activeArchetype = arch;
      applyVisibility();
    },
    setDetailLevel: (level: 'low' | 'medium' | 'high') => {
      detailLevel = level;
      applyVisibility();
    },
    dispose: () => {
      root.parent?.remove(root);
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      texs.forEach((tx) => tx.dispose());
      root.clear();
    },
  };
}

export interface FloorDetailsHandle {
  group: THREE.Group;
  getAct: () => 1 | 2 | 3;
  setAct: (act: 1 | 2 | 3) => void;
  getNewspaperInfo: () => { headline: string; dateline: string; body: string };
  dispose: () => void;
}

function newspaperCopy(act: 1 | 2 | 3): { headline: string; dateline: string; body: string } {
  if (act === 1) {
    return {
      headline: t('newspapers.act1.headline'),
      dateline: t('newspapers.act1.dateline'),
      body: t('newspapers.act1.body'),
    };
  }
  if (act === 2) {
    return {
      headline: t('newspapers.act2.headline'),
      dateline: t('newspapers.act2.dateline'),
      body: t('newspapers.act2.body'),
    };
  }
  return {
    headline: t('newspapers.act3.headline'),
    dateline: t('newspapers.act3.dateline'),
    body: t('newspapers.act3.body'),
  };
}

function drawNewspaperCanvas(canvas: HTMLCanvasElement, act: 1 | 2 | 3): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { headline, dateline } = newspaperCopy(act);

  ctx.fillStyle = act === 3 ? '#cfc5ad' : '#d8d2c3';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle folded crease line
  ctx.strokeStyle = 'rgba(40, 38, 32, 0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, canvas.height / 2);
  ctx.lineTo(canvas.width, canvas.height / 2);
  ctx.stroke();

  // Masthead bar
  ctx.fillStyle = '#1b1d19';
  ctx.fillRect(12, 12, canvas.width - 24, 24);
  ctx.fillStyle = '#ece7da';
  ctx.font = 'bold 11px monospace';
  ctx.fillText(dateline.slice(0, 34), 18, 28);

  // Headline
  ctx.fillStyle = '#171916';
  ctx.font = 'bold 14px sans-serif';
  ctx.fillText(headline.slice(0, 28), 14, 56);
  ctx.fillText(headline.slice(28, 56), 14, 74);

  // Simulated text columns
  ctx.fillStyle = 'rgba(28, 30, 26, 0.55)';
  for (let row = 0; row < 6; row++) {
    const y = 94 + row * 12;
    ctx.fillRect(14, y, 104, 5);
    ctx.fillRect(132, y, 108, 5);
  }
}

/**
 * Builds scuffed vinyl door-threshold wear decals and an Act-evolving folded
 * floor newspaper inside Car B. Uses polygonOffset to prevent any Z-fighting
 * with the car floor, and adds zero PointLights.
 */
export function buildFloorNewspapersAndGrime(): FloorDetailsHandle {
  const group = new THREE.Group();
  group.name = 'car-floor-environmental-details';

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];
  const dummy = new THREE.Object3D();

  // Door-threshold scuffed wear strips near Car B side doors (-5.4, 0, +5.4)
  const grimeGeo = new THREE.PlaneGeometry(1.55, 0.62);
  geos.push(grimeGeo);
  const grimeMat = new THREE.MeshLambertMaterial({
    color: 0x262825,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  mats.push(grimeMat);

  addInstanced(
    group,
    grimeGeo,
    grimeMat,
    [
      { x: -5.4, y: 0.004, z: -0.92, rx: -Math.PI / 2 },
      { x: 0.0, y: 0.004, z: -0.92, rx: -Math.PI / 2 },
      { x: 5.4, y: 0.004, z: -0.92, rx: -Math.PI / 2 },
      { x: -5.4, y: 0.004, z: 0.92, rx: -Math.PI / 2 },
      { x: 5.4, y: 0.004, z: 0.92, rx: -Math.PI / 2 },
    ],
    dummy
  );

  // Act-evolving folded newspaper resting near the Car B aisle edge (x = -2.2, z = 0.22)
  let currentAct: 1 | 2 | 3 = 1;
  let paperCanvas: HTMLCanvasElement | null = null;
  let paperTex: THREE.CanvasTexture | null = null;

  if (typeof document !== 'undefined') {
    paperCanvas = document.createElement('canvas');
    paperCanvas.width = 256;
    paperCanvas.height = 180;
    drawNewspaperCanvas(paperCanvas, 1);
    paperTex = new THREE.CanvasTexture(paperCanvas);
    paperTex.colorSpace = THREE.SRGBColorSpace;
    texs.push(paperTex);
  }

  const paperGeo = new THREE.PlaneGeometry(0.38, 0.27);
  geos.push(paperGeo);
  const paperMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    ...(paperTex ? { map: paperTex } : {}),
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  mats.push(paperMat);

  const paperMesh = new THREE.Mesh(paperGeo, paperMat);
  paperMesh.name = 'car-floor-newspaper';
  paperMesh.rotation.set(-Math.PI / 2, 0, 0.34);
  paperMesh.position.set(-2.35, 0.006, 0.28);
  group.add(paperMesh);

  return {
    group,
    getAct: () => currentAct,
    setAct: (act: 1 | 2 | 3) => {
      if (currentAct === act) return;
      currentAct = act;
      if (paperCanvas && paperTex) {
        drawNewspaperCanvas(paperCanvas, act);
        paperTex.needsUpdate = true;
      }
    },
    getNewspaperInfo: () => newspaperCopy(currentAct),
    dispose: () => {
      group.parent?.remove(group);
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      texs.forEach((tx) => tx.dispose());
      group.clear();
    },
  };
}
