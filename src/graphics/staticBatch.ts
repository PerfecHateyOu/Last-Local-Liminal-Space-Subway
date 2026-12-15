/**
 * Static mesh batching utility for procedural subway geometry.
 * Merges static sibling Mesh children sharing the same material into a single
 * non-indexed BufferGeometry per material while leaving InstancedMeshes, nested
 * dynamic groups, and explicitly skipped objects untouched.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export function mergeStaticChildren(
  group: THREE.Group,
  opts?: {
    skip?: ReadonlySet<THREE.Object3D>;
    trackedGeos?: THREE.BufferGeometry[];
  }
): void {
  const skip = opts?.skip;
  const bins = new Map<THREE.Material, { meshes: THREE.Mesh[]; geos: THREE.BufferGeometry[] }>();

  for (const child of group.children) {
    if (skip?.has(child)) continue;
    if (!(child instanceof THREE.Mesh) || child instanceof THREE.InstancedMesh) continue;
    if (Array.isArray(child.material)) continue;
    if (child.children.length > 0) continue;

    child.updateMatrix();
    const raw = child.geometry;
    const baked = raw.index ? raw.toNonIndexed() : raw.clone();
    baked.applyMatrix4(child.matrix);
    for (const attr of Object.keys(baked.attributes)) {
      if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') {
        baked.deleteAttribute(attr);
      }
    }
    const entry = bins.get(child.material) ?? { meshes: [], geos: [] };
    entry.meshes.push(child);
    entry.geos.push(baked);
    bins.set(child.material, entry);
  }

  for (const [mat, { meshes, geos }] of bins) {
    if (meshes.length < 2) {
      for (const g of geos) g.dispose();
      continue;
    }
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) continue;

    for (const m of meshes) {
      group.remove(m);
    }
    const batched = new THREE.Mesh(merged, mat);
    group.add(batched);
    opts?.trackedGeos?.push(merged);
  }
}
