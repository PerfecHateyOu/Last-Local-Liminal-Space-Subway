import { describe, expect, it } from 'bun:test';
import * as THREE from 'three';
import { CarLife } from '../../src/game/carLife';
import { deriveSeededStream } from '../../src/game/seededRng';
import { audioEngine } from '../../src/audio/audioEngine';
import type { PersonObject } from '../../src/types';

function makePassenger(opts: {
  tid: string;
  standing?: boolean;
  archetype?: string;
  x?: number;
  z?: number;
  ry?: number;
}): PersonObject {
  const g = new THREE.Group();
  g.position.set(opts.x ?? 0, 0, opts.z ?? 1.1);
  g.rotation.y = opts.ry ?? Math.PI / 2;
  const head = new THREE.Group();
  g.add(head);
  return {
    g,
    head,
    lEye: new THREE.Mesh(),
    rEye: new THREE.Mesh(),
    lArm: new THREE.Group(),
    rArm: new THREE.Group(),
    torso: new THREE.Group(),
    tid: opts.tid,
    label: opts.tid,
    archetype: opts.archetype,
    baseY: 0,
    baseHeadY: 1.5,
    baseRY: opts.ry ?? Math.PI / 2,
    standing: Boolean(opts.standing),
    skinMat: new THREE.MeshBasicMaterial(),
    shirtMat: new THREE.MeshBasicMaterial(),
  };
}

describe('Checkpoint B: Living subway & environmental immersion', () => {
  it('derives independent deterministic PRNG streams across domains', () => {
    const a1 = deriveSeededStream(42, 'passengers');
    const a2 = deriveSeededStream(42, 'passengers');
    const h1 = deriveSeededStream(42, 'horror');

    const seqA1 = Array.from({ length: 10 }, () => a1.next());
    const seqA2 = Array.from({ length: 10 }, () => a2.next());
    const seqH1 = Array.from({ length: 10 }, () => h1.next());

    expect(seqA1).toEqual(seqA2);
    expect(seqA1).not.toEqual(seqH1);
  });

  it('adds subtle station-braking door glances and drowsy seated nods without ever drifting passenger positions', () => {
    const life = new CarLife();
    life.setSeed(777);

    const seatedStranger = makePassenger({ tid: 's1', standing: false, x: 2.5, z: 1.15, ry: Math.PI / 2 });
    const parent = makePassenger({ tid: 'dad', standing: false, x: -1.5, z: -1.15, ry: 0 });
    const silentExtra = makePassenger({ tid: 'extra', standing: false, x: 4.0, z: 1.15, ry: Math.PI / 2 });
    const people = [seatedStranger, parent, silentExtra];

    const noHabits = new Set<PersonObject>([parent]);
    const still = new Set<PersonObject>([silentExtra]);

    let sawArrivalGlance = false;
    let sawDozeHabit = false;
    let gt = 0;

    for (let i = 0; i < 400; i++) {
      const dt = 0.05;
      gt += dt;
      life.stripHeads(people);
      const approachingStation = gt >= 3 && gt <= 6;
      life.update(people, {
        dt,
        gt,
        speed: approachingStation ? 6 : 12,
        topSpeed: 14,
        reduced: false,
        approachingStation,
        noHabits,
        still,
      });

      if (approachingStation && Math.abs(seatedStranger.life?.headY ?? 0) > 0.02) {
        sawArrivalGlance = true;
      }
      if (seatedStranger.life?.act === 'doze' && (seatedStranger.life?.headX ?? 0) > 0.02) {
        sawDozeHabit = true;
      }

      // World positions MUST NEVER drift (protects moved/extra Car B anomalies)
      expect(seatedStranger.g.position.x).toBe(2.5);
      expect(seatedStranger.g.position.z).toBe(1.15);

      // Parents (noHabits) never receive habits or arrival glances
      expect(parent.life?.act || '').toBe('');
      expect(parent.life?.headX || 0).toBe(0);
      expect(parent.life?.headY || 0).toBe(0);

      // Still extra passenger stays completely frozen
      expect(silentExtra.g.rotation.x).toBe(0);
      expect(silentExtra.g.rotation.z).toBe(0);
      expect(silentExtra.g.scale.y).toBe(1);
    }

    expect(sawArrivalGlance).toBe(true);
    expect(sawDozeHabit).toBe(true);

    // Stripping heads cleanly restores head rotations to zero
    life.stripHeads(people);
    expect(seatedStranger.head.rotation.x).toBeCloseTo(0, 6);
    expect(seatedStranger.head.rotation.y).toBeCloseTo(0, 6);
  });

  it('tracks spatial car-to-car acoustic enclosure state safely across Cars A, B, C, and gangways', () => {
    audioEngine.setCarEnclosure(0, false);
    expect(audioEngine.getCarEnclosureState()).toEqual({ carIndex: 0, inGangway: false });

    audioEngine.setCarEnclosure(1, true);
    expect(audioEngine.getCarEnclosureState()).toEqual({ carIndex: 1, inGangway: true });

    audioEngine.setCarEnclosure(2, false);
    expect(audioEngine.getCarEnclosureState()).toEqual({ carIndex: 2, inGangway: false });

    // Restore neutral Car B
    audioEngine.setCarEnclosure(1, false);
    expect(audioEngine.getCarEnclosureState()).toEqual({ carIndex: 1, inGangway: false });
  });
});
