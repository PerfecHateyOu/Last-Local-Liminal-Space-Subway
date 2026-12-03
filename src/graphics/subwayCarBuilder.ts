/**
 * 3D Subway Car, Station, and Tunnel Environment Builder
 * Renders authentic NYC G-train car interior with PBR materials, stainless steel poles,
 * ergonomic fiberglass seating, responsive sliding doors, and tunnel lighting.
 */
import * as THREE from 'three';
import { PassingTrain, FAR_WALL_Z } from './passingTrain';
import { TrestleBuilder } from './trestleBuilder';
import { ACROSS_ADS, NEAR_ADS, STOPS, AdDefinition } from '../constants';
import { ROUTE_STATION_THEMES, TextureGenerator, hiDpiCanvas } from './textureGenerator';
import { CharacterBuilder, seededRandom } from './characterBuilder';
import { PersonObject } from '../types';
import { ASTRA_DOOR_X, createAstraCar } from './astraCar';
import { setLedSignText as setCarBLedSignText } from './astraMaterials';
import { createCar, type AstraCar } from './astra/car';
import { setLedSignText as setAdjacentLedSignText } from './astra/materials';
import type { BenchSeat } from './seatBench';
import { LENGTH_SCALE, mountAstraShell } from './astra/fit';
import {
  buildCarInteriorHardware,
  buildOperatorCab,
  type CarHardwareHandle,
  type OperatorCabHandle,
} from './cabDetails';

export interface TargetEntry {
  root: THREE.Object3D;
  meshes: THREE.Mesh[];
  keep: () => boolean;
}

export interface AdObject {
  def: AdDefinition;
  canvas: HTMLCanvasElement;
  tex: THREE.CanvasTexture;
  mesh: THREE.Mesh;
  tid: string;
}

export interface RouteMapObject {
  canvas: HTMLCanvasElement;
  tex: THREE.CanvasTexture;
  mesh: THREE.Mesh;
  tid: string;
}

export interface LightSegObject {
  m: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  tid: string;
}

export interface WindowPaneObject {
  x: number;
  tid: string;
  decal: THREE.Mesh;
  decalTexSticker: THREE.CanvasTexture;
  decalTexStain: THREE.CanvasTexture;
}

export interface DoorLeaf {
  g: THREE.Group;
  x0: number;
  side: number;
}

export interface StationObject {
  g: THREE.Group;
  baseX: number;
  /** The name on the station's signs. */
  name: string;
  setName: (name: string) => void;
  /** Elevated, open-air platform (21 St on the trestle): no tiled back wall. */
  setOpenAir: (on: boolean) => void;
  /** Apply active route's mosaic trim, column color, lamp tint, countdown board, and sign border. */
  setRouteTheme: (routeId: 'G' | 'L' | '7') => void;
  /** Scale decorative props for graphics quality tiers without hiding signage or structure. */
  setDetailLevel: (level: 'low' | 'medium' | 'high') => void;
}

export class SubwayCarBuilder {
  public scene: THREE.Scene;
  public worldGroup: THREE.Group;
  public carGroup: THREE.Group; // Car B (Mid/Center)
  public carAGroup: THREE.Group; // Car A (Lead)
  public carCGroup: THREE.Group; // Car C (Rear)
  public gangwayGroup: THREE.Group;
  public tunnelGroup: THREE.Group;
  public textureGen: TextureGenerator;
  public charBuilder: CharacterBuilder;

  // Gangway Doors & Consist Traversal
  public gangwayDoors = {
    frontAngle: 0,
    frontTarget: 0,
    frontGroup: null as THREE.Group | null,
    rearAngle: 0,
    rearTarget: 0,
    rearGroup: null as THREE.Group | null,
  };

  public static readonly LIGHT_ON = 0xfff4de;

  /**
   * Car B half-length. The Astra car is 23.8m (ends at ±11.9), up from the old 18m car (±9).
   * Cars A and C and both gangways shift out by ADJACENT_SHIFT so the walkway between them stays 1.5m.
   */
  public static readonly CAR_B_END = 11.9;
  public static readonly ADJACENT_SHIFT = 2.9;

  // Game world elements
  /**
   * The 12 ceiling lights, 4 per car. Game code sets their intensity and colour as before, but
   * they aren't rendered: every point light in the scene costs every lit pixel, near or far.
   * `lightPool` holds the few real lights, which copy the ceiling lights nearest the camera each
   * frame (see updateLightPool).
   */
  public carLights: THREE.PointLight[] = [];
  public lightPool: THREE.PointLight[] = [];
  private poolSlot: number[] = [];
  private poolFade: number[] = [];
  private readonly lightWorld: THREE.Vector3[] = [];
  private readonly lightOrder: number[] = [];
  private readonly tmpV = new THREE.Vector3();
  public hemiLight!: THREE.HemisphereLight;
  public ambLight!: THREE.AmbientLight;
  public outLights: THREE.PointLight[] = [];
  public lightSegs: LightSegObject[] = [];
  public farLeaves: DoorLeaf[] = [];
  private adjacentAstraCars: AstraCar[] = [];
  public leadCab: OperatorCabHandle | null = null;
  public rearCab: OperatorCabHandle | null = null;
  private hardwareHandles: CarHardwareHandle[] = [];
  public panes: WindowPaneObject[] = [];
  public acrossAds: AdObject[] = [];
  public nearAds: AdObject[] = [];
  public maps: RouteMapObject[] = [];
  public tunnelItems: Array<{ m: THREE.Mesh; base: number; s: number; light?: boolean }> = [];
  public tunnelLength: number = 84;
  /** The two long tunnel walls; the engine slides them to make the tunnel mouth. */
  public tunnelWalls: THREE.Mesh[] = [];
  /** A train on the other track, now and then (gameState schedules it). */
  public passingTrain!: PassingTrain;
  public trestle!: TrestleBuilder;

  public stA!: StationObject;
  public stB!: StationObject;
  /** Current text painted onto the in-car LED strip signs across Cars A, B, and C. */
  public ledSignText: string = 'G   COURT SQ';

  // Characters
  public seats: BenchSeat[][] = [[], [], []];
  public parents: PersonObject[] = [];
  public strangers: PersonObject[] = [];
  public extraPerson!: PersonObject;
  public crowd: PersonObject[] = [];
  public carAPassengers: PersonObject[] = [];
  public carCPassengers: PersonObject[] = [];

  // Target registry for gaze & flagging
  public registry: TargetEntry[] = [];
  public targetLabels: Record<string, string> = {};

  constructor(scene: THREE.Scene, maxAniso: number = 8) {
    this.scene = scene;
    this.textureGen = new TextureGenerator(maxAniso);
    this.charBuilder = new CharacterBuilder();
    this.worldGroup = new THREE.Group();
    this.carGroup = new THREE.Group();
    this.carAGroup = new THREE.Group();
    this.carCGroup = new THREE.Group();
    this.gangwayGroup = new THREE.Group();
    this.tunnelGroup = new THREE.Group();

    this.scene.add(this.worldGroup);
    this.worldGroup.add(this.carGroup);
    this.worldGroup.add(this.carAGroup);
    this.worldGroup.add(this.carCGroup);
    this.worldGroup.add(this.gangwayGroup);
    this.worldGroup.add(this.tunnelGroup);
  }

  /** Real lights standing in for the nearest ceiling lights. A fixed count: no shader recompiles. */
  public static readonly LIGHT_POOL_SIZE = 4;
  /** Seconds for a light to fade in when it takes over a new ceiling slot. */
  private static readonly POOL_FADE_S = 0.2;

  private buildLightPool() {
    this.carLights.forEach((l) => {
      l.visible = false; // stays in its car for position and game logic; not rendered
      this.lightWorld.push(new THREE.Vector3());
      this.lightOrder.push(this.lightOrder.length);
    });
    for (let i = 0; i < SubwayCarBuilder.LIGHT_POOL_SIZE; i++) {
      const pl = new THREE.PointLight(0xfff0d4, 0, 9.5, 1.6);
      this.worldGroup.add(pl);
      this.lightPool.push(pl);
      this.poolSlot.push(-1);
      this.poolFade.push(1);
    }
  }

  /** Point the pool at the ceiling lights nearest `camWorld`, copying their intensity, colour and range. */
  public updateLightPool(camWorld: THREE.Vector3, dt: number) {
    const n = this.carLights.length;
    if (!n || !this.lightPool.length) return;
    const lit = (i: number) => {
      const p = this.carLights[i].parent;
      return !!p && p.visible;
    };
    for (let i = 0; i < n; i++) {
      this.carLights[i].getWorldPosition(this.lightWorld[i]);
      this.lightOrder[i] = i;
    }
    const d = (i: number) => (lit(i) ? this.lightWorld[i].distanceToSquared(camWorld) : Infinity);
    this.lightOrder.sort((a, b) => d(a) - d(b));
    const K = this.lightPool.length;
    const wanted = this.lightOrder.slice(0, K).filter((i) => d(i) < Infinity);
    // Pool lights keep slots that are still wanted; free ones take the new slots and fade in.
    for (let p = 0; p < K; p++) if (!wanted.includes(this.poolSlot[p])) this.poolSlot[p] = -1;
    for (const slot of wanted) {
      if (this.poolSlot.includes(slot)) continue;
      const free = this.poolSlot.indexOf(-1);
      if (free < 0) break;
      this.poolSlot[free] = slot;
      this.poolFade[free] = 0;
    }
    for (let p = 0; p < K; p++) {
      const pl = this.lightPool[p];
      const slot = this.poolSlot[p];
      if (slot < 0) {
        pl.intensity = 0;
        continue;
      }
      const src = this.carLights[slot];
      this.poolFade[p] = Math.min(1, this.poolFade[p] + dt / SubwayCarBuilder.POOL_FADE_S);
      pl.position.copy(this.worldGroup.worldToLocal(this.tmpV.copy(this.lightWorld[slot])));
      pl.intensity = src.intensity * this.poolFade[p];
      pl.color.copy(src.color);
      pl.distance = src.distance;
      pl.decay = src.decay;
    }
  }

  public registerTarget(root: THREE.Object3D, tid: string, label: string, keep: () => boolean = () => true) {
    const meshes: THREE.Mesh[] = [];
    root.userData.tid = tid;
    root.userData.targetMeshes = meshes;
    root.traverse((m) => {
      if ((m as THREE.Mesh).isMesh) {
        m.userData.tid = tid;
        meshes.push(m as THREE.Mesh);
      }
    });
    this.registry.push({ root, meshes, keep });
    this.targetLabels[tid] = label;
  }

  public getActiveTargets(): THREE.Mesh[] {
    const active: THREE.Mesh[] = [];
    this.registry.forEach((entry) => {
      if (entry.keep() || entry.root.visible) {
        active.push(...entry.meshes);
      }
    });
    return active;
  }

  public buildScene() {
    this.setupLighting();
    this.buildCar();
    this.buildAdjacentCars();
    this.buildLightPool(); // after every car's ceiling lights exist
    this.buildGangways();
    this.buildAds();
    this.buildRouteMaps();
    this.buildPassengers();
    this.buildTunnel();
    this.passingTrain = new PassingTrain(this.worldGroup);
    this.trestle = new TrestleBuilder(this.worldGroup);
    this.stA = this.buildStationPlatform();
    this.stB = this.buildStationPlatform();
  }

  private setupLighting() {
    // Ground colour raised a little: light bouncing off the floor, so legs and shoes near the
    // camera keep a readable silhouette instead of falling into pure black. Still a dark car.
    this.hemiLight = new THREE.HemisphereLight(0xfff3dc, 0x5a5850, 0.65);
    this.scene.add(this.hemiLight);

    this.ambLight = new THREE.AmbientLight(0xffffff, 0.15);
    this.scene.add(this.ambLight);

    // 4 interior car ceiling lights, spread along the 23.8m car. Still four: the pool stays the same size.
    this.carLights = [-9, -3, 3, 9].map((x) => {
      const pl = new THREE.PointLight(0xfff0d4, 0.55, 9.5, 1.6);
      pl.position.set(x, 2.2, 0);
      this.carGroup.add(pl);
      return pl;
    });

    // Passing exterior tunnel lights
    this.outLights = [-1, 1].map((s) => {
      const pl = new THREE.PointLight(0xffcf8a, 0, 4.5, 2.0);
      pl.position.set(0, 1.6, s * 2.1);
      this.worldGroup.add(pl);
      return pl;
    });
  }

  private buildCar() {
    const mWall = new THREE.MeshLambertMaterial({ color: 0xc9ccc4 });
    const mDoor = new THREE.MeshLambertMaterial({ color: 0xb2b7b2 });
    const mFrame = new THREE.MeshLambertMaterial({ color: 0x3a3c3a });
    const mSteel = new THREE.MeshPhongMaterial({
      color: 0xdcdede,
      shininess: 85,
      specular: 0x999b96,
    });

    // Astra car: 23.8m, four door bays a side, scooped seats, 18 tube meshes. No extra point lights.
    const astra = createAstraCar();
    this.carGroup.add(astra.group);
    this.seats[1] = astra.seats;
    this.farLeaves.push(...astra.leaves);
    const LIGHT_ON = SubwayCarBuilder.LIGHT_ON;
    astra.tubes.forEach((t, i) => {
      t.mat.color.set(LIGHT_ON);
      const ls: LightSegObject = { m: t.mesh, mat: t.mat, tid: `light:${i}` };
      this.lightSegs.push(ls);
      this.registerTarget(t.mesh, ls.tid, 'a ceiling light');
    });

    // End car bulkheads with open inter-car gangway doorways, at the new ends (±11.9).
    [-SubwayCarBuilder.CAR_B_END, SubwayCarBuilder.CAR_B_END].forEach((x, endIdx) => {
      // Left bulkhead wall panel
      const wallLeft = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.46, 1.05), mWall);
      wallLeft.position.set(x, 1.2, -0.98);

      // Right bulkhead wall panel
      const wallRight = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.46, 1.05), mWall);
      wallRight.position.set(x, 1.2, 0.98);

      // Top doorway header lintel
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 0.96), mWall);
      lintel.position.set(x, 2.22, 0);

      this.carGroup.add(wallLeft, wallRight, lintel);

      // Hollow 3-piece gangway door frame (left/right jambs + top lintel) so the open doorway stays clear.
      const frameLeft = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.05, 0.04), mFrame);
      frameLeft.position.set(x, 1.025, -0.46);
      const frameRight = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.05, 0.04), mFrame);
      frameRight.position.set(x, 1.025, 0.46);
      const frameTop = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.96), mFrame);
      frameTop.position.set(x, 2.025, 0);
      this.carGroup.add(frameLeft, frameRight, frameTop);

      // Interactive swinging gangway door
      const doorPivot = new THREE.Group();
      doorPivot.position.set(x, 0, -0.44);
      this.carGroup.add(doorPivot);

      const doorMesh = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.0, 0.88), mDoor);
      doorMesh.position.set(0, 1.0, 0.44);

      // Wire-reinforced transit safety window
      const doorWin = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.78, 0.32),
        new THREE.MeshBasicMaterial({ color: 0x44554e, transparent: true, opacity: 0.35 })
      );
      doorWin.position.set(0, 1.28, 0.44);

      // Heavy transit pull handle
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.36, 8), mSteel);
      handle.position.set(0.04, 1.0, 0.78);

      doorPivot.add(doorMesh, doorWin, handle);

      if (endIdx === 0) {
        // Front door (to Car A)
        this.gangwayDoors.frontGroup = doorPivot;
        this.registerTarget(doorMesh, 'gangway:front', 'the gangway door to Car A');
      } else {
        // Rear door (to Car C)
        this.gangwayDoors.rearGroup = doorPivot;
        this.registerTarget(doorMesh, 'gangway:rear', 'the gangway door to Car C');
      }
    });

    // Car B interior hardware: doorway threshold tread plates + decorative bulkhead intercom & emergency boxes
    const carBHardware = buildCarInteriorHardware({
      doorXs: ASTRA_DOOR_X,
      bulkheadXs: [
        { x: -SubwayCarBuilder.CAR_B_END, inwardDir: 1 },
        { x: SubwayCarBuilder.CAR_B_END, inwardDir: -1 },
      ],
      treadTex: this.textureGen.createDoorTreadTexture(),
      intercomTex: this.textureGen.createIntercomTexture(),
      emergencyTex: this.textureGen.createEmergencyBoxTexture(),
    });
    this.carGroup.add(carBHardware.group);
    this.hardwareHandles.push(carBHardware);

    // Windows hit detection panes and decal anomalies
    const decalSticker = this.textureGen.createDecalTexture('sticker');
    const decalStain = this.textureGen.createDecalTexture('stain');

    // Far-wall windows aligned to Astra Car B glazing centers (center span [-2.11, 2.11] holds two
    // panes at -1.01 and +1.01 around the x = 0 center post). Index 3 (+1.01) is just to the right
    // of Dad, where the practice stretch plants a sticker. Hit planes stop at the midpoint between
    // neighbors so adjacent windows never overlap. The two centre hit planes run to the x = 0 post
    // and meet there, so a level look from the seat still lands on a window, as it did before.
    const paneXs = [-6.64, -4.67, -1.01, 1.01, 4.67];
    const paneCap = 0.85;
    this.panes = paneXs.map((x, i) => {
      const toPrev = i > 0 ? (x - paneXs[i - 1]) / 2 : paneCap;
      const toNext = i < paneXs.length - 1 ? (paneXs[i + 1] - x) / 2 : paneCap;
      const glassHalf = Math.min(paneCap, toPrev, toNext) - 0.02;
      const centre = Math.abs(x) === 1.01;
      const lo = centre && x > 0 ? 0 : x - glassHalf;
      const hi = centre && x < 0 ? 0 : x + glassHalf;
      const hit = new THREE.Mesh(new THREE.PlaneGeometry(hi - lo, 0.8), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.set((lo + hi) / 2, 1.325, -1.47);
      this.carGroup.add(hit);

      const tid = `win:${i}`;
      this.registerTarget(hit, tid, 'a window', () => true);

      // Anomaly decal. Kept inside this pane so aiming at the sticker flags this window.
      const decal = new THREE.Mesh(
        new THREE.PlaneGeometry(0.28, 0.28),
        new THREE.MeshBasicMaterial({
          map: decalSticker,
          transparent: true,
          alphaTest: 0.04,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        })
      );
      const vary = seededRandom(tid);
      const scale = 0.85 + vary() * 0.3;
      const room = Math.max(0, glassHalf - 0.14 * scale - 0.01);
      decal.position.set(x + (Math.random() - 0.5) * 2 * room, 1.25 + Math.random() * 0.3, -1.505);
      decal.rotation.z = (vary() - 0.5) * 0.6;
      decal.scale.setScalar(scale);
      decal.visible = false;
      decal.userData.tid = tid;
      this.carGroup.add(decal);

      return {
        x,
        tid,
        decal,
        decalTexSticker: decalSticker,
        decalTexStain: decalStain,
      };
    });

  }

  private buildAds() {
    // Across ads (far wall, upper panel)
    // On the seat spans, clear of the four door bays. Three of these stay inside NEAR_X of the seat.
    const acrossXs = [-6.6, -1.4, 0, 1.4, 5.6];
    this.acrossAds = ACROSS_ADS.map((def, i) => {
      const canvas = hiDpiCanvas(640, 200);
      this.textureGen.drawAdOnCanvas(canvas, def, def.h);
      const tex = this.textureGen.textTexture(canvas);

      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1.3, 0.406),
        new THREE.MeshBasicMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
      );
      mesh.position.set(acrossXs[i], 2.07, -1.5);
      this.carGroup.add(mesh);

      // Ad frame
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.46, 0.012), new THREE.MeshLambertMaterial({ color: 0x363936 }));
      frame.position.set(acrossXs[i], 2.07, -1.52);
      this.carGroup.add(frame);

      const ad: AdObject = { def, canvas, tex, mesh, tid: 'ad:' + def.h };
      this.registerTarget(mesh, ad.tid, `the ${def.h.toLowerCase()} ad`);
      return ad;
    });

    // Near ads (wall behind player)
    const nearXs = [-6.6, -1.0, 1.0, 5.6];
    this.nearAds = NEAR_ADS.map((def, i) => {
      const canvas = hiDpiCanvas(640, 200);
      this.textureGen.drawAdOnCanvas(canvas, def, def.h);
      const tex = this.textureGen.textTexture(canvas);

      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1.3, 0.406),
        new THREE.MeshBasicMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
      );
      mesh.position.set(nearXs[i], 2.07, 1.5);
      mesh.rotation.y = Math.PI;
      this.carGroup.add(mesh);

      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.46, 0.012), new THREE.MeshLambertMaterial({ color: 0x363936 }));
      frame.position.set(nearXs[i], 2.07, 1.52);
      this.carGroup.add(frame);

      const ad: AdObject = { def, canvas, tex, mesh, tid: 'ad:' + def.h };
      this.registerTarget(mesh, ad.tid, `the ${def.h.toLowerCase()} ad`);
      return ad;
    });
  }

  private buildRouteMaps() {
    // Above the inner ends of the side benches, clear of the door bays and ads.
    [-4.25, 4.25].forEach((x, i) => {
      const canvas = hiDpiCanvas(640, 160);
      this.textureGen.drawRouteMap(canvas, 'normal');
      const tex = this.textureGen.textTexture(canvas);

      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1.22, 0.31),
        new THREE.MeshBasicMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
      );
      mesh.position.set(x, 2.05, -1.5);
      this.carGroup.add(mesh);

      const mapObj: RouteMapObject = { canvas, tex, mesh, tid: 'map:' + i };
      this.maps.push(mapObj);
      this.registerTarget(mesh, mapObj.tid, 'the route map');
    });
  }

  public setAdjacentPlatformDoors(open: number) {
    for (const car of this.adjacentAstraCars) car.setDoors(open);
  }

  private mountAdjacentAstraCars() {
    // Local centers ±19.5 inside carAGroup/carCGroup (shifted ±ADJACENT_SHIFT = ±2.9) -> world ±22.4.
    const specs = [
      { parent: this.carAGroup, centerX: -19.5, skipFar: 1, prefix: 'a' },
      { parent: this.carCGroup, centerX: 19.5, skipFar: -1, prefix: 'c' },
    ] as const;
    for (const { parent, centerX, skipFar, prefix } of specs) {
      const car = createCar({ skipFar, openGangway: true });
      mountAstraShell(car.group, centerX);
      parent.add(car.group);
      this.seats[prefix === 'a' ? 0 : 2] = car.seats.map(({ center, halfWidth }) => ({
        center: car.group.localToWorld(center.clone()),
        halfWidth: halfWidth * LENGTH_SCALE,
      }));
      car.setDoors(1);
      car.lenses.forEach(({ mesh, mat }, i) => {
        const tid = `light:${prefix}${i}`;
        mesh.userData.tid = tid;
        this.lightSegs.push({ m: mesh, mat, tid });
      });
      this.adjacentAstraCars.push(car);
    }
  }

  private buildPassengers() {
    // Mom (sitting across on left)
    const mom = this.charBuilder.createPerson({
      tid: 'mom',
      label: 'Mom',
      x: -0.75,
      z: -1.28,
      skin: 0xc68e6c,
      shirt: 0x7a4a5e,
      pants: 0x2c3140,
      hair: 0x2a1c16,
      longHair: true,
      phone: true,
    });
    mom.i = 0;
    this.parents.push(mom);
    this.carGroup.add(mom.g);
    this.registerTarget(mom.g, 'mom', 'Mom', () => false);

    // Dad (sitting next to Mom)
    const dad = this.charBuilder.createPerson({
      tid: 'dad',
      label: 'Dad',
      x: -0.25,
      z: -1.28,
      skin: 0xb98062,
      shirt: 0x3e5a6e,
      pants: 0x3a3a36,
      hair: 0x1c1a18,
      glasses: true,
      phone: true,
    });
    dad.i = 1;
    this.parents.push(dad);
    this.carGroup.add(dad.g);
    this.registerTarget(dad.g, 'dad', 'Dad', () => false);

    // Strangers
    // s1: The man across the aisle
    const s1 = this.charBuilder.createPerson({
      tid: 's1',
      label: 'the man across the aisle',
      archetype: 'mta',
      x: 1.15,
      z: -1.28,
      hp: 0.35,
      skin: 0x8a5a3c,
      shirt: 0x5b6b3a,
      pants: 0x222222,
      hair: 0x111111,
    });
    // s2: The woman on your bench
    const s2 = this.charBuilder.createPerson({
      tid: 's2',
      label: 'the woman on your bench',
      archetype: 'coat',
      x: -4.3,
      z: 1.28,
      ry: Math.PI,
      hp: 0.25,
      skin: 0xe0b89a,
      shirt: 0x9a9a90,
      pants: 0x40404a,
      hair: 0x9b968d,
      longHair: true,
    });
    // s3: The standing commuter
    const s3 = this.charBuilder.createPerson({
      tid: 's3',
      label: 'the standing passenger',
      archetype: 'puffer',
      x: 5.0,
      z: 0.55,
      ry: -Math.PI / 2,
      hy: 0.2,
      standing: true,
      skin: 0xa47050,
      shirt: 0x2d2d33,
      pants: 0x51514a,
      hair: 0x191512,
    });

    this.strangers = [s1, s2, s3];
    this.strangers.forEach((s) => {
      this.carGroup.add(s.g);
      this.registerTarget(s.g, s.tid, s.label);
    });

    // Mystery extra passenger (spawned at far seat during anomaly)
    this.extraPerson = this.charBuilder.createPerson({
      tid: 'seat6',
      label: 'the seat at the far end',
      x: 10.3,
      z: -1.28,
      hp: 0.1,
      skin: 0xd9c2a8,
      shirt: 0x1c1c1c,
      pants: 0x1c1c1c,
      hair: 0x0c0c0c,
    });
    this.extraPerson.g.visible = false;
    this.carGroup.add(this.extraPerson.g);
    this.registerTarget(this.extraPerson.g, this.extraPerson.tid, this.extraPerson.label);

    // Crowd (for crowded stops 7 and 8)
    this.crowd = [
      this.charBuilder.createPerson({ tid: 'c1', label: 'a passenger in the aisle', archetype: 'hoodie', x: 4.6, z: 0.4, ry: -Math.PI / 2, standing: true, hy: -0.3, skin: 0x9b6a4a, shirt: 0x6b2f2f, pants: 0x2a2a2a, hair: 0x111111 }),
      this.charBuilder.createPerson({ tid: 'c2', label: 'a passenger at the end', archetype: 'texter', x: -6.6, z: -1.28, hp: 0.4, skin: 0xe2c4a8, shirt: 0x3d5f8a, pants: 0x2e2e3a, hair: 0x6a4a2a }),
      this.charBuilder.createPerson({ tid: 'c3', label: 'a passenger behind you', archetype: 'overcoat', x: 6.0, z: 1.28, ry: Math.PI, hp: 0.3, skin: 0x7a4e34, shirt: 0xc7a64a, pants: 0x2a2a2a, hair: 0x0e0e0e }),
      this.charBuilder.createPerson({ tid: 'c4', label: 'a passenger by the door', archetype: 'office', x: -3.9, z: -0.2, ry: Math.PI / 2, standing: true, skin: 0xc99a7a, shirt: 0x4d4d4d, pants: 0x3c3326, hair: 0x2a1a10 }),
      this.charBuilder.createPerson({ tid: 'c5', label: 'a passenger across', x: 4.8, z: -1.28, hp: 0.5, skin: 0xb07a58, shirt: 0x7a7a3a, pants: 0x262626, hair: 0x1a1a1a }),
    ];
    this.crowd.forEach((c) => {
      c.g.visible = false;
      this.carGroup.add(c.g);
      this.registerTarget(c.g, c.tid, c.label, () => c.g.visible);
    });
  }

  private buildTunnel() {
    const tunnelWallTex = this.textureGen.createTunnelWallTexture();
    const mTunnelWall = new THREE.MeshLambertMaterial({ color: 0xffffff, map: tunnelWallTex });
    const mTunnelColumn = new THREE.MeshLambertMaterial({ color: 0x242724 });
    const mTunnelConduit = new THREE.MeshLambertMaterial({ color: 0x161918 });
    const mThirdRail = new THREE.MeshLambertMaterial({ color: 0x2a2722 });
    const mTunnelLight = new THREE.MeshBasicMaterial({ color: 0xffd896 });

    const conduitGeo = new THREE.BoxGeometry(400, 0.06, 0.06);
    const thirdRailGeo = new THREE.BoxGeometry(400, 0.08, 0.14);

    [-1, 1].forEach((s) => {
      // Group the tunnel wall with its longitudinal cable conduits & trackside third-rail cover
      // so the entire tunnel structure shifts cleanly behind the trestle mouth together.
      const wallGroup = new THREE.Group();
      const wallZ = s > 0 ? FAR_WALL_Z : -2.55;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(400, 3.4, 0.1), mTunnelWall);
      wall.position.set(0, 1.1, wallZ);
      wallGroup.add(wall);

      // Longitudinal high-voltage cable conduit runs along the tunnel wall
      const inward = s > 0 ? -0.08 : 0.08;
      for (const cy of [0.68, 2.18]) {
        const conduit = new THREE.Mesh(conduitGeo, mTunnelConduit);
        conduit.position.set(0, cy, wallZ + inward);
        wallGroup.add(conduit);
      }

      // Trackside wooden/steel third-rail protection board near track level
      const thirdRail = new THREE.Mesh(thirdRailGeo, mThirdRail);
      thirdRail.position.set(0, 0.06, s * 2.02);
      wallGroup.add(thirdRail);

      this.tunnelGroup.add(wallGroup);
      this.tunnelWalls.push(wallGroup as unknown as THREE.Mesh);

      // Tunnel incandescent lights
      for (let i = 0; i < 12; i++) {
        const fixture = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.1, 0.06), mTunnelLight);
        fixture.position.set(0, 1.78, s * 2.36);
        this.tunnelGroup.add(fixture);
        this.tunnelItems.push({ m: fixture, base: i * 7 + (s > 0 ? 3.5 : 0), s, light: true });
      }

      // Concrete tunnel support piers
      for (let i = 0; i < 28; i++) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.3, 0.2), mTunnelColumn);
        pier.position.set(0, 1.1, s * 2.4);
        this.tunnelGroup.add(pier);
        this.tunnelItems.push({ m: pier, base: i * 3 + (s > 0 ? 1.5 : 0), s });
      }

      // Trackside signal lantern markers
      const sigColor = s > 0 ? 0xdf8c18 : 0x2e7d32;
      const sigLensMat = new THREE.MeshBasicMaterial({ color: sigColor });
      for (let i = 0; i < 6; i++) {
        const sig = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.28, 0.12), mTunnelColumn);
        const lens = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.04), sigLensMat);
        lens.position.set(0, 0.04, 0.06);
        sig.add(lens);
        sig.position.set(0, 1.55, s * 2.4);
        this.tunnelGroup.add(sig);
        this.tunnelItems.push({ m: sig, base: i * 14 + (s > 0 ? 5 : 2), s });
      }
    });
  }

  private buildStationPlatform(): StationObject {
    const g = new THREE.Group();
    this.worldGroup.add(g);

    let activeRouteId: 'G' | 'L' | '7' = 'G';
    const theme = ROUTE_STATION_THEMES[activeRouteId];

    // Platform tiled wall
    const tileTex = this.textureGen.createStationTileTexture(72, 5);
    const tileMat = new THREE.MeshLambertMaterial({ map: tileTex, emissive: 0x22211c });
    const wall = new THREE.Mesh(new THREE.BoxGeometry(44, 3.2, 0.1), tileMat);
    wall.position.set(0, 1.3, -2.28);
    g.add(wall);

    // Route-themed ceramic mosaic trim frieze band
    const mosaicTrimMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      map: this.textureGen.createStationMosaicBandTexture(activeRouteId),
      emissive: theme.trimEmissiveHex,
    });
    const mosaicTrim = new THREE.Mesh(new THREE.BoxGeometry(44, 0.2, 0.02), mosaicTrimMat);
    mosaicTrim.position.set(0, 2.3, -2.222);
    g.add(mosaicTrim);

    // Platform concrete floor
    const platform = new THREE.Mesh(new THREE.BoxGeometry(44, 0.14, 0.85), new THREE.MeshLambertMaterial({ color: 0x8d8a82 }));
    platform.position.set(0, -0.07, -1.95);
    g.add(platform);

    // Yellow platform tactile safety edge line
    const tactileTex = this.textureGen.createTactileStripTexture();
    tactileTex.repeat.set(36, 1);
    const yellowEdge = new THREE.Mesh(
      new THREE.BoxGeometry(44, 0.012, 0.14),
      new THREE.MeshLambertMaterial({ color: 0xe3c341, map: tactileTex, emissive: 0x2d2406 })
    );
    yellowEdge.position.set(0, 0.006, -1.61);
    g.add(yellowEdge);

    // Structural steel I-beam columns (recolored dynamically per route)
    const colMat = new THREE.MeshLambertMaterial({ color: theme.columnHex });
    const colGeo = new THREE.BoxGeometry(0.18, 3.0, 0.18);
    const colBaseGeo = new THREE.BoxGeometry(0.24, 0.18, 0.24);
    for (let x = -20; x <= 20; x += 5) {
      const col = new THREE.Mesh(colGeo, colMat);
      col.position.set(x, 1.5, -1.9);
      g.add(col);
      const base = new THREE.Mesh(colBaseGeo, colMat);
      base.position.set(x, 0.09, -1.9);
      g.add(base);
    }

    // Station name tablets (border repainted dynamically per route)
    const { texture: signTex, canvas: signCanvas } = this.textureGen.createStationSignTexture(STOPS[1], activeRouteId);
    const signGeo = new THREE.PlaneGeometry(1.6, 0.35);
    const signMat = new THREE.MeshBasicMaterial({ map: signTex });
    for (let x = -15; x <= 15; x += 10) {
      const signMesh = new THREE.Mesh(signGeo, signMat);
      signMesh.position.set(x + 2.5, 1.75, -2.2);
      g.add(signMesh);
    }

    // Station ceiling lamps (tinted per route)
    const stationLightMat = new THREE.MeshBasicMaterial({ color: theme.lampHex });
    const lampGeo = new THREE.BoxGeometry(1.2, 0.05, 0.12);
    for (let x = -20; x <= 20; x += 4) {
      const lamp = new THREE.Mesh(lampGeo, stationLightMat);
      lamp.position.set(x, 2.8, -1.95);
      g.add(lamp);
    }

    // Decorative platform props (benches, trash receptacles, EXIT signs, overhead LED countdown boards)
    const propsGroup = new THREE.Group();
    propsGroup.name = 'station-props';
    g.add(propsGroup);

    const woodMat = new THREE.MeshLambertMaterial({ color: 0x5d432c });
    const ironMat = new THREE.MeshLambertMaterial({ color: 0x262928 });
    const binMat = new THREE.MeshLambertMaterial({ color: 0x393d3b });
    const benchSeatGeo = new THREE.BoxGeometry(1.8, 0.06, 0.32);
    const benchBackGeo = new THREE.BoxGeometry(1.8, 0.32, 0.05);
    const benchLegGeo = new THREE.BoxGeometry(0.06, 0.44, 0.3);

    for (const bx of [-12, 0, 12]) {
      const bench = new THREE.Group();
      const seat = new THREE.Mesh(benchSeatGeo, woodMat);
      seat.position.set(0, 0.44, 0);
      const back = new THREE.Mesh(benchBackGeo, woodMat);
      back.position.set(0, 0.68, -0.14);
      const legL = new THREE.Mesh(benchLegGeo, ironMat);
      legL.position.set(-0.78, 0.22, 0);
      const legR = new THREE.Mesh(benchLegGeo, ironMat);
      legR.position.set(0.78, 0.22, 0);
      bench.add(seat, back, legL, legR);
      bench.position.set(bx, 0, -2.07);
      propsGroup.add(bench);
    }

    // Cylindrical NYC subway trash receptacles
    const binGeo = new THREE.CylinderGeometry(0.16, 0.14, 0.72, 10);
    const binRimGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.05, 10);
    for (const tx of [-6, 6, 16]) {
      const bin = new THREE.Mesh(binGeo, binMat);
      bin.position.set(tx, 0.36, -2.08);
      const rim = new THREE.Mesh(binRimGeo, ironMat);
      rim.position.set(tx, 0.73, -2.08);
      propsGroup.add(bin, rim);
    }

    // Hanging overhead EXIT signs
    const exitTex = this.textureGen.createStationExitSignTexture();
    const exitFaceMat = new THREE.MeshBasicMaterial({ map: exitTex });
    const exitBoxGeo = new THREE.BoxGeometry(1.16, 0.32, 0.07);
    const exitFaceGeo = new THREE.PlaneGeometry(1.12, 0.28);
    const hangerGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.34, 6);
    for (const ex of [-9, 9]) {
      const housing = new THREE.Mesh(exitBoxGeo, ironMat);
      housing.position.set(ex, 2.52, -1.96);
      const face = new THREE.Mesh(exitFaceGeo, exitFaceMat);
      face.position.set(ex, 2.52, -1.92);
      const rodL = new THREE.Mesh(hangerGeo, ironMat);
      rodL.position.set(ex - 0.42, 2.75, -1.96);
      const rodR = new THREE.Mesh(hangerGeo, ironMat);
      rodR.position.set(ex + 0.42, 2.75, -1.96);
      propsGroup.add(housing, face, rodL, rodR);
    }

    // Hanging overhead LED countdown displays (route-aware, emissive texture, zero dynamic lights)
    const countdownFaceMat = new THREE.MeshBasicMaterial({
      map: this.textureGen.createCountdownClockTexture(activeRouteId),
    });
    const clockBoxGeo = new THREE.BoxGeometry(1.36, 0.42, 0.1);
    const clockFaceGeo = new THREE.PlaneGeometry(1.28, 0.36);
    for (const cx of [-3, 14]) {
      const box = new THREE.Mesh(clockBoxGeo, ironMat);
      box.position.set(cx, 2.5, -1.92);
      const face = new THREE.Mesh(clockFaceGeo, countdownFaceMat);
      face.position.set(cx, 2.5, -1.865);
      const rod = new THREE.Mesh(hangerGeo, ironMat);
      rod.position.set(cx, 2.78, -1.92);
      propsGroup.add(box, face, rod);
    }

    // Platform commuter shadow silhouettes (eerie PS1 ambient commuter figures standing quietly)
    const shadowMat = new THREE.MeshBasicMaterial({ color: 0x0c0e0c });
    const silhouetteCoords = [
      { x: -14, z: -2.12, rotY: Math.PI / 2, coat: true },
      { x: -8, z: -2.0, rotY: 0.1, coat: false },
      { x: 3, z: -2.14, rotY: -Math.PI / 4, coat: true },
      { x: 12, z: -2.02, rotY: Math.PI, coat: false },
    ];
    silhouetteCoords.forEach((sc) => {
      const fig = new THREE.Group();
      const bodyH = sc.coat ? 1.05 : 0.88;
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.36, bodyH, 0.22), shadowMat);
      body.position.set(0, bodyH / 2 + 0.45, 0);
      fig.add(body);

      const head = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.18), shadowMat);
      head.position.set(0, bodyH + 0.62, 0);
      fig.add(head);

      [-0.09, 0.09].forEach((dx) => {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.5, 0.14), shadowMat);
        leg.position.set(dx, 0.25, 0);
        fig.add(leg);
      });

      fig.position.set(sc.x, 0.005, sc.z);
      fig.rotation.y = sc.rotY;
      fig.userData.platformSilhouette = true;
      g.add(fig);
    });

    const stationObj: StationObject = {
      g,
      baseX: 0,
      name: '',
      setName: (name: string) => {
        stationObj.name = name;
        this.textureGen.drawStationSign(signCanvas.getContext('2d')!, name, activeRouteId);
        signTex.needsUpdate = true;
      },
      setOpenAir: (on: boolean) => {
        wall.visible = !on;
        mosaicTrim.visible = !on;
      },
      setRouteTheme: (routeId: 'G' | 'L' | '7') => {
        if (activeRouteId === routeId) return;
        activeRouteId = routeId;
        const nextTheme = ROUTE_STATION_THEMES[routeId] ?? ROUTE_STATION_THEMES.G;
        mosaicTrimMat.map = this.textureGen.createStationMosaicBandTexture(routeId);
        mosaicTrimMat.emissive.setHex(nextTheme.trimEmissiveHex);
        mosaicTrimMat.needsUpdate = true;
        colMat.color.setHex(nextTheme.columnHex);
        stationLightMat.color.setHex(nextTheme.lampHex);
        countdownFaceMat.map = this.textureGen.createCountdownClockTexture(routeId);
        countdownFaceMat.needsUpdate = true;
        if (stationObj.name) {
          this.textureGen.drawStationSign(signCanvas.getContext('2d')!, stationObj.name, routeId);
          signTex.needsUpdate = true;
        }
      },
      setDetailLevel: (level: 'low' | 'medium' | 'high') => {
        propsGroup.visible = level !== 'low';
      },
    };

    return stationObj;
  }

  /**
   * Builds Car A (Lead car, world center x = -22.4) and Car C (Rear car, world center x = +22.4).
   * Their local coordinates remain centered at ±19.5 while carAGroup/carCGroup shift out by ±ADJACENT_SHIFT (±2.9)
   * to clear Car B's 23.8m length (ends at ±11.9). The Astra interiors are mounted by mountAdjacentAstraCars().
   */
  private buildAdjacentCars() {
    this.carAGroup.position.x = -SubwayCarBuilder.ADJACENT_SHIFT;
    this.carCGroup.position.x = SubwayCarBuilder.ADJACENT_SHIFT;

    const brushedTex = this.textureGen.createBrushedSteelTexture();
    const consoleTex = this.textureGen.createCabConsoleTexture();
    const signTex = this.textureGen.createCabSignTexture();
    const intercomTex = this.textureGen.createIntercomTexture();
    const emergencyTex = this.textureGen.createEmergencyBoxTexture();
    const treadTex = this.textureGen.createDoorTreadTexture();

    // Car A lights (local [-25.5..-13.5] -> world [-28.4..-16.4])
    [-25.5, -21.5, -17.5, -13.5].forEach((x) => {
      const pl = new THREE.PointLight(0xfff0d4, 0.5, 9.0, 1.6);
      pl.position.set(x, 2.2, 0);
      this.carAGroup.add(pl);
      this.carLights.push(pl);
    });

    // Car A Lead Operator Cab (local x = -28.5 -> world x = -31.4)
    this.leadCab = buildOperatorCab({
      side: 'lead',
      x: -28.5,
      brushedTex,
      consoleTex,
      signTex,
      intercomTex,
    });
    this.carAGroup.add(this.leadCab.group);

    const carAHardware = buildCarInteriorHardware({
      doorXs: ASTRA_DOOR_X.map((dx) => -19.5 + dx * LENGTH_SCALE),
      bulkheadXs: [{ x: -10.55, inwardDir: -1 }],
      treadTex,
      intercomTex,
      emergencyTex,
    });
    this.carAGroup.add(carAHardware.group);
    this.hardwareHandles.push(carAHardware);

    // Car A Passengers
    const pa1 = this.charBuilder.createPerson({
      tid: 'pa1',
      label: 'the commuter reading in Car A',
      archetype: 'office',
      x: -18.5,
      z: -1.3,
      hp: 0.3,
      skin: 0xd2a679,
      shirt: 0x4a5d4e,
      pants: 0x222629,
      hair: 0x1c1a17,
    });
    const pa2 = this.charBuilder.createPerson({
      tid: 'pa2',
      label: 'the commuter staring ahead in Car A',
      archetype: 'overcoat',
      x: -23.8,
      z: 1.3,
      ry: Math.PI,
      hp: 0.15,
      skin: 0xa67458,
      shirt: 0x8c5e38,
      pants: 0x333333,
      hair: 0x090909,
    });
    this.carAPassengers = [pa1, pa2];
    this.carAPassengers.forEach((p) => {
      this.carAGroup.add(p.g);
      this.registerTarget(p.g, p.tid, p.label);
    });

    // Car C lights (local [13.5..25.5] -> world [16.4..28.4])
    [13.5, 17.5, 21.5, 25.5].forEach((x) => {
      const pl = new THREE.PointLight(0xfff0d4, 0.5, 9.0, 1.6);
      pl.position.set(x, 2.2, 0);
      this.carCGroup.add(pl);
      this.carLights.push(pl);
    });

    // Car C Rear Operator Cab (local x = +28.5 -> world x = +31.4)
    this.rearCab = buildOperatorCab({
      side: 'rear',
      x: 28.5,
      brushedTex,
      consoleTex,
      signTex,
      intercomTex,
    });
    this.carCGroup.add(this.rearCab.group);

    const carCHardware = buildCarInteriorHardware({
      doorXs: ASTRA_DOOR_X.map((dx) => 19.5 + dx * LENGTH_SCALE),
      bulkheadXs: [{ x: 10.55, inwardDir: 1 }],
      treadTex,
      intercomTex,
      emergencyTex,
    });
    this.carCGroup.add(carCHardware.group);
    this.hardwareHandles.push(carCHardware);

    // Car C Passengers
    const pc1 = this.charBuilder.createPerson({
      tid: 'pc1',
      label: 'the passenger holding the pole in Car C',
      archetype: 'texter',
      x: 17.0,
      z: 0.55,
      ry: -Math.PI / 2,
      standing: true,
      skin: 0xbf8050,
      shirt: 0x2e3b52,
      pants: 0x1f2022,
      hair: 0x181512,
    });
    const pc2 = this.charBuilder.createPerson({
      tid: 'pc2',
      label: 'the hooded passenger in Car C',
      archetype: 'hoodie',
      x: 23.5,
      z: -1.3,
      hp: 0.4,
      skin: 0xe6c2a5,
      shirt: 0x1f1f24,
      pants: 0x2d2d33,
      hair: 0x0a0a0c,
    });
    this.carCPassengers = [pc1, pc2];
    this.carCPassengers.forEach((p) => {
      this.carCGroup.add(p.g);
      this.registerTarget(p.g, p.tid, p.label);
    });

    this.mountAdjacentAstraCars();
  }

  /**
   * Builds the inter-car gangways connecting Car A to Car B, and Car B to Car C
   */
  private buildGangways() {
    const mTreadplate = new THREE.MeshLambertMaterial({
      color: 0x626668,
      map: this.textureGen.createDoorTreadTexture(),
    });
    const mBellows = new THREE.MeshLambertMaterial({ color: 0x161819 });
    const mChain = new THREE.MeshPhongMaterial({ color: 0x999a9c, shininess: 70, specular: 0x808280 });

    // Gangway 1 (between Car A rear and Car B front). Shifted out with the longer Car B.
    const shift = SubwayCarBuilder.ADJACENT_SHIFT;
    const plate1 = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.04, 1.02), mTreadplate);
    plate1.position.set(-9.75 - shift, -0.02, 0);
    const roof1 = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 1.08), mBellows);
    roof1.position.set(-9.75 - shift, 2.22, 0);
    this.gangwayGroup.add(plate1, roof1);

    // Accordion pleated bellows walls on left and right
    [-0.54, 0.54].forEach((z) => {
      for (let i = 0; i < 7; i++) {
        const pleat = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.2, 0.05), mBellows);
        pleat.position.set(-10.35 - shift + i * 0.2, 1.1, z);
        this.gangwayGroup.add(pleat);
      }
      // Safety handrails/chains
      const chainTop = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.48, 8), mChain);
      chainTop.rotation.z = Math.PI / 2;
      chainTop.position.set(-9.75 - shift, 1.0, z * 0.9);
      const chainBot = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.48, 8), mChain);
      chainBot.rotation.z = Math.PI / 2;
      chainBot.position.set(-9.75 - shift, 0.55, z * 0.9);
      this.gangwayGroup.add(chainTop, chainBot);
    });

    // Gangway 2 (between Car B rear and Car C front)
    const plate2 = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.04, 1.02), mTreadplate);
    plate2.position.set(9.75 + shift, -0.02, 0);
    const roof2 = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 1.08), mBellows);
    roof2.position.set(9.75 + shift, 2.22, 0);
    this.gangwayGroup.add(plate2, roof2);

    [-0.54, 0.54].forEach((z) => {
      for (let i = 0; i < 7; i++) {
        const pleat = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.2, 0.05), mBellows);
        pleat.position.set(9.15 + shift + i * 0.2, 1.1, z);
        this.gangwayGroup.add(pleat);
      }
      const chainTop = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.48, 8), mChain);
      chainTop.rotation.z = Math.PI / 2;
      chainTop.position.set(9.75 + shift, 1.0, z * 0.9);
      const chainBot = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.48, 8), mChain);
      chainBot.rotation.z = Math.PI / 2;
      chainBot.position.set(9.75 + shift, 0.55, z * 0.9);
      this.gangwayGroup.add(chainTop, chainBot);
    });
  }

  public toggleFrontDoor() {
    this.gangwayDoors.frontTarget = this.gangwayDoors.frontTarget === 0 ? 1.35 : 0;
  }

  public toggleRearDoor() {
    this.gangwayDoors.rearTarget = this.gangwayDoors.rearTarget === 0 ? -1.35 : 0;
  }

  public updateDoors(dt: number) {
    const k = 1 - Math.exp(-9 * dt);
    this.gangwayDoors.frontAngle += (this.gangwayDoors.frontTarget - this.gangwayDoors.frontAngle) * k;
    this.gangwayDoors.rearAngle += (this.gangwayDoors.rearTarget - this.gangwayDoors.rearAngle) * k;

    if (this.gangwayDoors.frontGroup) {
      this.gangwayDoors.frontGroup.rotation.y = this.gangwayDoors.frontAngle;
    }
    if (this.gangwayDoors.rearGroup) {
      this.gangwayDoors.rearGroup.rotation.y = this.gangwayDoors.rearAngle;
    }
  }

  /** Repaint the in-car LED strip signs in Car B and adjacent Cars A and C together. */
  public setLedSign(text: string) {
    if (this.ledSignText === text) return;
    this.ledSignText = text;
    setCarBLedSignText(text);
    setAdjacentLedSignText(text);
  }

  /** Scale decorative exterior props and cab headlight cones without changing gameplay cues or anomalies. */
  public applyGraphicsQuality(quality: 'low' | 'medium' | 'high') {
    this.stA?.setDetailLevel(quality);
    this.stB?.setDetailLevel(quality);
    if (this.leadCab) {
      for (const cone of this.leadCab.headlightCones) {
        cone.visible = quality !== 'low';
      }
    }
  }

  /** Dispose all textures, geometries, and materials created by the subway scene builder. */
  public dispose() {
    this.leadCab?.dispose();
    this.leadCab = null;
    this.rearCab?.dispose();
    this.rearCab = null;
    this.hardwareHandles.forEach((h) => h.dispose());
    this.hardwareHandles = [];
    this.passingTrain?.dispose();
    this.adjacentAstraCars = [];

    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    this.worldGroup.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) geos.add(mesh.geometry);
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => mats.add(m));
      } else if (mesh.material) {
        mats.add(mesh.material);
      }
    });
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
    this.textureGen.dispose();
    this.scene.remove(this.worldGroup);
  }

  public getAllPassengers(): PersonObject[] {
    return [
      ...this.parents,
      ...this.strangers,
      this.extraPerson,
      ...this.crowd,
      ...this.carAPassengers,
      ...this.carCPassengers,
    ];
  }
}
