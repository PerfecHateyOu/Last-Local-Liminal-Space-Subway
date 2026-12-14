/**
 * Echoes: Optional Environmental Storytelling Subsystem for LAST LOCAL.
 *
 * 13 unique environmental discoveries distributed across Cars A, B, and C:
 * passenger memories, abandoned belongings, maintenance records, and unexplained transit incidents.
 *
 * Non-negotiable guarantees:
 * - Strictly optional and non-scorable.
 * - Never alters sanity, suspicion, anomaly scoring, or ending eligibility.
 * - Zero PointLights added to the 3D scene (preserves the <= 6 point light rendering budget).
 * - Persists across sessions in `gtrain-echoes` without duplicate discoveries or duplicate entries.
 */
import * as THREE from 'three';
import { offRecord } from './practice';
import { safeReadJson, safeWriteJson } from './saveManager';
import { t, type TranslationCatalog } from '../i18n';

export type EchoCategory = 'belonging' | 'memory' | 'maintenance' | 'incident';
export type EchoPropKind = 'card' | 'paper' | 'tag' | 'scratch' | 'watch' | 'mitten' | 'bag';

export interface EchoDef {
  id: string;
  title: string;
  category: EchoCategory;
  /** 0 = Car A (Lead), 1 = Car B (Mid), 2 = Car C (Rear). */
  carIndex: 0 | 1 | 2;
  /** Human-readable car code. */
  carLabel: 'Car A' | 'Car B' | 'Car C';
  /** Grounded physical location inside that car. */
  where: string;
  /** Lore text shown when examined. */
  body: string;
  /** Local position inside carAGroup (0), carGroup (1), or carCGroup (2). */
  position: readonly [number, number, number];
  /** Local Y rotation in radians. */
  rotationY?: number;
  /** Lightweight physical prop silhouette. */
  propKind: EchoPropKind;
  /** Subtle muted surface color matching grounded NYC transit materials. */
  colorHex: number;
}

export interface EchoArchiveEntry {
  first: number;
  count: number;
  routeId?: 'G' | 'L' | '7';
  stopName?: string;
}

export type EchoArchive = Record<string, EchoArchiveEntry>;

export interface RideEchoDiscovery {
  id: string;
  title: string;
  category: EchoCategory;
  carIndex: 0 | 1 | 2;
  carLabel: 'Car A' | 'Car B' | 'Car C';
  where: string;
  stop: string;
  routeId?: 'G' | 'L' | '7';
  stationName?: string;
  t: number;
  isNew: boolean;
}

export interface EchoWorldProp {
  def: EchoDef;
  tid: string;
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  visualMat: THREE.MeshLambertMaterial;
  baseColor: number;
}

export const ECHOES_STORAGE_KEY = 'gtrain-echoes';
export const ECHO_TID_PREFIX = 'echo:';
/** Maximum distance (meters) from which a player can examine an Echo. */
export const ECHO_INTERACT_DIST = 3.8;

export const ECHO_CATEGORY_LABELS: Record<EchoCategory, string> = {
  belonging: t('echoes.categories.belonging'),
  memory: t('echoes.categories.memory'),
  maintenance: t('echoes.categories.maintenance'),
  incident: t('echoes.categories.incident'),
};

type EchoId = keyof TranslationCatalog['echoes']['items'];

function echoDef(
  id: EchoId,
  spec: Omit<EchoDef, 'id' | 'title' | 'where' | 'body'>
): EchoDef {
  return {
    id,
    title: t(`echoes.items.${id}.title`),
    where: t(`echoes.items.${id}.where`),
    body: t(`echoes.items.${id}.body`),
    ...spec,
  };
}

/**
 * Initial collection of 13 unique Echoes across Cars A (4), B (5), and C (4).
 * All coordinates are verified clear of seated passengers, center test seats, door bays,
 * and Car B anomaly target hitboxes.
 */
export const ECHOES: readonly EchoDef[] = [
  // --- CAR B (Mid — 5 Echoes) ---
  echoDef('expired_transfer', {
    category: 'belonging',
    carIndex: 1,
    carLabel: 'Car B',
    position: [3.6, 0.48, 1.34],
    rotationY: 0.25,
    propKind: 'card',
    colorHex: 0xc9a646,
  }),
  echoDef('doodled_map', {
    category: 'memory',
    carIndex: 1,
    carLabel: 'Car B',
    position: [-6.8, 0.03, 1.12],
    rotationY: -0.4,
    propKind: 'paper',
    colorHex: 0xd9d2be,
  }),
  echoDef('diner_receipt', {
    category: 'memory',
    carIndex: 1,
    carLabel: 'Car B',
    position: [7.8, 0.025, 0.88],
    rotationY: 0.6,
    propKind: 'paper',
    colorHex: 0xe3decb,
  }),
  echoDef('scratched_glass', {
    category: 'incident',
    carIndex: 1,
    carLabel: 'Car B',
    position: [11.74, 1.32, 0.94],
    rotationY: -Math.PI / 2,
    propKind: 'scratch',
    colorHex: 0xaab4ad,
  }),
  echoDef('stopped_watch', {
    category: 'belonging',
    carIndex: 1,
    carLabel: 'Car B',
    position: [-11.72, 1.05, -0.92],
    rotationY: Math.PI / 2,
    propKind: 'watch',
    colorHex: 0xb7b2a2,
  }),

  // --- CAR A (Lead — 4 Echoes) ---
  echoDef('child_mitten', {
    category: 'belonging',
    carIndex: 0,
    carLabel: 'Car A',
    position: [-15.6, 0.96, 1.4],
    rotationY: 0.35,
    propKind: 'mitten',
    colorHex: 0x9b3e36,
  }),
  echoDef('conductors_log', {
    category: 'maintenance',
    carIndex: 0,
    carLabel: 'Car A',
    position: [-28.28, 1.24, -0.82],
    rotationY: Math.PI / 2,
    propKind: 'paper',
    colorHex: 0xd7cfb8,
  }),
  echoDef('signal_work_order', {
    category: 'maintenance',
    carIndex: 0,
    carLabel: 'Car A',
    position: [-25.8, 0.03, -1.12],
    rotationY: -0.25,
    propKind: 'tag',
    colorHex: 0xc29e4a,
  }),
  echoDef('service_advisory', {
    category: 'incident',
    carIndex: 0,
    carLabel: 'Car A',
    position: [-10.72, 1.36, 0.92],
    rotationY: -Math.PI / 2,
    propKind: 'tag',
    colorHex: 0xc8a349,
  }),

  // --- CAR C (Rear — 4 Echoes) ---
  echoDef('photo_strip', {
    category: 'memory',
    carIndex: 2,
    carLabel: 'Car C',
    position: [15.2, 0.96, -1.4],
    rotationY: -0.2,
    propKind: 'card',
    colorHex: 0xd6d1c4,
  }),
  echoDef('abandoned_backpack', {
    category: 'belonging',
    carIndex: 2,
    carLabel: 'Car C',
    position: [28.18, 0.2, 0.86],
    rotationY: -0.45,
    propKind: 'bag',
    colorHex: 0x35495e,
  }),
  echoDef('river_ticket_stubs', {
    category: 'incident',
    carIndex: 2,
    carLabel: 'Car C',
    position: [11.8, 0.03, -0.86],
    rotationY: 0.4,
    propKind: 'paper',
    colorHex: 0xbcb7a5,
  }),
  echoDef('trestle_memo', {
    category: 'maintenance',
    carIndex: 2,
    carLabel: 'Car C',
    position: [28.28, 1.26, -0.82],
    rotationY: -Math.PI / 2,
    propKind: 'paper',
    colorHex: 0xcfc7b0,
  }),
];

export const ECHO_IDS: readonly string[] = ECHOES.map((e) => e.id);

export const ECHO_BY_ID: Readonly<Record<string, EchoDef>> = Object.fromEntries(
  ECHOES.map((e) => [e.id, e])
);

export function isEchoTid(tid: string | null | undefined): boolean {
  return typeof tid === 'string' && tid.startsWith(ECHO_TID_PREFIX);
}

export function echoIdFromTid(tid: string | null | undefined): string | null {
  if (!isEchoTid(tid)) return null;
  const id = tid!.slice(ECHO_TID_PREFIX.length);
  return ECHO_BY_ID[id] ? id : null;
}

export function echoTidOf(id: string): string {
  return `${ECHO_TID_PREFIX}${id}`;
}

/**
 * Reads persisted Echo discoveries safely, dropping unknown IDs or malformed entries.
 */
export function loadEchoArchive(): EchoArchive {
  const raw = safeReadJson<unknown>(ECHOES_STORAGE_KEY, {});
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: EchoArchive = {};
  for (const [id, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!ECHO_BY_ID[id] || !val || typeof val !== 'object' || Array.isArray(val)) continue;
    const rec = val as Record<string, unknown>;
    const first = typeof rec.first === 'number' && Number.isFinite(rec.first) ? rec.first : Date.now();
    const count = typeof rec.count === 'number' && Number.isFinite(rec.count) && rec.count > 0 ? Math.floor(rec.count) : 1;
    const entry: EchoArchiveEntry = { first, count };
    if (rec.routeId === 'G' || rec.routeId === 'L' || rec.routeId === '7') entry.routeId = rec.routeId;
    if (typeof rec.stopName === 'string' && rec.stopName.length > 0) entry.stopName = rec.stopName;
    out[id] = entry;
  }
  return out;
}

export function countDiscoveredEchoes(archive: EchoArchive = loadEchoArchive()): number {
  return ECHO_IDS.filter((id) => Boolean(archive[id])).length;
}

export interface EchoRecordResult {
  valid: boolean;
  isNew: boolean;
  saved: boolean;
  archive: EchoArchive;
}

/**
 * Records an Echo discovery to persistent storage (unless off-record: practice, debug, or Free Play).
 * Strictly deduplicated by Echo ID so an Echo never creates duplicate archive entries.
 */
export function recordEchoDiscovery(
  id: string,
  meta: { routeId?: 'G' | 'L' | '7'; stopName?: string; now?: number; forceOffRecord?: boolean } = {}
): EchoRecordResult {
  const def = ECHO_BY_ID[id];
  const archive = loadEchoArchive();
  if (!def) {
    return { valid: false, isNew: false, saved: false, archive };
  }
  const existing = archive[id];
  const isNew = !existing;
  if (meta.forceOffRecord || offRecord()) {
    return { valid: true, isNew, saved: false, archive };
  }
  const now = meta.now ?? Date.now();
  const nextArchive: EchoArchive = {
    ...archive,
    [id]: {
      first: existing?.first ?? now,
      count: (existing?.count ?? 0) + 1,
      routeId: meta.routeId ?? existing?.routeId,
      stopName: meta.stopName ?? existing?.stopName,
    },
  };
  const writeRes = safeWriteJson(ECHOES_STORAGE_KEY, nextArchive);
  return { valid: true, isNew, saved: writeRes.ok, archive: writeRes.ok ? nextArchive : archive };
}

/**
 * Tracks Echoes discovered during the active Story Mode ride (deduplicated per ride).
 */
export class RideEchoTracker {
  private discovered = new Map<string, RideEchoDiscovery>();

  public reset(): void {
    this.discovered.clear();
  }

  public has(id: string): boolean {
    return this.discovered.has(id);
  }

  public record(
    def: EchoDef,
    info: { stop: string; t: number; isNew: boolean; routeId?: 'G' | 'L' | '7'; stationName?: string }
  ): { added: boolean; entry: RideEchoDiscovery } {
    const existing = this.discovered.get(def.id);
    if (existing) {
      return { added: false, entry: existing };
    }
    const entry: RideEchoDiscovery = {
      id: def.id,
      title: def.title,
      category: def.category,
      carIndex: def.carIndex,
      carLabel: def.carLabel,
      where: def.where,
      stop: info.stop,
      ...(info.routeId ? { routeId: info.routeId } : {}),
      ...(info.stationName ? { stationName: info.stationName } : {}),
      t: info.t,
      isNew: info.isNew,
    };
    this.discovered.set(def.id, entry);
    return { added: true, entry };
  }

  public list(): RideEchoDiscovery[] {
    return Array.from(this.discovered.values());
  }
}

/**
 * Builds lightweight, grounded 3D props for all 13 Echoes across Cars A, B, and C.
 * Uses zero PointLights and minimal shared geometry so rendering/memory budgets stay flat.
 */
export function buildEchoWorldProps(parents: {
  carA: THREE.Group;
  carB: THREE.Group;
  carC: THREE.Group;
  registerTarget: (root: THREE.Object3D, tid: string, label: string, keep?: () => boolean) => void;
}): { props: EchoWorldProp[]; dispose: () => void } {
  const geos: Record<EchoPropKind, THREE.BufferGeometry> = {
    card: new THREE.BoxGeometry(0.11, 0.008, 0.07),
    paper: new THREE.BoxGeometry(0.22, 0.008, 0.16),
    tag: new THREE.BoxGeometry(0.14, 0.2, 0.01),
    scratch: new THREE.BoxGeometry(0.26, 0.14, 0.01),
    watch: new THREE.CylinderGeometry(0.036, 0.036, 0.018, 10),
    mitten: new THREE.BoxGeometry(0.14, 0.05, 0.11),
    bag: new THREE.BoxGeometry(0.28, 0.36, 0.16),
  };
  const hitGeo = new THREE.BoxGeometry(0.38, 0.34, 0.34);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const materials: THREE.Material[] = [hitMat];
  const props: EchoWorldProp[] = [];

  for (const def of ECHOES) {
    const group = new THREE.Group();
    group.position.set(def.position[0], def.position[1], def.position[2]);
    if (def.rotationY) group.rotation.y = def.rotationY;

    const visualMat = new THREE.MeshLambertMaterial({
      color: def.colorHex,
      emissive: 0x1a1710,
      emissiveIntensity: 0.35,
    });
    materials.push(visualMat);

    const mesh = new THREE.Mesh(geos[def.propKind], visualMat);
    mesh.name = `echo-prop-${def.id}`;
    group.add(mesh);

    // Slightly larger invisible hit volume makes subtle floor/ledge props comfortable to aim at
    // without distorting their grounded visual scale.
    const hitMesh = new THREE.Mesh(hitGeo, hitMat);
    hitMesh.name = `echo-hit-${def.id}`;
    group.add(hitMesh);

    const parent = def.carIndex === 0 ? parents.carA : def.carIndex === 1 ? parents.carB : parents.carC;
    parent.add(group);

    const tid = echoTidOf(def.id);
    parents.registerTarget(group, tid, def.title, () => group.visible);
    props.push({ def, tid, group, hitMesh, visualMat, baseColor: def.colorHex });
  }

  return {
    props,
    dispose: () => {
      for (const p of props) {
        p.group.parent?.remove(p.group);
      }
      Object.values(geos).forEach((g) => g.dispose());
      hitGeo.dispose();
      materials.forEach((m) => m.dispose());
    },
  };
}
