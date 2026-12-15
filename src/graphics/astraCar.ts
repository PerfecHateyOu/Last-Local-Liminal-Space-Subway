/**
 * Car B shell from the Astra remake (last-local-remake-astra @ afe9e89, src/scene/car.ts createCar),
 * built in Astra's Z-long coordinates and placed on this game's X-long axis by astraGeometry.
 *
 * Not ported: the fake cars beyond the ends (Cars A and C are the real ones), the post-Stop-5
 * blackout, and the per-frame tube flicker. Ceiling tubes are separate meshes so the existing
 * light pool, single-strip flicker and slow dim keep driving them.
 */
import * as THREE from 'three';
import { Parts, placeDoor, placeInMain, standard, windowGasket } from './astraGeometry';
import { brushedMaterial, floorMaterial, glassMaterial, label, ledSign } from './astraMaterials';
import { addR160BenchBay, createSeatMaterial, type BenchSeat } from './seatBench';
export interface AstraLeaf {
  g: THREE.Group;
  x0: number;
  side: number;
}

const carLength = 23.8;
/** Four door bays per side. Astra z, which is our x. */
export const ASTRA_DOOR_X = [-8.45, -2.85, 2.85, 8.45];
const spans: [number, number][] = [[-11.81, -9.19], [-7.71, -3.59], [-2.11, 2.11], [3.59, 7.71], [9.19, 11.81]];
const signRot = (side: number) => -side * Math.PI / 2;
const lightWidth = 0.24;
/** How far a platform leaf travels when the doors are open. Astra uses 0.685. */
export const DOOR_SLIDE = 0.685;

export interface AstraCar {
  group: THREE.Group;
  seats: BenchSeat[];
  /** Platform-side leaves (our far wall). `x0` is the along-car rest, `side` the open direction. */
  leaves: AstraLeaf[];
  /** 18 emissive fixtures, 9 along the car by 2. MeshBasic so the light tick can set `.color`. */
  tubes: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; x: number }[];
}

export function createAstraCar(): AstraCar {
  const root = new THREE.Group();
  const parts = new Parts();
  const wall = standard('#c7c6b9', 0.19, 0.54);
  const trim = brushedMaterial('#a9aaa1');
  const brushed = brushedMaterial('#c3c4b9', 0.67);
  const chrome = new THREE.MeshPhongMaterial({ color: '#c8cbc4', specular: '#eceee8', shininess: 95 });
  const rubber = standard('#252a27', 0.09, 0.81);
  const joint = standard('#5d5e56', 0.27, 0.56);
  const ceiling = standard('#c9cdc3', 0.18, 0.68);
  const dark = standard('#353933', 0.45, 0.54);
  const seal = standard('#373c36', 0.13, 0.7);
  const shoe = standard('#7f7f72', 0.7, 0.31);
  const seatMat = createSeatMaterial('phong');
  const sideGlass = glassMaterial();
  const doorGlass = new THREE.MeshBasicMaterial({
    color: '#3f514c', transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide,
  });
  const floor = parts.face(0, -0.002, 0, 3.32, carLength, 0, floorMaterial());
  floor.rotation.x = -Math.PI / 2;
  const seats: BenchSeat[] = [];
  const benchGeos: THREE.BufferGeometry[] = [];
  parts.box(0, 2.68, 0, 3.28, 0.15, carLength, ceiling);
  for (const s of [-1, 1]) {
    parts.box(s * 1.59, 0.12, 0, 0.07, 0.24, carLength, dark);
    parts.box(s * 1.6, 2.1, 0, 0.1, 0.64, carLength, wall);
    const slope = parts.box(s * 1.32, 2.42, 0, 0.68, 0.08, carLength, ceiling);
    slope.rotation.z = -s * 0.43;
    parts.box(s * 0.94, 2.583, 0, 0.032, 0.035, carLength, chrome);
    parts.box(s * 0.79, 2.612, 0, 0.012, 0.011, carLength, joint);
    parts.box(s * 0.35, 2.61, 0, 0.009, 0.008, carLength, joint);
    for (let j = 0; j < 12; j++) {
      const z = -10.88 + j * 1.98;
      parts.box(0, 2.606, z, 1.7, 0.012, 0.015, joint);
      for (const x of [-0.72, 0, 0.72]) parts.box(x, 2.6, z + 0.035, 0.012, 0.012, 0.017, dark);
      const grate = parts.box(s * 0.64, 2.599, z + 0.19, 0.25, 0.014, 0.31, trim);
      for (let b = 0; b < 3; b++) parts.box(grate.position.x, 2.587, z + 0.095 + b * 0.095, 0.2, 0.005, 0.014, dark);
    }
    parts.rod([s * 0.98, 2.16, -11.79], [s * 0.98, 2.16, 11.79], 0.02, chrome);
    parts.rod([s * 1.49, 1.9, -11.79], [s * 1.49, 1.9, 11.79], 0.012, chrome);
  }

  const tubeSpots: { s: number; z: number }[] = [];
  for (let j = 0; j < 9; j++) {
    const z = -10.48 + j * 2.62;
    for (const s of [-1, 1]) {
      tubeSpots.push({ s, z });
      const support = parts.box(s * 1.21, 2.431, z, lightWidth + 0.07, 0.07, 2.57, trim);
      support.rotation.z = -s * 0.38;
      parts.box(s * 1.21, 2.387, z + 1.24, 0.26, 0.037, 0.027, chrome).rotation.z = -s * 0.38;
      for (const u of [-0.11, 0.11]) parts.box(s * 1.21 + u, 2.41 - s * u * 0.42, z, 0.008, 0.007, 2.49, chrome);
      parts.box(s * 1.21, 2.378, z, 0.004, 0.003, 2.493, ceiling);
    }
  }

  const stickers = label('Do not lean on door', '#cdc7b6', '#343831', 512, 75);
  const led = ledSign('G   COURT SQ');
  const leaves: AstraLeaf[] = [];
  const addWallPane = (p: Parts, s: number, xc: number, y: number, z: number, w: number, h: number, mat: THREE.Material, target?: string) =>
    p.face(s * xc, y, z, w, h, signRot(s), mat, target);

  // Build reusable batched platform door leaf templates (left d=-1, right d=+1) once so all 4 bays share geometries.
  const platformLeafTemplates = new Map<number, THREE.Group>();
  const buildPlatformLeafTemplate = (d: number): THREE.Group => {
    const existing = platformLeafTemplates.get(d);
    if (existing) {
      const clone = new THREE.Group();
      for (const child of existing.children) {
        if (child instanceof THREE.Mesh) {
          clone.add(new THREE.Mesh(child.geometry, child.material));
        }
      }
      return clone;
    }
    const side = 1;
    const door = new Parts();
    const cz = d * 0.367;
    const ww = 0.734;
    door.box(side * 1.587, 0.438, cz, 0.075, 0.876, ww, brushed, 'doors');
    door.box(side * 1.587, 1.845, cz, 0.075, 0.2, ww, brushed, 'doors');
    for (const e of [-1, 1]) door.box(side * 1.587, 1.31, cz + e * 0.298, 0.075, 0.88, 0.135, brushed, 'doors');
    for (const v of [-1, 1]) {
      door.box(side * 1.541, 1.305 + v * 0.44, cz, 0.032, 0.039, 0.508, rubber, 'doors');
      door.box(side * 1.541, 1.305, cz + v * 0.253, 0.032, 0.898, 0.039, rubber, 'doors');
    }
    addWallPane(door, side, 1.586, 1.31, cz, 0.478, 0.849, doorGlass, 'doors');
    door.box(side * 1.54, 0.969, cz - d * 0.358, 0.034, 1.91, 0.019, rubber, 'doors');
    door.box(side * 1.542, 0.139, cz, 0.022, 0.264, 0.701, brushed, 'doors');
    addWallPane(door, side, 1.542, 0.738, cz, 0.318, 0.047, stickers, 'doors');
    for (const e of [-1, 1]) door.box(side * 1.535, 0.713, cz + e * 0.168, 0.009, 0.009, 0.009, rubber, 'doors');
    const obj = door.batch(false);
    platformLeafTemplates.set(d, obj);
    return obj;
  };

  for (const side of [-1, 1]) {
    for (let k = 0; k < spans.length; k++) {
      const [start, end] = spans[k];
      const z = (start + end) * 0.5;
      const len = end - start;
      parts.box(side * 1.605, 0.49, z, 0.1, 0.98, len, wall);
      parts.box(side * 1.606, 1.965, z, 0.1, 0.25, len, wall);
      for (const edge of [start + 0.055, end - 0.055]) parts.box(side * 1.605, 1.395, edge, 0.1, 0.84, 0.11, brushed);
      const windowCount = len > 3 ? 2 : 1;
      const winLen = (len - 0.18) / windowCount;
      for (let wi = 0; wi < windowCount; wi++) {
        const wz = start + 0.09 + winLen * (wi + 0.5);
        const h = 0.83;
        for (const offset of [-1, 1]) {
          parts.box(side * 1.552, 1.397 + offset * h * 0.5, wz, 0.062, 0.036, winLen, brushed);
          parts.box(side * 1.547, 1.397 + offset * (h * 0.5 - 0.037), wz, 0.035, 0.051, winLen - 0.046, rubber);
          parts.box(side * 1.552, 1.397, wz + offset * winLen * 0.5, 0.054, h, 0.035, brushed);
          parts.box(side * 1.547, 1.397, wz + offset * (winLen * 0.5 - 0.034), 0.033, h - 0.033, 0.045, rubber);
        }
        const rim = parts.mesh(windowGasket(winLen - 0.018, h - 0.01, 0.047, 0.09), brushed, side * 1.525, 1.397, wz);
        rim.rotation.y = signRot(side);
        const inner = parts.mesh(windowGasket(winLen - 0.067, h - 0.057, 0.039, 0.077), rubber, side * 1.523, 1.397, wz);
        inner.rotation.y = signRot(side);
        addWallPane(parts, side, 1.596, 1.397, wz, winLen - 0.087, h - 0.11, sideGlass);
        parts.box(side * 1.568, 1.007, wz, 0.054, 0.036, winLen, brushed);
        parts.box(side * 1.542, 1.43, wz + winLen * 0.22, 0.047, 0.74, 0.012, seal);
        parts.box(side * 1.52, 1.63, wz + winLen * 0.22, 0.026, 0.046, 0.093, trim);
      }
      benchGeos.push(
        addR160BenchBay(parts, {
          side,
          start,
          end,
          bayIndex: k,
          seatMat,
          brushed,
          trim,
          chrome,
          dark,
          rubber,
          stepsPerSeat: 6,
          seats,
        }),
      );
    }

    for (const z of ASTRA_DOOR_X) {
      const width = 1.48;
      parts.box(side * 1.602, 2.05, z, 0.09, 0.35, width, brushed);
      parts.box(side * 1.526, 1.965, z, 0.1, 0.05, width + 0.055, trim, 'doors');
      parts.box(side * 1.524, 2.21, z, 0.08, 0.182, 1.17, dark, 'doors');
      addWallPane(parts, side, 1.477, 2.21, z, 1.1, 0.121, led, 'doors');
      for (const d of [-1, 1]) {
        parts.box(side * 1.6, 0.973, z + d * 0.755, 0.134, 1.95, 0.046, brushed, 'doors');
        parts.box(side * 1.61, 0.018, z, 0.3, 0.028, width, trim, 'doors');
        // Only the platform side (Astra +X, our far wall) slides. Near leaves batch into the shell.
        if (side > 0) {
          const obj = buildPlatformLeafTemplate(d);
          obj.position.z = z;
          placeDoor(obj);
          root.add(obj);
          leaves.push({ g: obj, x0: z, side: d });
        } else {
          const cz = z + d * 0.367;
          const ww = 0.734;
          parts.box(side * 1.587, 0.438, cz, 0.075, 0.876, ww, brushed, 'doors');
          parts.box(side * 1.587, 1.845, cz, 0.075, 0.2, ww, brushed, 'doors');
          for (const e of [-1, 1]) parts.box(side * 1.587, 1.31, cz + e * 0.298, 0.075, 0.88, 0.135, brushed, 'doors');
          for (const v of [-1, 1]) {
            parts.box(side * 1.541, 1.305 + v * 0.44, cz, 0.032, 0.039, 0.508, rubber, 'doors');
            parts.box(side * 1.541, 1.305, cz + v * 0.253, 0.032, 0.898, 0.039, rubber, 'doors');
          }
          addWallPane(parts, side, 1.586, 1.31, cz, 0.478, 0.849, doorGlass, 'doors');
          parts.box(side * 1.54, 0.969, cz - d * 0.358, 0.034, 1.91, 0.019, seal, 'doors');
          parts.box(side * 1.542, 0.139, cz, 0.022, 0.264, 0.701, trim, 'doors');
          addWallPane(parts, side, 1.542, 0.738, cz, 0.318, 0.047, stickers, 'doors');
          for (const e of [-1, 1]) parts.box(side * 1.535, 0.713, cz + e * 0.168, 0.009, 0.009, 0.009, dark, 'doors');
        }
      }
    }
    for (let k = 0; k < 15; k++) {
      const z = -10.67 + k * 1.52;
      if (Math.abs(z) > 11.6) continue;
      parts.rod([side * 0.982, 2.153, z], [side * 0.982, 2.045, z], 0.011, chrome);
      parts.pipe(
        [[side * 0.984, 2.045, z], [side * 0.984, 2.008, z - 0.035], [side * 0.983, 1.95, z - 0.071], [side * 0.98, 1.915, z - 0.068],
          [side * 0.98, 1.892, z], [side * 0.98, 1.915, z + 0.068], [side * 0.983, 1.95, z + 0.071], [side * 0.984, 2.008, z + 0.035]],
        0.012, shoe, undefined, true
      );
    }
  }

  // End LED headers over the gangway openings. The ends stay open so Cars A and C stay walkable.
  for (const far of [-1, 1] as const) {
    const z = far * 11.88;
    const ry = far === -1 ? 0 : Math.PI;
    parts.box(0, 2.236, z - far * 0.08, 1.59, 0.257, 0.13, dark);
    parts.face(0, 2.24, z - far * 0.153, 1.49, 0.188, ry, led);
  }

  root.add(parts.batch());
  for (const g of benchGeos) g.dispose();

  const tubeGeo = new THREE.BoxGeometry(lightWidth, 0.047, 2.503);
  const tubes = tubeSpots.map(({ s, z }) => {
    const mat = new THREE.MeshBasicMaterial({ color: 0xfff4de });
    const mesh = new THREE.Mesh(tubeGeo, mat);
    mesh.position.set(s * 1.21, 2.405, z);
    mesh.rotation.z = -s * 0.38;
    placeInMain(mesh);
    root.add(mesh);
    return { mesh, mat, x: z };
  });

  for (const seat of seats) seat.center.applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  return { group: root, leaves, tubes, seats };
}
