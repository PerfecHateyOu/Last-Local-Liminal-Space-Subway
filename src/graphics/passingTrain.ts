/**
 * A train passing the other way on the second track.
 *
 * The far side of the tunnel (+z, behind your seat) is wide enough for a second track, with the
 * column line between. Now and then, mid-cruise, a lit four-car train rushes past the other way.
 * No real lights (the point-light budget stays as it is): the windows, headlights, and tail markers
 * are self-lit textures/materials.
 * It's ambience only. The engine never schedules it near a stop, so it can't be mistaken for the
 * arrival flicker that marks a False Stop, and its odds don't depend on what the next stop is.
 */
import * as THREE from 'three';
import { FORWARD_X } from '../constants';
import { mergeStaticChildren } from './staticBatch';

/** Center line of the second track (the column line is at z = 2.4). */
export const OTHER_TRACK_Z = 4.25;
/** The far wall, pushed out to make room for the second track. */
export const FAR_WALL_Z = 6.1;
const CARS = 4;
const CAR_LEN = 15.5;
export const PASSING_LENGTH = CARS * CAR_LEN;
/** The other train's own speed (m/s); it adds to ours as it passes. */
const OTHER_SPEED = 12;
/** Starts this far ahead and is done once its tail is this far behind (metres, not world x). */
const START_AHEAD = 70;
const END_BEHIND = 40;

function sideProfileTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 128;
  const g = c.getContext('2d')!;

  // Brushed stainless NYC subway car exterior siding
  g.fillStyle = '#3a3f3d';
  g.fillRect(0, 0, c.width, c.height);

  // Horizontal fluted lower stainless corrugation lines
  g.fillStyle = 'rgba(255,255,255,0.06)';
  for (let y = 78; y < 120; y += 6) {
    g.fillRect(0, y, c.width, 2);
  }
  // Classic dark MTA belt rail stripe
  g.fillStyle = '#1c242b';
  g.fillRect(0, 68, c.width, 8);

  const carW = c.width / CARS;
  for (let i = 0; i < CARS; i++) {
    const x0 = i * carW;

    // 3 double-door bays & 4 passenger windows per car
    for (let w = 0; w < 6; w++) {
      const slotW = (carW - 24) / 6;
      const wx = x0 + 12 + w * slotW;
      const isDoor = w === 1 || w === 4;
      const winW = slotW - 7;

      // Rubber gasket bezel
      g.fillStyle = '#161918';
      g.fillRect(wx - 2, 18, winW + 4, isDoor ? 50 : 44);

      // Warm fluorescent interior glow
      g.fillStyle = isDoor ? '#d9cfa8' : '#efe3b8';
      g.fillRect(wx, 20, winW, isDoor ? 46 : 40);

      // Door split seam
      if (isDoor) {
        g.fillStyle = '#252927';
        g.fillRect(wx + winW / 2 - 1, 18, 2, 96);
      }

      // Subtle seated commuter shadow silhouette inside select windows
      if (!isDoor && (i + w) % 2 === 0) {
        g.fillStyle = 'rgba(18, 20, 19, 0.55)';
        g.fillRect(wx + winW * 0.34, 41, winW * 0.32, 19);
        g.beginPath();
        g.arc(wx + winW * 0.5, 35, 5, 0, Math.PI * 2);
        g.fill();
      }
    }

    // Small glowing destination route LED badge above center door
    g.fillStyle = '#2b1b12';
    g.fillRect(x0 + carW * 0.44, 8, 24, 7);
    g.fillStyle = '#d98c36';
    g.fillRect(x0 + carW * 0.45, 10, 20, 3);

    // Dark inter-car coupling gap
    g.fillStyle = '#0a0b0a';
    g.fillRect(x0 + carW - 5, 0, 10, c.height);
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8; // three clamps this to what the GPU supports
  return t;
}

export class PassingTrain {
  public group = new THREE.Group();
  public active = false;
  /**
   * World x of the train's front. It comes from ahead (the Car A end) and runs back toward the
   * Car C end, so it moves along -FORWARD_X; the body trails behind its front, toward FORWARD_X.
   */
  public x = FORWARD_X * START_AHEAD;
  /** Seconds since it started, for the sound and tests. */
  public t = 0;

  private geos: THREE.BufferGeometry[] = [];
  private mats: THREE.Material[] = [];
  private tex: THREE.CanvasTexture;

  constructor(parent: THREE.Object3D) {
    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.geos.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      this.mats.push(m);
      return m;
    };

    const mBody = trackMat(new THREE.MeshLambertMaterial({ color: 0x3b403e }));
    const mRoof = trackMat(new THREE.MeshLambertMaterial({ color: 0x262927 }));
    const mHeadlamp = trackMat(new THREE.MeshBasicMaterial({ color: 0xfff1c8 }));
    const mTailRed = trackMat(new THREE.MeshBasicMaterial({ color: 0xd93526 }));
    this.tex = sideProfileTexture();
    const mSide = trackMat(new THREE.MeshBasicMaterial({ map: this.tex }));

    const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(PASSING_LENGTH, 2.65, 2.7)), mBody);
    body.position.set(FORWARD_X * (PASSING_LENGTH / 2), 1.42, 0);

    // Rounded-feel upper roof crown & per-car HVAC blisters
    const roof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(PASSING_LENGTH - 0.3, 0.24, 2.38)), mRoof);
    roof.position.set(FORWARD_X * (PASSING_LENGTH / 2), 2.86, 0);

    const hvacGeo = trackGeo(new THREE.BoxGeometry(2.6, 0.16, 1.5));
    for (let i = 0; i < CARS; i++) {
      const hvac = new THREE.Mesh(hvacGeo, mRoof);
      hvac.position.set(FORWARD_X * (i * CAR_LEN + CAR_LEN * 0.5), 3.04, 0);
      this.group.add(hvac);
    }

    // Lit stainless side elevation facing our car (-z)
    const sideElevation = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(PASSING_LENGTH, 2.3)), mSide);
    sideElevation.rotation.y = Math.PI;
    sideElevation.position.set(FORWARD_X * (PASSING_LENGTH / 2), 1.52, -1.36);

    // Twin front headlights at the nose of the passing train
    const lampGeo = trackGeo(new THREE.BoxGeometry(0.1, 0.22, 0.28));
    const headL = new THREE.Mesh(lampGeo, mHeadlamp);
    headL.position.set(-FORWARD_X * 0.04, 0.84, -0.74);
    const headR = new THREE.Mesh(lampGeo, mHeadlamp);
    headR.position.set(-FORWARD_X * 0.04, 0.84, 0.74);

    // Twin red rear marker lights at the tail of the consist
    const tailGeo = trackGeo(new THREE.BoxGeometry(0.1, 0.16, 0.2));
    const tailL = new THREE.Mesh(tailGeo, mTailRed);
    tailL.position.set(FORWARD_X * (PASSING_LENGTH + 0.04), 2.24, -0.82);
    const tailR = new THREE.Mesh(tailGeo, mTailRed);
    tailR.position.set(FORWARD_X * (PASSING_LENGTH + 0.04), 2.24, 0.82);

    this.group.add(body, roof, sideElevation, headL, headR, tailL, tailR);
    mergeStaticChildren(this.group, { trackedGeos: this.geos });
    this.group.position.set(FORWARD_X * START_AHEAD, 0, OTHER_TRACK_Z);
    this.group.visible = false;
    parent.add(this.group);
  }

  /** Seconds a pass takes at the given speed of our train, start to finish. */
  public static duration(ourSpeed: number) {
    return (START_AHEAD + END_BEHIND + PASSING_LENGTH) / (ourSpeed + OTHER_SPEED);
  }

  public start() {
    this.active = true;
    this.x = FORWARD_X * START_AHEAD;
    this.t = 0;
    this.group.position.x = this.x;
    this.group.visible = true;
  }

  public stop() {
    this.active = false;
    this.group.visible = false;
  }

  /** Move it along; `canShow` is false where there's no tunnel (the trestle). */
  public update(dt: number, ourSpeed: number, canShow: boolean) {
    if (!this.active) return;
    this.t += dt;
    this.x -= FORWARD_X * (ourSpeed + OTHER_SPEED) * dt;
    this.group.position.x = this.x;
    this.group.visible = canShow;
    // Done once its tail (PASSING_LENGTH behind its front) is END_BEHIND metres behind us.
    if (FORWARD_X * this.x + PASSING_LENGTH < -END_BEHIND) this.stop();
  }

  public dispose() {
    this.group.removeFromParent();
    this.tex.dispose();
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
  }
}
