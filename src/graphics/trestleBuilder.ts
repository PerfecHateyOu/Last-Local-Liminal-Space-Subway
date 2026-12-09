/**
 * The Newtown Creek trestle (Operation Skyward, Phase 1).
 *
 * The real G crosses under Newtown Creek in a tunnel between Greenpoint Av and 21 St. In the
 * game, at Critical sanity, the train climbs out onto a steel trestle over the creek instead,
 * with the Long Island City and Manhattan skyline at dusk, then drops back underground before
 * Court Sq. The car interior keeps its flat fluorescent light, so the door tick stays readable.
 *
 * Cost: everything is built once. The skyline is one canvas texture on a cylinder plus a few
 * beacon meshes; rain is two textured strips outside the windows. The whole group is hidden
 * (zero cost) except near and during the open-air stretch.
 */
import * as THREE from 'three';
import { FORWARD_X } from '../constants';

/** Distance between passing steel bents, and the wrap length for scrolling them. */
const BENT_SPACING = 9;
const BENT_WRAP = 90;
/** Beacons glow slower than 1 Hz (photosensitivity: nothing pulses fast). */
const BEACON_HZ = 0.4;

const _trestleDummy = new THREE.Object3D();
const _hiddenScaleMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

export class TrestleBuilder {
  /** Fixed scenery: sky, skyline, water, beacons, rain. */
  public group = new THREE.Group();
  /** Steel bents and rails that scroll past with the train. */
  public steel: Array<{ m: THREE.Object3D; base: number }> = [];
  public steelGroup = new THREE.Group();

  private rainMats: THREE.MeshBasicMaterial[] = [];
  private skyMat!: THREE.ShaderMaterial;
  private beaconMat: THREE.MeshBasicMaterial;
  private skyline!: THREE.Mesh;
  private legInst!: THREE.InstancedMesh;
  private braceInst!: THREE.InstancedMesh;
  private beamInst!: THREE.InstancedMesh;
  private postInst!: THREE.InstancedMesh;
  private readonly bentCount = Math.floor(BENT_WRAP / BENT_SPACING);

  constructor(parent: THREE.Object3D) {
    this.group.visible = false;
    this.steelGroup.visible = false;
    parent.add(this.group, this.steelGroup);

    this.buildSky();
    this.buildSkyline();
    this.buildWater();
    this.buildRain();
    this.buildSteel();
    this.beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0.9, fog: false });
    this.placeBeacons();
  }

  private buildSky() {
    // Gradient dome: sodium haze at the horizon, bruised violet above, twilight navy overhead.
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uViolet: { value: new THREE.Color('#1c162b') },
        uNavy: { value: new THREE.Color('#0c1022') },
        uHaze: { value: new THREE.Color('#ff9944') },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uViolet; uniform vec3 uNavy; uniform vec3 uHaze;
        varying vec3 vDir;
        void main() {
          float h = vDir.y;
          vec3 c = mix(uViolet, uNavy, smoothstep(0.05, 0.6, h));
          c = mix(c, uHaze * 0.6, exp(-max(h, 0.0) * 12.0) * 0.75);   // haze band at the horizon
          if (h < 0.0) c = mix(uHaze * 0.18, uNavy * 0.6, smoothstep(0.0, -0.2, h));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.skyMat = mat;
    // Inside the camera's 90 m far plane.
    const dome = new THREE.Mesh(new THREE.SphereGeometry(85, 32, 16), mat);
    dome.renderOrder = -2;
    dome.frustumCulled = false;
    this.group.add(dome);
  }

  /** Update elevated sky dome palette for Free Play lighting moods (restored to default dusk on reset). */
  public setSkyTheme(violet: string, navy: string, haze: string) {
    if (!this.skyMat) return;
    this.skyMat.uniforms.uViolet.value.set(violet);
    this.skyMat.uniforms.uNavy.value.set(navy);
    this.skyMat.uniforms.uHaze.value.set(haze);
  }

  /** Tower silhouettes with lit window grids, drawn once. Returns tower tops for beacons. */
  private towers: Array<{ u: number; top: number }> = [];

  private buildSkyline() {
    const W = 2048;
    const H = 256;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, W, H);
    let rng = 7;
    const rand = () => ((rng = (rng * 16807) % 2147483647) / 2147483647);
    for (let pass = 0; pass < 2; pass++) {
      // Far row (paler, shorter), then near row (darker, taller).
      let x = 0;
      while (x < W) {
        const w = 18 + rand() * (pass ? 46 : 30);
        const h = (pass ? 40 : 24) + rand() * (pass ? 150 : 70) * (rand() < 0.12 ? 1.5 : 1);
        const top = H - Math.min(H - 6, h);
        g.fillStyle = pass ? '#07080d' : '#141420';
        g.fillRect(x, top, w, H - top);
        // Window grid: mostly dark, some warm, a few cold.
        for (let wy = top + 5; wy < H - 4; wy += 6) {
          for (let wx = x + 3; wx < x + w - 3; wx += 5) {
            const r = rand();
            if (r < (pass ? 0.16 : 0.08)) {
              g.fillStyle = r < 0.02 ? 'rgba(170,200,255,0.75)' : 'rgba(255,200,120,0.8)';
              g.fillRect(wx, wy, 2, 3);
            }
          }
        }
        if (pass && h > 140) this.towers.push({ u: (x + w / 2) / W, top: top / H });
        x += w + (pass ? rand() * 10 : rand() * 4);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.repeat.set(2, 1);
    tex.anisotropy = 8; // three clamps this to what the GPU supports
    // Alpha cutout instead of blending: the empty sky above the towers is skipped, not blended.
    const mat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, side: THREE.BackSide, fog: false });
    this.skyline = new THREE.Mesh(new THREE.CylinderGeometry(72, 72, 22, 64, 1, true), mat);
    this.skyline.position.y = 1; // base about 10 m below the windows: we're up on the trestle
    this.skyline.renderOrder = -1;
    this.skyline.frustumCulled = false;
    this.group.add(this.skyline);
  }

  private placeBeacons() {
    // One red light on top of each tall tower, in both repeats of the texture (1 InstancedMesh).
    const towers = this.towers.slice(0, 8);
    if (!towers.length) return;
    const geo = new THREE.SphereGeometry(0.28, 8, 6);
    const inst = new THREE.InstancedMesh(geo, this.beaconMat, towers.length * 2);
    let idx = 0;
    for (const t of towers) {
      for (const rep of [0, 0.5]) {
        const ang = (t.u / 2 + rep) * Math.PI * 2;
        const y = 1 + 11 - t.top * 22 + 0.4;
        _trestleDummy.position.set(Math.sin(ang) * 71, y, Math.cos(ang) * 71);
        _trestleDummy.rotation.set(0, 0, 0);
        _trestleDummy.scale.set(1, 1, 1);
        _trestleDummy.updateMatrix();
        inst.setMatrixAt(idx++, _trestleDummy.matrix);
      }
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    this.skyline.add(inst);
  }

  private buildWater() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const g = c.getContext('2d')!;
    g.fillStyle = '#070912';
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = 'rgba(255, 145, 60, 0.14)';
    for (let i = 0; i < 35; i++) {
      g.fillRect(Math.random() * 256, Math.random() * 256, 14 + Math.random() * 32, 2);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(8, 8);
    tex.anisotropy = 8;
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(400, 400),
      new THREE.MeshBasicMaterial({ map: tex, fog: false })
    );
    water.rotation.x = -Math.PI / 2;
    water.position.y = -12;
    this.group.add(water);
  }

  /** Rain on the glass: streak strips just outside each side's windows, along the whole consist. */
  private buildRain() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const g = c.getContext('2d')!;
    let rng = 3;
    const rand = () => ((rng = (rng * 16807) % 2147483647) / 2147483647);
    g.clearRect(0, 0, 256, 256);
    g.lineCap = 'round';
    for (let i = 0; i < 70; i++) {
      const x = rand() * 256;
      const y = rand() * 256;
      const len = 10 + rand() * 26;
      g.strokeStyle = `rgba(210,220,235,${0.25 + rand() * 0.35})`;
      g.lineWidth = 0.8 + rand() * 0.9;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x - len * 0.35, y + len); // slanted back by the train's speed
      g.stroke();
    }
    [-1, 1].forEach((s) => {
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      // Seen from inside, streaks slant down and run to the left of the screen; on the strip
      // where screen-left is not the back of the train (toward Car C), mirror it.
      const back = s === -FORWARD_X ? 1 : -1;
      tex.repeat.set(back * (57 / 1.2), 0.85 / 1.2);
      tex.anisotropy = 8;
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.6, depthWrite: false, fog: false });
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(57, 0.85), mat);
      strip.position.set(0, 1.325, s * 1.6);
      if (s > 0) strip.rotation.y = Math.PI;
      this.group.add(strip);
      this.rainMats.push(mat);
    });
  }

  /** Steel bents (the trestle's legs and cross-beams) and guard rails that pass the windows. */
  private buildSteel() {
    const steel = new THREE.MeshLambertMaterial({ color: 0x2a2e33 });
    const rust = new THREE.MeshLambertMaterial({ color: 0x3a2a24 });
    const count = this.bentCount;

    const legGeo = new THREE.BoxGeometry(0.35, 12, 0.35);
    const braceGeo = new THREE.BoxGeometry(0.12, 7, 0.12);
    const beamGeo = new THREE.BoxGeometry(0.4, 0.5, 5.6);
    const postGeo = new THREE.BoxGeometry(0.08, 1.3, 0.08);

    this.legInst = new THREE.InstancedMesh(legGeo, steel, count * 2);
    this.braceInst = new THREE.InstancedMesh(braceGeo, rust, count * 2);
    this.beamInst = new THREE.InstancedMesh(beamGeo, steel, count);
    this.postInst = new THREE.InstancedMesh(postGeo, steel, count * 2);
    this.legInst.frustumCulled = false;
    this.braceInst.frustumCulled = false;
    this.beamInst.frustumCulled = false;
    this.postInst.frustumCulled = false;
    this.steelGroup.add(this.legInst, this.braceInst, this.beamInst, this.postInst);

    for (let i = 0; i < count; i++) {
      const proxy = new THREE.Object3D();
      this.steel.push({ m: proxy, base: i * BENT_SPACING });
      this.writeBentMatrices(i, i * BENT_SPACING - BENT_WRAP / 2, true);
    }
    this.legInst.instanceMatrix.needsUpdate = true;
    this.braceInst.instanceMatrix.needsUpdate = true;
    this.beamInst.instanceMatrix.needsUpdate = true;
    this.postInst.instanceMatrix.needsUpdate = true;

    // Continuous guard rails along the open stretch (shared geometry).
    const railGeo = new THREE.BoxGeometry(400, 0.07, 0.07);
    [-1, 1].forEach((s) => {
      const rail = new THREE.Mesh(railGeo, steel);
      rail.position.set(0, 0.85, s * 2.45);
      this.group.add(rail);
    });
  }

  private writeBentMatrices(i: number, x: number, visible: boolean) {
    if (!visible) {
      this.beamInst.setMatrixAt(i, _hiddenScaleMatrix);
      this.legInst.setMatrixAt(i * 2, _hiddenScaleMatrix);
      this.legInst.setMatrixAt(i * 2 + 1, _hiddenScaleMatrix);
      this.braceInst.setMatrixAt(i * 2, _hiddenScaleMatrix);
      this.braceInst.setMatrixAt(i * 2 + 1, _hiddenScaleMatrix);
      this.postInst.setMatrixAt(i * 2, _hiddenScaleMatrix);
      this.postInst.setMatrixAt(i * 2 + 1, _hiddenScaleMatrix);
      return;
    }

    _trestleDummy.scale.set(1, 1, 1);
    _trestleDummy.rotation.set(0, 0, 0);
    _trestleDummy.position.set(x, -0.75, 0);
    _trestleDummy.updateMatrix();
    this.beamInst.setMatrixAt(i, _trestleDummy.matrix);

    for (let si = 0; si < 2; si++) {
      const s = si === 0 ? -1 : 1;
      const idx = i * 2 + si;

      _trestleDummy.rotation.set(0, 0, 0);
      _trestleDummy.position.set(x, -6.6, s * 2.6);
      _trestleDummy.updateMatrix();
      this.legInst.setMatrixAt(idx, _trestleDummy.matrix);

      _trestleDummy.rotation.set(s * 0.5, 0, 0);
      _trestleDummy.position.set(x, -4.5, s * 2.6);
      _trestleDummy.updateMatrix();
      this.braceInst.setMatrixAt(idx, _trestleDummy.matrix);

      _trestleDummy.rotation.set(0, 0, 0);
      _trestleDummy.position.set(x, 0.2, s * 2.45);
      _trestleDummy.updateMatrix();
      this.postInst.setMatrixAt(idx, _trestleDummy.matrix);
    }
  }

  /**
   * Per frame. `outside(x)` says whether a point at world x (train frame) is in the open (not in
   * tunnel). Bents stream past toward Car C (see FORWARD_X).
   * `show` is whether any open air is in view.
   */
  public update(GT: number, dt: number, pos: number, speed: number, show: boolean, outside: (x: number) => boolean, reduced: boolean, rainLevel: number) {
    this.group.visible = show;
    this.steelGroup.visible = show;
    if (!show) return;
    for (let i = 0; i < this.steel.length; i++) {
      const it = this.steel[i];
      const x = FORWARD_X * ((((it.base - pos) % BENT_WRAP) + BENT_WRAP) % BENT_WRAP - BENT_WRAP / 2);
      const vis = outside(x);
      it.m.position.x = x;
      it.m.visible = vis;
      this.writeBentMatrices(i, x, vis);
    }
    this.legInst.instanceMatrix.needsUpdate = true;
    this.braceInst.instanceMatrix.needsUpdate = true;
    this.beamInst.instanceMatrix.needsUpdate = true;
    this.postInst.instanceMatrix.needsUpdate = true;

    // Far skyline: a hint of parallax as the train moves (drifting back, toward Car C, on the
    // side your seat faces).
    this.skyline.rotation.y = FORWARD_X * pos * 0.0006;
    for (let i = 0; i < this.rainMats.length; i++) {
      this.rainMats[i].opacity = 0.6 * rainLevel;
    }
    if (!reduced) {
      // Rain runs down and is pushed back by the train's speed.
      for (let i = 0; i < this.rainMats.length; i++) {
        const map = this.rainMats[i].map!;
        map.offset.y += dt * 0.9;
        map.offset.x += dt * speed * 0.02;
      }
      this.beaconMat.opacity = 0.55 + 0.4 * Math.sin(GT * Math.PI * 2 * BEACON_HZ);
    } else {
      this.beaconMat.opacity = 0.9; // steady
    }
  }

  public reset() {
    this.group.visible = false;
    this.steelGroup.visible = false;
    this.setSkyTheme('#1c162b', '#0c1022', '#ff9944');
  }

  public dispose() {
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    const texs = new Set<THREE.Texture>();
    const collect = (root: THREE.Object3D) => {
      root.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.geometry) geos.add(m.geometry);
        if (Array.isArray(m.material)) {
          m.material.forEach((mat) => mats.add(mat));
        } else if (m.material) {
          mats.add(m.material);
        }
      });
    };
    collect(this.group);
    collect(this.steelGroup);
    mats.forEach((mat) => {
      const bm = mat as THREE.MeshBasicMaterial;
      if (bm.map) texs.add(bm.map);
      mat.dispose();
    });
    texs.forEach((t) => t.dispose());
    geos.forEach((g) => g.dispose());
    this.group.removeFromParent().clear();
    this.steelGroup.removeFromParent().clear();
  }
}
