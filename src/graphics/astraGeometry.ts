/**
 * Astra remake geometry (last-local-remake-astra @ afe9e89, src/scene/geometry.ts),
 * remapped from that car's Z-long axis onto this game's X-long axis.
 *
 * A point (x, y, z) in Astra space lands at (z, y, -x) here: length runs along X,
 * and Astra's +X platform wall becomes our far wall (negative Z, the platform side).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { createSingleSeatShell } from './seatBench';

const cube = new THREE.BoxGeometry();
const panel = new THREE.PlaneGeometry();
const remap = new THREE.Matrix4().makeRotationY(Math.PI / 2);

type Point = [number, number, number];

/** Bake an Astra-space object into this game's axes. The mesh stays parented where it is. */
export function placeInMain(obj: THREE.Object3D) {
  obj.updateMatrix();
  remap.clone().multiply(obj.matrix).decompose(obj.position, obj.quaternion, obj.scale);
}

/**
 * A door leaf built in Astra space: spin the group onto our axis so sliding `position.x`
 * still opens it along the car, and the leaf's own offset rides along with it.
 */
export function placeDoor(group: THREE.Group) {
  const along = group.position.z;
  group.position.set(along, group.position.y, -group.position.x);
  group.rotation.set(0, Math.PI / 2, 0);
  group.scale.set(1, 1, 1);
}

export class Parts {
  group = new THREE.Group();

  mesh(geo: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, target?: string) {
    const obj = new THREE.Mesh(geo, material);
    obj.position.set(x, y, z);
    if (target) obj.userData.target = target;
    this.group.add(obj);
    return obj;
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, mat: THREE.Material, target?: string) {
    const obj = this.mesh(cube, mat, x, y, z, target);
    obj.scale.set(w, h, d);
    return obj;
  }

  bevel(x: number, y: number, z: number, w: number, h: number, d: number, r: number, mat: THREE.Material, target?: string) {
    return this.mesh(new RoundedBoxGeometry(w, h, d, 2, r), mat, x, y, z, target);
  }

  face(x: number, y: number, z: number, w: number, h: number, ry: number, mat: THREE.Material, target?: string) {
    const obj = this.mesh(panel, mat, x, y, z, target);
    obj.scale.set(w, h, 1);
    obj.rotation.y = ry;
    return obj;
  }

  rod(a: Point, b: Point, r: number, mat: THREE.Material, target?: string, sides = 6) {
    const p = new THREE.Vector3(...a);
    const q = new THREE.Vector3(...b);
    const delta = q.clone().sub(p);
    const center = p.add(q).multiplyScalar(0.5);
    const geo = new THREE.CylinderGeometry(r, r, delta.length(), sides, 1, true);
    const obj = this.mesh(geo, mat, center.x, center.y, center.z, target);
    obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
    return obj;
  }

  pipe(points: Point[], r: number, mat: THREE.Material, target?: string, closed = false) {
    const curve = new THREE.CatmullRomCurve3(
      points.map((p) => new THREE.Vector3(...p)),
      closed,
      'centripetal'
    );
    const tubular = closed ? points.length : Math.max(6, points.length * 2);
    return this.mesh(new THREE.TubeGeometry(curve, tubular, r, 5, closed), mat, 0, 0, 0, target);
  }

  /**
   * Merge by material. `bakeAxis` writes this game's X-long axis into the geometry, for a group
   * that stays unrotated. Door leaves pass false and are turned by placeDoor instead, so sliding
   * the group doesn't get the axis swap twice.
   */
  batch(bakeAxis = true) {
    const bins = new Map<string, { material: THREE.Material; geometries: THREE.BufferGeometry[] }>();
    const tempGeos = new Set<THREE.BufferGeometry>();
    for (const child of this.group.children) {
      if (!(child instanceof THREE.Mesh)) continue;
      const mat = child.material as THREE.Material;
      const key = mat.uuid;
      if (!bins.has(key)) bins.set(key, { material: mat, geometries: [] });
      child.updateMatrix();
      const geo = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone();
      geo.applyMatrix4(child.matrix);
      if (bakeAxis) geo.applyMatrix4(remap);
      for (const attr of Object.keys(geo.attributes)) {
        if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') geo.deleteAttribute(attr);
      }
      bins.get(key)!.geometries.push(geo);
      if (child.geometry !== cube && child.geometry !== panel) {
        tempGeos.add(child.geometry);
      }
    }
    this.group.clear();
    tempGeos.forEach((g) => g.dispose());
    for (const data of bins.values()) {
      const geo = mergeGeometries(data.geometries, false);
      if (!geo) throw new Error('Incompatible subway geometry');
      const mesh = new THREE.Mesh(geo, data.material);
      this.group.add(mesh);
      data.geometries.forEach((g) => g.dispose());
    }
    return this.group;
  }
}

export function standard(color: THREE.ColorRepresentation, metalness = 0, roughness = 0.64) {
  if (metalness < 0.5 && roughness >= 0.45) {
    return new THREE.MeshLambertMaterial({ color });
  }
  return new THREE.MeshPhongMaterial({
    color,
    shininess: Math.round((1 - roughness) * 85 + 15),
    specular: metalness >= 0.6 ? 0x8a8c86 : 0x3c3a35,
  });
}

/** Solid watertight NYC R160 sculpted fiberglass seat shell. */
export function seatShell(n = 10) {
  return createSingleSeatShell(n);
}

/** Sheet-metal trim and a radiused rubber gasket around a window. */
export function windowGasket(w: number, h: number, thickness: number, radius: number) {
  const round = (path: THREE.Path, width: number, height: number, r: number) => {
    const a = width / 2;
    const b = height / 2;
    path.moveTo(-a + r, -b);
    path.lineTo(a - r, -b);
    path.quadraticCurveTo(a, -b, a, -b + r);
    path.lineTo(a, b - r);
    path.quadraticCurveTo(a, b, a - r, b);
    path.lineTo(-a + r, b);
    path.quadraticCurveTo(-a, b, -a, b - r);
    path.lineTo(-a, -b + r);
    path.quadraticCurveTo(-a, -b, -a + r, -b);
  };
  const shape = new THREE.Shape();
  const hole = new THREE.Path();
  round(shape, w, h, radius);
  round(hole, w - 2 * thickness, h - 2 * thickness, Math.max(0.015, radius - thickness));
  shape.holes.push(hole);
  return new THREE.ShapeGeometry(shape, 2);
}
