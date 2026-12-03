import { describe, expect, test, afterEach } from 'bun:test';
import * as THREE from 'three';
import { PolaroidManager, STARTING_FILM } from '../../src/game/polaroidManager';
import { routeManager } from '../../src/game/routeManager';

afterEach(() => {
  routeManager.setRoute('G');
});

describe('Phase 5 Free Play unlimited Polaroid film & bounded memory', () => {
  test('Story Mode decrements film and stops at 0 while Free Play shoots unlimitedly with 24-print cap', () => {
    const pm = new PolaroidManager();
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    // Minimal mock renderer: snapPhoto gracefully catches drawImage if canvas unavailable
    const renderer = {
      domElement: { width: 100, height: 100, toDataURL: () => '' },
      render: () => {},
    } as unknown as THREE.WebGLRenderer;

    // 1. Story Mode preserves exact 8-shot film budget
    expect(pm.remainingFilm).toBe(STARTING_FILM);
    for (let i = 0; i < STARTING_FILM; i++) {
      const shot = pm.snapPhoto(scene, camera, renderer, [], 1, 'G', i, 0, '2');
      expect(shot).not.toBeNull();
    }
    expect(pm.remainingFilm).toBe(0);
    expect(pm.snapPhoto(scene, camera, renderer, [], 1, 'G', 9, 0, '2')).toBeNull();

    // 2. Free Play unlimitedFilm never blocks even when remainingFilm is 0 and caps photos at 24
    pm.reset();
    pm.remainingFilm = 0;
    for (let i = 0; i < 30; i++) {
      const shot = pm.snapPhoto(scene, camera, renderer, [], 1, 'G', i, 0, '2', { unlimitedFilm: true });
      expect(shot).not.toBeNull();
    }
    expect(pm.remainingFilm).toBe(0); // untouched
    expect(pm.photos.length).toBe(24); // bounded in-memory rolling cap
    pm.reset();
  });

  test('all routes provide valid stop lists for Free Play station jump', () => {
    for (const id of ['G', 'L', '7'] as const) {
      routeManager.setRoute(id);
      const stops = routeManager.activeRoute.stops;
      expect(stops.length).toBe(14); // 1-indexed (0 is '', 1..13 are stops)
      for (let s = 2; s < stops.length; s++) {
        expect(stops[s].length).toBeGreaterThan(0);
      }
    }
  });
});
