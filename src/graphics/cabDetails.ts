/**
 * Procedural NYC subway operator cabs (Cars A & C) and interior hardware details
 * (doorway tread plates, bulkhead intercoms, decorative emergency brake housings).
 *
 * Strictly zero PointLights are created here so the scene stays inside the 6-light budget
 * enforced by e2e/perf.spec.ts. All glowing console gauges, headlights, and rear marker lights
 * use MeshBasicMaterial / emissive materials and cached canvas textures.
 */
import * as THREE from 'three';
import { mergeStaticChildren } from './staticBatch';

export interface OperatorCabHandle {
  group: THREE.Group;
  /** Optional dim silhouette standing inside the cab behind the observation glass (for Phase 4 ambient horror). */
  shadowFigure: THREE.Group;
  /** Exterior headlight cones (lead cab only) so graphics quality / open-air can scale or toggle them cleanly. */
  headlightCones: THREE.Mesh[];
  dispose: () => void;
}

export interface OperatorCabOptions {
  side: 'lead' | 'rear';
  /** Local X position of the cab partition wall (Car A: -28.5, Car C: +28.5). */
  x: number;
  brushedTex: THREE.Texture;
  consoleTex: THREE.Texture;
  signTex: THREE.Texture;
  intercomTex: THREE.Texture;
}

/**
 * Builds a recessed stainless-steel NYC operator cab bulkhead with observation window,
 * dim interior console/gauges/master controller, front windshield, exterior headlights or
 * rear red marker lights, and an initially hidden ambient silhouette behind the cab glass.
 */
export function buildOperatorCab(opts: OperatorCabOptions): OperatorCabHandle {
  const { side, x, brushedTex, consoleTex, signTex, intercomTex } = opts;
  const group = new THREE.Group();
  group.name = side === 'lead' ? 'operator-cab-lead' : 'operator-cab-rear';
  group.position.set(x, 0, 0);

  // Direction pointing INTO the cab chamber (away from passenger cabin): -1 for Car A, +1 for Car C.
  const outDir = side === 'lead' ? -1 : 1;
  // Direction facing BACK into the passenger cabin: +1 for Car A, -1 for Car C.
  const inDir = -outDir;
  const faceCabinRotY = inDir > 0 ? Math.PI / 2 : -Math.PI / 2;

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  const mSteel = trackMat(
    new THREE.MeshLambertMaterial({ color: 0xbec2be, map: brushedTex }),
  );
  const mTrim = trackMat(new THREE.MeshLambertMaterial({ color: 0x3b3f3d }));
  const mDarkShell = trackMat(new THREE.MeshLambertMaterial({ color: 0x1b1e1c }));
  const mDesk = trackMat(new THREE.MeshLambertMaterial({ color: 0x2a2e2c }));
  const mChrome = trackMat(
    new THREE.MeshPhongMaterial({ color: 0xd0d4d0, specular: 0x8d918d, shininess: 75 }),
  );
  const mGlass = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x2a3632,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const mConsoleFace = trackMat(new THREE.MeshBasicMaterial({ map: consoleTex }));
  const mSign = trackMat(new THREE.MeshBasicMaterial({ map: signTex }));
  const mIntercom = trackMat(new THREE.MeshBasicMaterial({ map: intercomTex }));

  const addBox = (
    w: number,
    h: number,
    d: number,
    px: number,
    py: number,
    pz: number,
    mat: THREE.Material,
  ) => {
    const mesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, h, d)), mat);
    mesh.position.set(px, py, pz);
    group.add(mesh);
    return mesh;
  };

  // --- 1. Passenger-facing stainless-steel bulkhead wall around the cab doorway & observation window ---
  // Left & right full-height partition panels (leaving center [-0.46..+0.46] for recessed cab door)
  addBox(0.08, 2.48, 1.08, 0, 1.24, -1.0, mSteel);
  addBox(0.08, 2.48, 1.08, 0, 1.24, 1.0, mSteel);
  // Upper transom panel above the cab doorway
  addBox(0.08, 0.46, 0.94, 0, 2.25, 0, mSteel);

  // Dark rubber/steel doorway jamb frame
  addBox(0.11, 2.04, 0.05, inDir * 0.01, 1.02, -0.46, mTrim);
  addBox(0.11, 2.04, 0.05, inDir * 0.01, 1.02, 0.46, mTrim);
  addBox(0.11, 0.06, 0.96, inDir * 0.01, 2.02, 0, mTrim);

  // Recessed cab door leaf (stepped slightly into the cab so it reads as a real recessed doorway)
  const doorX = outDir * 0.05;
  // Lower door body (up to y = 1.05) + upper door rail (y = 1.78..2.02) + left/right stiles around observation glass
  addBox(0.05, 1.06, 0.86, doorX, 0.53, 0, mSteel);
  addBox(0.05, 0.24, 0.86, doorX, 1.9, 0, mSteel);
  addBox(0.05, 0.76, 0.2, doorX, 1.43, -0.33, mSteel);
  addBox(0.05, 0.76, 0.2, doorX, 1.43, 0.33, mSteel);

  // Rubber window gasket & semi-transparent observation glazing (y = 1.06..1.78, z = -0.23..+0.23)
  addBox(0.065, 0.035, 0.49, doorX, 1.77, 0, mTrim);
  addBox(0.065, 0.035, 0.49, doorX, 1.07, 0, mTrim);
  addBox(0.065, 0.72, 0.035, doorX, 1.42, -0.235, mTrim);
  addBox(0.065, 0.72, 0.035, doorX, 1.42, 0.235, mTrim);

  const obsGlass = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.44, 0.67)), mGlass);
  obsGlass.position.set(doorX, 1.42, 0);
  obsGlass.rotation.y = faceCabinRotY;
  group.add(obsGlass);

  // Side cab-partition narrow lookout window on the operator side (z = -0.92)
  addBox(0.1, 0.04, 0.56, 0, 1.76, -0.92, mTrim);
  addBox(0.1, 0.04, 0.56, 0, 1.18, -0.92, mTrim);
  const sideObsGlass = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.5, 0.54)), mGlass);
  sideObsGlass.position.set(inDir * 0.045, 1.47, -0.92);
  sideObsGlass.rotation.y = faceCabinRotY;
  group.add(sideObsGlass);

  // Stainless kickplate, lock escutcheon, and recessed door handle on cabin side
  addBox(0.015, 0.26, 0.8, doorX + inDir * 0.032, 0.14, 0, mTrim);
  addBox(0.025, 0.16, 0.06, doorX + inDir * 0.035, 0.98, 0.34, mChrome);
  const lockCyl = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 0.025, 8)), mTrim);
  lockCyl.rotation.z = Math.PI / 2;
  lockCyl.position.set(doorX + inDir * 0.048, 1.02, 0.34);
  group.add(lockCyl);

  // "AUTHORIZED PERSONNEL ONLY" enamel placard on the cab door
  const signMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.44, 0.175)), mSign);
  signMesh.position.set(doorX + inDir * 0.032, 0.86, 0);
  signMesh.rotation.y = faceCabinRotY;
  group.add(signMesh);

  // Decorative bulkhead passenger intercom plate on right partition wall (z = +0.94)
  addBox(0.025, 0.34, 0.22, inDir * 0.048, 1.38, 0.94, mTrim);
  const intercomFace = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.19, 0.3)), mIntercom);
  intercomFace.position.set(inDir * 0.064, 1.38, 0.94);
  intercomFace.rotation.y = faceCabinRotY;
  group.add(intercomFace);

  // --- 2. Dim stylized operator cab interior chamber (behind the partition, 1.45m deep) ---
  const cabDepth = 1.45;
  const cabMidX = outDir * (cabDepth * 0.5 + 0.06);
  // Floor, ceiling, and side enclosures
  addBox(cabDepth, 0.08, 2.96, cabMidX, -0.02, 0, mDarkShell);
  addBox(cabDepth, 0.08, 2.96, cabMidX, 2.46, 0, mDarkShell);
  addBox(cabDepth, 2.48, 0.08, cabMidX, 1.24, -1.48, mDarkShell);
  addBox(cabDepth, 2.48, 0.08, cabMidX, 1.24, 1.48, mDarkShell);

  // Front cab nose bulkhead with recessed windshield looking out into the dark tunnel
  const noseX = outDir * (cabDepth + 0.06);
  addBox(0.08, 1.05, 2.96, noseX, 0.52, 0, mDarkShell);
  addBox(0.08, 0.56, 2.96, noseX, 2.2, 0, mDarkShell);
  addBox(0.08, 0.92, 0.42, noseX, 1.48, -1.27, mDarkShell);
  addBox(0.08, 0.92, 0.42, noseX, 1.48, 1.27, mDarkShell);
  addBox(0.09, 0.92, 0.14, noseX, 1.48, 0, mTrim); // windshield center mullion
  const windshield = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(2.12, 0.86)), mGlass);
  windshield.position.set(noseX, 1.48, 0);
  windshield.rotation.y = faceCabinRotY;
  group.add(windshield);

  // Stylized operator console desk & angled backlit instrument cluster
  const consoleX = outDir * 1.16;
  addBox(0.46, 0.86, 1.38, consoleX, 0.43, -0.35, mDesk);
  const consolePanel = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.18, 0.36)), mConsoleFace);
  consolePanel.position.set(consoleX + inDir * 0.14, 0.95, -0.35);
  consolePanel.rotation.y = faceCabinRotY;
  consolePanel.rotation.x = -0.35;
  group.add(consolePanel);

  // Master controller throttle handle & brake valve stand
  const throttleBase = addBox(0.16, 0.12, 0.16, consoleX + inDir * 0.05, 0.92, -0.78, mTrim);
  throttleBase.rotation.z = inDir * 0.1;
  const throttleStick = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.014, 0.018, 0.28, 8)), mChrome);
  throttleStick.position.set(consoleX + inDir * 0.08, 1.08, -0.78);
  throttleStick.rotation.z = inDir * 0.25;
  group.add(throttleStick);

  const throttleKnob = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.12, 8)), mTrim);
  throttleKnob.rotation.x = Math.PI / 2;
  throttleKnob.position.set(consoleX + inDir * 0.11, 1.2, -0.78);
  group.add(throttleKnob);

  // Operator seat pedestal + backrest inside the cab
  const seatX = outDir * 0.68;
  const ped = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.05, 0.08, 0.56, 8)), mTrim);
  ped.position.set(seatX, 0.28, -0.35);
  group.add(ped);
  addBox(0.38, 0.08, 0.42, seatX, 0.58, -0.35, mDesk);
  addBox(0.08, 0.42, 0.4, seatX + inDir * 0.17, 0.8, -0.35, mDesk);

  // --- 3. Exterior headlights (Car A lead) or red marker lights (Car C rear) ---
  const headlightCones: THREE.Mesh[] = [];
  const extX = noseX + outDir * 0.05;
  if (side === 'lead') {
    const mHeadlamp = trackMat(new THREE.MeshBasicMaterial({ color: 0xfff1cc }));
    const mBeam = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffe4aa,
        transparent: true,
        opacity: 0.055,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    const beamGeo = trackGeo(new THREE.ConeGeometry(1.55, 11, 14, 1, true));
    for (const lz of [-0.72, 0.72]) {
      const lamp = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 12)), mHeadlamp);
      lamp.rotation.z = Math.PI / 2;
      lamp.position.set(extX, 0.74, lz);
      group.add(lamp);

      const cone = new THREE.Mesh(beamGeo, mBeam);
      cone.rotation.z = -Math.PI / 2;
      cone.position.set(extX + outDir * 5.5, 0.72, lz);
      group.add(cone);
      headlightCones.push(cone);
    }
  } else {
    const mMarkerRed = trackMat(new THREE.MeshBasicMaterial({ color: 0xd93426 }));
    const mMarkerHalo = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xc92a1d,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    for (const lz of [-0.88, 0.88]) {
      const marker = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 0.13, 0.16)), mMarkerRed);
      marker.position.set(extX, 2.08, lz);
      group.add(marker);

      const halo = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.45, 0.45)), mMarkerHalo);
      halo.position.set(extX + outDir * 0.04, 2.08, lz);
      halo.rotation.y = outDir > 0 ? Math.PI / 2 : -Math.PI / 2;
      group.add(halo);
    }
  }

  // --- 4. Hidden ambient shadow silhouette behind the cab observation glass (driven by Phase 4) ---
  const shadowFigure = new THREE.Group();
  shadowFigure.name = `${group.name}-shadow`;
  shadowFigure.visible = false;
  const mShadow = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x090b0a,
      transparent: true,
      opacity: 0.88,
    }),
  );
  const sTorso = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.22, 0.72, 0.38)), mShadow);
  sTorso.position.set(outDir * 0.42, 1.05, 0.02);
  const sHead = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.24, 0.19)), mShadow);
  sHead.position.set(outDir * 0.42, 1.56, 0.02);
  shadowFigure.add(sTorso, sHead);
  group.add(shadowFigure);

  // Batch all static cab bulkhead, interior chamber, desk, and exterior fixture meshes by material
  // while leaving shadowFigure and headlightCones untouched for dynamic ambient horror and quality toggles.
  mergeStaticChildren(group, {
    skip: new Set<THREE.Object3D>([shadowFigure, ...headlightCones]),
    trackedGeos: geos,
  });

  return {
    group,
    shadowFigure,
    headlightCones,
    dispose: () => {
      group.removeFromParent();
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

export interface CarHardwareOptions {
  /** Local X coordinates of the doorway centers along this car. */
  doorXs: readonly number[];
  /** Local X positions of bulkheads that get decorative intercom/emergency boxes (e.g. [-11.9, 11.9]). */
  bulkheadXs: ReadonlyArray<{ x: number; inwardDir: 1 | -1 }>;
  /** Floor Y height for flush doorway tread plates. */
  floorY?: number;
  /** Half-width to doorway threshold (near/far walls). */
  wallZ?: number;
  treadTex: THREE.Texture;
  intercomTex: THREE.Texture;
  emergencyTex: THREE.Texture;
}

export interface CarHardwareHandle {
  group: THREE.Group;
  dispose: () => void;
}

/**
 * Adds flush aluminum doorway threshold tread plates and decorative bulkhead hardware
 * (passenger intercoms & red emergency brake housings) without protruding into the aisle.
 */
export function buildCarInteriorHardware(opts: CarHardwareOptions): CarHardwareHandle {
  const {
    doorXs,
    bulkheadXs,
    floorY = 0.008,
    wallZ = 1.46,
    treadTex,
    intercomTex,
    emergencyTex,
  } = opts;
  const group = new THREE.Group();
  group.name = 'car-interior-hardware';

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  const treadGeo = trackGeo(new THREE.BoxGeometry(1.42, 0.012, 0.22));
  const treadMat = trackMat(new THREE.MeshLambertMaterial({ color: 0xa6aaa7, map: treadTex }));
  const housingGeo = trackGeo(new THREE.BoxGeometry(0.028, 0.34, 0.22));
  const housingMat = trackMat(new THREE.MeshLambertMaterial({ color: 0x353937 }));
  const plateGeo = trackGeo(new THREE.PlaneGeometry(0.19, 0.3));
  const intercomMat = trackMat(new THREE.MeshBasicMaterial({ map: intercomTex }));
  const emergencyMat = trackMat(new THREE.MeshBasicMaterial({ map: emergencyTex }));

  // Flush doorway threshold tread plates at every side door bay
  for (const dx of doorXs) {
    for (const side of [-1, 1] as const) {
      const plate = new THREE.Mesh(treadGeo, treadMat);
      plate.position.set(dx, floorY, side * wallZ);
      group.add(plate);
    }
  }

  // Bulkhead passenger intercom (left panel, z = -0.95) & emergency brake box (right panel, z = +0.95)
  for (const { x, inwardDir } of bulkheadXs) {
    const faceRotY = inwardDir > 0 ? Math.PI / 2 : -Math.PI / 2;
    const bx = x + inwardDir * 0.044;
    const fx = x + inwardDir * 0.06;

    const icBox = new THREE.Mesh(housingGeo, housingMat);
    icBox.position.set(bx, 1.38, -0.95);
    const icFace = new THREE.Mesh(plateGeo, intercomMat);
    icFace.position.set(fx, 1.38, -0.95);
    icFace.rotation.y = faceRotY;

    const emBox = new THREE.Mesh(housingGeo, housingMat);
    emBox.position.set(bx, 1.38, 0.95);
    const emFace = new THREE.Mesh(plateGeo, emergencyMat);
    emFace.position.set(fx, 1.38, 0.95);
    emFace.rotation.y = faceRotY;

    group.add(icBox, icFace, emBox, emFace);
  }

  mergeStaticChildren(group, { trackedGeos: geos });

  return {
    group,
    dispose: () => {
      group.removeFromParent();
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
