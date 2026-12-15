/**
 * 3D World Props for the Emergency Alert System (EAS) encounters.
 *
 * Ultra-lean batched geometry (zero PointLights, zero MeshStandardMaterial,
 * only 6 total meshes across the entire car) so performance stays strictly
 * within the mobile & desktop optimization budgets.
 */
import * as THREE from 'three';
import { mergeStaticChildren } from './staticBatch';

export interface EasWorldPropsHandle {
  group: THREE.Group;
  /** The unmanifested 14th passenger standing at Car B's far end in Phase 3–4. */
  strangerGroup: THREE.Group;
  strangerHead: THREE.Mesh;
  /** Pitch-black window occlusion strip covering Car B windows in Phase 3–4. */
  windowBlackout: THREE.Mesh;
  /** Hidden entity pressed against the blackened glass if the player breaks "Do not look outside". */
  windowEntityGroup: THREE.Group;
  /** Tiny red emergency-alert phone screen that remains lit on one passenger's phone in aftermath. */
  lingeringPhone: THREE.Mesh;
  /** Lightweight Object3D anchors at Car B's LED destination displays for Polaroid framing detection. */
  ledDisplayAnchors: THREE.Object3D[];
  /** Update visibility and subtle animation each frame. */
  update: (opts: {
    windowsBlack: boolean;
    strangerVisible: boolean;
    strangerApproached: boolean;
    windowEntityVisible: boolean;
    windowEntityX: number;
    lingeringPhoneAlert: boolean;
    time: number;
  }) => void;
  dispose: () => void;
}

function createAlertPhoneTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const c = document.createElement('canvas');
  c.width = 96;
  c.height = 160;
  const ctx = c.getContext?.('2d');
  if (ctx) {
    ctx.fillStyle = '#1c0505';
    ctx.fillRect(0, 0, 96, 160);
    ctx.fillStyle = '#d92626';
    ctx.fillRect(4, 6, 88, 28);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('EMERGENCY', 48, 24);
    ctx.fillStyle = '#ff6b6b';
    ctx.font = 'bold 11px monospace';
    ctx.fillText('02:47 AM', 48, 54);
    ctx.fillStyle = '#f2dede';
    ctx.font = '9px sans-serif';
    ctx.fillText('CIVIL ALERT', 48, 78);
    ctx.fillText('14 ABOARD', 48, 96);
    ctx.fillText('SHOULD BE 13', 48, 114);
    ctx.strokeStyle = '#ff3b30';
    ctx.lineWidth = 2;
    ctx.strokeRect(5, 5, 86, 150);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildEasWorldProps(opts: {
  carB: THREE.Group;
  registerTarget: (root: THREE.Object3D, tid: string, label: string, keep?: () => boolean) => void;
}): EasWorldPropsHandle {
  const group = new THREE.Group();
  group.name = 'eas-world-props';
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];

  // 1) 14th Unauthorized Passenger standing at Car B's far end (x = -10.45, facing +X)
  const strangerGroup = new THREE.Group();
  strangerGroup.name = 'eas-fourteenth-passenger';
  strangerGroup.position.set(-10.45, 0, 0.04);
  strangerGroup.rotation.y = Math.PI / 2;
  strangerGroup.visible = false;

  const coatMat = new THREE.MeshLambertMaterial({ color: 0x101214 });
  const skinMat = new THREE.MeshLambertMaterial({ color: 0x8f8a82 });
  mats.push(coatMat, skinMat);

  const bodyParts = new THREE.Group();
  const coatGeo = new THREE.CylinderGeometry(0.18, 0.25, 1.15, 8);
  const torsoGeo = new THREE.BoxGeometry(0.42, 0.56, 0.22);
  const legGeo = new THREE.CylinderGeometry(0.065, 0.058, 0.62, 6);
  const armGeo = new THREE.CylinderGeometry(0.052, 0.045, 0.62, 6);

  const coat = new THREE.Mesh(coatGeo, coatMat);
  coat.position.set(0, 0.78, 0);
  const torso = new THREE.Mesh(torsoGeo, coatMat);
  torso.position.set(0, 1.24, 0);
  const legL = new THREE.Mesh(legGeo, coatMat);
  legL.position.set(-0.09, 0.31, 0);
  const legR = new THREE.Mesh(legGeo, coatMat);
  legR.position.set(0.09, 0.31, 0);
  const armL = new THREE.Mesh(armGeo, coatMat);
  armL.position.set(-0.24, 1.05, 0);
  const armR = new THREE.Mesh(armGeo, coatMat);
  armR.position.set(0.24, 1.05, 0);
  bodyParts.add(coat, torso, legL, legR, armL, armR);
  mergeStaticChildren(bodyParts, { trackedGeos: geos });
  coatGeo.dispose();
  torsoGeo.dispose();
  legGeo.dispose();
  armGeo.dispose();
  strangerGroup.add(bodyParts);

  const headGeo = new THREE.SphereGeometry(0.115, 10, 8);
  geos.push(headGeo);
  const strangerHead = new THREE.Mesh(headGeo, skinMat);
  strangerHead.position.set(0, 1.66, 0);
  strangerHead.scale.set(0.92, 1.08, 0.94);
  strangerGroup.add(strangerHead);
  group.add(strangerGroup);

  opts.registerTarget(strangerGroup, 'eas_stranger', 'Unlisted Passenger', () => false);

  // 2) Pitch-black window occlusion strips covering both window walls in Car B (1 batched mesh)
  const blackMat = new THREE.MeshBasicMaterial({
    color: 0x010202,
    side: THREE.DoubleSide,
  });
  mats.push(blackMat);
  const blackGroup = new THREE.Group();
  const paneStripGeo = new THREE.PlaneGeometry(23.1, 1.02);
  const farStrip = new THREE.Mesh(paneStripGeo, blackMat);
  farStrip.position.set(0, 1.4, -1.615);
  const nearStrip = new THREE.Mesh(paneStripGeo, blackMat);
  nearStrip.position.set(0, 1.4, 1.615);
  blackGroup.add(farStrip, nearStrip);
  mergeStaticChildren(blackGroup, { trackedGeos: geos });
  paneStripGeo.dispose();
  const windowBlackout = blackGroup.children[0] as THREE.Mesh;
  windowBlackout.visible = false;
  windowBlackout.name = 'eas-window-blackout';
  group.add(windowBlackout);

  // 3) Hidden exterior entity appearing right against the blackened far window when player peeks
  const windowEntityGroup = new THREE.Group();
  windowEntityGroup.name = 'eas-window-entity';
  windowEntityGroup.position.set(0, 1.38, -1.585);
  windowEntityGroup.visible = false;

  const entityFaceMat = new THREE.MeshBasicMaterial({
    color: 0xc9cfc4,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });
  const entityEyeMat = new THREE.MeshBasicMaterial({ color: 0x050605 });
  mats.push(entityFaceMat, entityEyeMat);

  const faceGeo = new THREE.PlaneGeometry(0.24, 0.34);
  geos.push(faceGeo);
  const faceMesh = new THREE.Mesh(faceGeo, entityFaceMat);
  windowEntityGroup.add(faceMesh);

  const eyesGroup = new THREE.Group();
  const eyeGeo = new THREE.PlaneGeometry(0.042, 0.022);
  const eyeL = new THREE.Mesh(eyeGeo, entityEyeMat);
  eyeL.position.set(-0.052, 0.04, 0.004);
  const eyeR = new THREE.Mesh(eyeGeo, entityEyeMat);
  eyeR.position.set(0.052, 0.04, 0.004);
  const mouth = new THREE.Mesh(eyeGeo, entityEyeMat);
  mouth.position.set(0, -0.07, 0.004);
  mouth.scale.set(1.3, 1.5, 1);
  eyesGroup.add(eyeL, eyeR, mouth);
  mergeStaticChildren(eyesGroup, { trackedGeos: geos });
  eyeGeo.dispose();
  windowEntityGroup.add(eyesGroup);
  group.add(windowEntityGroup);

  // 4) Lingering red emergency alert phone screen on a seated Car B passenger in aftermath
  const phoneTex = createAlertPhoneTexture();
  if (phoneTex) texs.push(phoneTex);
  const phoneMat = new THREE.MeshBasicMaterial({
    color: 0xff5a52,
    ...(phoneTex ? { map: phoneTex } : {}),
  });
  mats.push(phoneMat);
  const phoneGeo = new THREE.PlaneGeometry(0.075, 0.135);
  geos.push(phoneGeo);
  const lingeringPhone = new THREE.Mesh(phoneGeo, phoneMat);
  lingeringPhone.name = 'eas-lingering-phone';
  lingeringPhone.position.set(-2.35, 0.96, -0.88);
  lingeringPhone.rotation.set(-0.62, 0.25, 0.08);
  lingeringPhone.visible = false;
  group.add(lingeringPhone);

  // 5) Zero-draw-call Object3D anchors at Car B's LED destination displays for Polaroid framing
  const ledDisplayAnchors: THREE.Object3D[] = [];
  const ledPositions: Array<[number, number, number]> = [
    [-11.72, 2.24, 0],
    [11.72, 2.24, 0],
    [-8.45, 2.21, -1.48],
    [-2.85, 2.21, -1.48],
    [2.85, 2.21, -1.48],
    [8.45, 2.21, -1.48],
    [-8.45, 2.21, 1.48],
    [-2.85, 2.21, 1.48],
    [2.85, 2.21, 1.48],
    [8.45, 2.21, 1.48],
  ];
  for (let i = 0; i < ledPositions.length; i++) {
    const a = new THREE.Object3D();
    a.position.set(ledPositions[i][0], ledPositions[i][1], ledPositions[i][2]);
    group.add(a);
    ledDisplayAnchors.push(a);
  }

  opts.carB.add(group);

  return {
    group,
    strangerGroup,
    strangerHead,
    windowBlackout,
    windowEntityGroup,
    lingeringPhone,
    ledDisplayAnchors,
    update(state) {
      windowBlackout.visible = state.windowsBlack;
      strangerGroup.visible = state.strangerVisible;
      if (state.strangerVisible) {
        // Subtle unnatural head tilt once the player gets close
        const targetZ = state.strangerApproached ? 0.34 : 0.04 * Math.sin(state.time * 0.9);
        strangerHead.rotation.z += (targetZ - strangerHead.rotation.z) * 0.08;
      }
      windowEntityGroup.visible = state.windowEntityVisible;
      if (state.windowEntityVisible) {
        windowEntityGroup.position.x = Math.max(-9.5, Math.min(9.5, state.windowEntityX));
        entityFaceMat.opacity = 0.42 + 0.14 * Math.sin(state.time * 5.2);
      }
      lingeringPhone.visible = state.lingeringPhoneAlert;
      if (state.lingeringPhoneAlert) {
        const pulse = 0.85 + 0.15 * Math.sin(state.time * 3.2);
        phoneMat.color.setRGB(pulse, 0.32 * pulse, 0.28 * pulse);
      }
    },
    dispose() {
      group.parent?.remove(group);
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      for (const tx of texs) tx.dispose();
    },
  };
}
