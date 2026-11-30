/**
 * Shared NYC sculpted fiberglass subway bench geometry, semi-gloss
 * fiberglass material, and under-seat heater + steel divider bay builder.
 *
 * Uses the original classic NYC MTA warm orange / amber / ochre fiberglass
 * palette (`#cc6428`, `#d58934`, `#e5ab48`, `#c66b2d`) across a continuous,
 * watertight sculpted bench with subtle seat contours, closed end-cheeks,
 * under-seat heater grilles, and grounded steel doorway end dividers.
 *
 * Used uniformly across Car B (astraCar.ts) and Cars A & C (astra/car.ts)
 * in Astra local coordinates:
 *   - Local +X extends from the car wall toward the aisle (0 at wall, ~0.58m front lip).
 *   - Local +Y is height above the car floor (0 floor, ~0.48m seat pan, ~0.986m top crest).
 *   - Local Z runs along the bench length (-length/2 .. +length/2).
 */
import * as THREE from 'three';

/** Original NYC MTA warm orange / amber / ochre fiberglass seat palette. */
export const SEAT_PALETTE = ['#cc6428', '#d58934', '#e5ab48', '#c66b2d'] as const;
/** Original 8-seat repeating bay color pattern from Astra. */
export const SEAT_PATTERN = [0, 1, 2, 2, 1, 0, 3, 1] as const;

/**
 * Closed ergonomic subway bench cross-section profile (clockwise in XY when viewed from +Z):
 * - Smooth rolled top crest tucked cleanly beneath the window sill (y ~ 0.986m)
 * - Gentle reclined backrest with lumbar curve
 * - Supportive seat pan aligned to passenger hip height (y ~ 0.475–0.482m)
 * - Thick waterfall bullnose front lip (peaking at x = 0.580m)
 * - Solid underside return and rear wall backing (~7–8.5cm structural thickness)
 */
const BENCH_PROFILE: ReadonlyArray<readonly [number, number]> = [
  // Top rolled crest (wall -> backrest top)
  [0.056, 0.976],
  [0.072, 0.986],
  [0.098, 0.985],
  [0.118, 0.968],
  // Reclined backrest with gentle lumbar contour
  [0.128, 0.875],
  [0.144, 0.765],
  [0.165, 0.658],
  [0.205, 0.562],
  [0.275, 0.498],
  // Ergonomic seat pan (stays cleanly > 0.47m across 0.48 < x < 0.56)
  [0.365, 0.476],
  [0.440, 0.476],
  [0.492, 0.480],
  [0.524, 0.482],
  [0.548, 0.482],
  // Thick rounded waterfall bullnose lip (all x > 0.56 face outward +X)
  [0.565, 0.470],
  [0.577, 0.453],
  [0.580, 0.432],
  [0.571, 0.411],
  // Solid underside return & rear wall closure
  [0.550, 0.398],
  [0.485, 0.395],
  [0.320, 0.398],
  [0.135, 0.425],
  [0.056, 0.520],
  [0.046, 0.755],
  [0.046, 0.955],
];

/** Per-vertex ergonomic scoop weights: [panYDrop, backrestXPush]. */
const PROFILE_SCOOP_WEIGHTS: ReadonlyArray<readonly [number, number]> = BENCH_PROFILE.map(([x, y], idx) => {
  // Subtle lumbar hollow along mid-lower backrest (indices 4..8)
  let backPush = 0;
  if (idx >= 4 && idx <= 8) {
    const t = 1 - Math.abs(idx - 6) / 2.6;
    backPush = Math.max(0, t) * 0.0085;
  }
  // Subtle seat-pan contour dip across the sitting zone (indices 9..13), keeping y > 0.471m
  let panDrop = 0;
  if (idx >= 9 && idx <= 13 && y > 0.46) {
    const center = 0.465;
    const dist = Math.abs(x - center) / 0.115;
    panDrop = Math.max(0, 1 - dist * dist) * 0.0065;
  }
  return [panDrop, backPush] as const;
});

/** Precompute cumulative perimeter distances for clean distortion-free V texture coordinates. */
const PROFILE_V: number[] = (() => {
  const dists = [0];
  let total = 0;
  for (let i = 1; i <= BENCH_PROFILE.length; i++) {
    const [x0, y0] = BENCH_PROFILE[i - 1];
    const [x1, y1] = BENCH_PROFILE[i % BENCH_PROFILE.length];
    total += Math.hypot(x1 - x0, y1 - y0);
    dists.push(total);
  }
  return dists.map((d) => d / total);
})();

let cachedFiberglassMap: THREE.CanvasTexture | null = null;

/**
 * Cached 8-band procedural semi-gloss fiberglass texture encoding the original
 * warm orange/amber/ochre seat pattern `[0, 1, 2, 2, 1, 0, 3, 1]` along U (128px per seat),
 * overlaid with subtle molded seam shading, lumbar crevice AO, bullnose crest sheen,
 * and fine gelcoat micro-grain.
 *
 * Uses only basic 2D canvas operations so headless unit-test mocks work seamlessly.
 */
export function createFiberglassTexture(): THREE.CanvasTexture {
  if (cachedFiberglassMap) return cachedFiberglassMap;
  const bandW = 128;
  const width = bandW * SEAT_PATTERN.length; // 1024px across 8 seat bands
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // 1. Paint each of the 8 repeating seat bands with its exact original MTA fiberglass color
    for (let b = 0; b < SEAT_PATTERN.length; b++) {
      const bx = b * bandW;
      ctx.fillStyle = SEAT_PALETTE[SEAT_PATTERN[b]];
      ctx.fillRect(bx, 0, bandW, height);

      // Subtle molded ridge + crevice seam at the boundary between adjacent seat slots
      const leftSeam = ctx.createLinearGradient(bx, 0, bx + 14, 0);
      leftSeam.addColorStop(0.0, 'rgba(38, 16, 4, 0.20)');
      leftSeam.addColorStop(0.22, 'rgba(255, 240, 210, 0.10)');
      leftSeam.addColorStop(1.0, 'rgba(38, 16, 4, 0)');
      ctx.fillStyle = leftSeam;
      ctx.fillRect(bx, 0, 14, height);

      const rightSeam = ctx.createLinearGradient(bx + bandW - 14, 0, bx + bandW, 0);
      rightSeam.addColorStop(0.0, 'rgba(38, 16, 4, 0)');
      rightSeam.addColorStop(0.78, 'rgba(255, 240, 210, 0.10)');
      rightSeam.addColorStop(1.0, 'rgba(38, 16, 4, 0.20)');
      ctx.fillStyle = rightSeam;
      ctx.fillRect(bx + bandW - 14, 0, 14, height);
    }

    // 2. Subtle vertical profile shading along perimeter V (crest highlight -> lumbar AO -> pan -> bullnose -> underside)
    const vShade = ctx.createLinearGradient(0, 0, 0, height);
    vShade.addColorStop(0.00, 'rgba(255, 244, 224, 0.10)'); // Top rolled crest sheen
    vShade.addColorStop(0.14, 'rgba(255, 244, 224, 0.02)'); // Upper backrest
    vShade.addColorStop(0.28, 'rgba(36, 14, 4, 0.12)');     // Lumbar crease soft AO
    vShade.addColorStop(0.42, 'rgba(255, 244, 224, 0.04)'); // Main seat pan
    vShade.addColorStop(0.54, 'rgba(255, 246, 228, 0.13)'); // Waterfall bullnose highlight
    vShade.addColorStop(0.66, 'rgba(32, 12, 4, 0.18)');     // Under-lip roll shadow
    vShade.addColorStop(0.84, 'rgba(24, 10, 4, 0.26)');     // Underside shadow
    vShade.addColorStop(1.00, 'rgba(32, 14, 4, 0.08)');     // Rear return
    ctx.fillStyle = vShade;
    ctx.fillRect(0, 0, width, height);

    // 3. Deterministic fine fiberglass gelcoat micro-grain across all 8 bands
    let seed = 0x51a7c3d1;
    const nextRand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 2400; i++) {
      const gx = Math.floor(nextRand() * width);
      const gy = Math.floor(nextRand() * height);
      const bright = nextRand() > 0.5;
      ctx.fillStyle = bright ? 'rgba(255, 244, 222, 0.045)' : 'rgba(42, 18, 6, 0.045)';
      ctx.fillRect(gx, gy, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  cachedFiberglassMap = tex;
  return tex;
}

/**
 * Semi-gloss molded fiberglass seat material carrying the original warm orange/amber/ochre palette.
 * - `'standard'` (Car B): low metalness (0.06) + 0.25 roughness matches the original sheen cleanly
 *   under warm overhead point lights without requiring an environment map.
 * - `'phong'` (Cars A & C): calibrated warm semi-gloss specular matching Car B under the same lights.
 */
export function createSeatMaterial(mode: 'standard' | 'phong'): THREE.MeshStandardMaterial | THREE.MeshPhongMaterial {
  const map = createFiberglassTexture();
  if (mode === 'standard') {
    return new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map,
      metalness: 0.06,
      roughness: 0.25,
    });
  }
  return new THREE.MeshPhongMaterial({
    color: '#ffffff',
    map,
    specular: '#6c5a46',
    shininess: 72,
  });
}

/**
 * Builds a single continuous, watertight sculpted fiberglass bench of `length`
 * meters containing `seatCount` subtly contoured individual seating positions, complete
 * with flat triangulated end-cheeks at both z = ±length/2 whose UVs match their adjacent seat band.
 */
export function buildBenchGeometry(
  length: number,
  seatCount: number,
  stepsPerSeat = 6,
  bayIndex = 0,
): THREE.BufferGeometry {
  const safeSeats = Math.max(1, Math.round(seatCount));
  const totalSteps = Math.max(4, safeSeats * Math.max(2, stepsPerSeat));
  const cols = totalSteps + 1;
  const ringLen = BENCH_PROFILE.length;
  const halfLen = length * 0.5;
  const patternLen = SEAT_PATTERN.length;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // 1. Continuous lofted outer shell (ringLen + 1 rows to close seam cleanly)
  for (let j = 0; j <= ringLen; j++) {
    const pIdx = j % ringLen;
    const [baseX, baseY] = BENCH_PROFILE[pIdx];
    const [panDrop, backPush] = PROFILE_SCOOP_WEIGHTS[pIdx];
    const vCoord = PROFILE_V[j];

    for (let i = 0; i <= totalSteps; i++) {
      const uNorm = i / totalSteps;
      const z = -halfLen + uNorm * length;

      // Subtle per-seat ergonomic scoop that tapers smoothly to 0 at every divider ridge and both ends
      const seatPos = uNorm * safeSeats;
      const slotPhase = seatPos - Math.floor(seatPos);
      const scoop = Math.pow(Math.sin(Math.PI * slotPhase), 1.6);

      const x = baseX - backPush * scoop;
      const y = baseY - panDrop * scoop;

      positions.push(x, y, z);
      // Map each seat i cleanly onto band (i + bayIndex) % 8 of the fiberglass texture
      uvs.push((seatPos + bayIndex) / patternLen, vCoord);
    }

    if (j > 0) {
      for (let i = 0; i < totalSteps; i++) {
        const a = (j - 1) * cols + i;
        const b = a + cols;
        // Outward winding: +Y on seat pan, +X on front bullnose lip
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }

  // 2. Watertight flat end caps at z = -halfLen (-Z normal) and z = +halfLen (+Z normal)
  // Dedicated non-shared vertices preserve crisp end-cheek normals when computeVertexNormals() runs.
  const contour2D = BENCH_PROFILE.map(([x, y]) => new THREE.Vector2(x, y));
  const capTris = THREE.ShapeUtils.triangulateShape(contour2D, []);

  for (const capSign of [-1, 1] as const) {
    const capZ = capSign * halfLen;
    const baseVertex = positions.length / 3;
    // Sample the middle of the first (-Z) or last (+Z) seat band so each closed cheek matches its seat color
    const capU = ((capSign < 0 ? 0.5 : safeSeats - 0.5) + bayIndex) / patternLen;
    for (let j = 0; j < ringLen; j++) {
      const [x, y] = BENCH_PROFILE[j];
      positions.push(x, y, capZ);
      uvs.push(capU, 0.16 + (1 - Math.min(1, Math.max(0, (y - 0.39) / 0.6))) * 0.34);
    }
    for (const [ia, ib, ic] of capTris) {
      const a = BENCH_PROFILE[ia];
      const b = BENCH_PROFILE[ib];
      const c = BENCH_PROFILE[ic];
      const crossZ = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      // +Z cap requires CCW (crossZ > 0); -Z cap requires CW (crossZ < 0)
      const wantFlip = capSign > 0 ? crossZ < 0 : crossZ > 0;
      if (wantFlip) {
        indices.push(baseVertex + ia, baseVertex + ic, baseVertex + ib);
      } else {
        indices.push(baseVertex + ia, baseVertex + ib, baseVertex + ic);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Single-seat watertight shell preserving the legacy `seatShell(n)` helper API
 * and unit-test contract (outward +Y seat pan, outward +X bullnose lip, solid closed ends).
 */
export function createSingleSeatShell(n = 10): THREE.BufferGeometry {
  return buildBenchGeometry(0.462, 1, Math.max(4, n), 0);
}

export interface BenchPartsBuilder {
  mesh(geo: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, target?: string): THREE.Mesh;
  box(x: number, y: number, z: number, w: number, h: number, d: number, mat: THREE.Material, target?: string): THREE.Mesh;
  rod(a: [number, number, number], b: [number, number, number], r: number, mat: THREE.Material, target?: string, sides?: number): THREE.Mesh;
  pipe(points: [number, number, number][], r: number, mat: THREE.Material, target?: string, closed?: boolean): THREE.Mesh;
}

export interface BenchSeat {
  center: THREE.Vector3;
  halfWidth: number;
}

export interface R160BenchBayOptions {
  side: number;
  start: number;
  end: number;
  bayIndex?: number;
  seatMat: THREE.Material;
  brushed: THREE.Material;
  trim: THREE.Material;
  chrome: THREE.Material;
  dark: THREE.Material;
  rubber: THREE.Material;
  stepsPerSeat?: number;
  seats?: BenchSeat[];
}

/**
 * Builds a complete longitudinal subway bench bay:
 * 1. Continuous sculpted fiberglass bench with closed end-cheeks in the original warm MTA palette
 * 2. Brushed stainless support apron, recessed heater cabinet, dark floor toe-kick, and slatted horizontal HVAC heater grille
 * 3. Grounded stainless-steel doorway end dividers with rubber edge trim, perimeter grab bar, and floor-to-ceiling chrome stanchions
 *
 * Returns the temporary bench BufferGeometry so the caller can `.dispose()` it right after `parts.batch()`.
 */
export function addR160BenchBay(parts: BenchPartsBuilder, opts: R160BenchBayOptions): THREE.BufferGeometry {
  const { side, start, end, bayIndex = 0, seatMat, brushed, trim, chrome, dark, rubber, stepsPerSeat = 6 } = opts;
  const z = (start + end) * 0.5;
  const len = end - start;
  const benchLen = Math.max(0.5, len - 0.14);
  const seatCount = Math.max(2, Math.round(benchLen / 0.49));
  const slotWidth = benchLen / seatCount;
  for (let i = 0; i < seatCount; i++) {
    opts.seats?.push({
      center: new THREE.Vector3(side * 1.19, 0, z - benchLen * 0.5 + slotWidth * (i + 0.5)),
      halfWidth: slotWidth * 0.5,
    });
  }

  // 1. Continuous sculpted fiberglass bench with original 8-seat color rhythm
  const benchGeo = buildBenchGeometry(benchLen, seatCount, stepsPerSeat, bayIndex);
  const benchMesh = parts.mesh(benchGeo, seatMat, side * 1.59, 0, z, 'seat');
  benchMesh.rotation.y = side > 0 ? Math.PI : 0;

  // 2. Under-seat brushed steel support apron + recessed heater enclosure + dark toe-kick plinth
  parts.box(side * 1.335, 0.376, z, 0.49, 0.044, benchLen + 0.004, brushed, 'seat');
  parts.box(side * 1.385, 0.222, z, 0.37, 0.268, benchLen - 0.004, trim);
  parts.box(side * 1.425, 0.045, z, 0.29, 0.090, benchLen - 0.012, dark);

  // Slatted horizontal HVAC / heater vent grille along the riser front face
  const grilleLen = Math.max(0.24, benchLen - 0.14);
  parts.box(side * 1.196, 0.215, z, 0.012, 0.145, grilleLen, dark);
  for (const by of [0.140, 0.290]) {
    parts.box(side * 1.190, by, z, 0.018, 0.014, grilleLen + 0.02, brushed);
  }
  for (const ly of [0.178, 0.215, 0.252]) {
    parts.box(side * 1.191, ly, z, 0.014, 0.011, grilleLen - 0.01, brushed);
  }
  const mullionBays = Math.max(2, Math.round(grilleLen / 0.62));
  for (let m = 0; m <= mullionBays; m++) {
    const mz = z - grilleLen * 0.5 + (m / mullionBays) * grilleLen;
    parts.box(side * 1.190, 0.215, mz, 0.016, 0.156, 0.018, trim);
  }

  // 3. Grounded brushed-steel doorway end dividers + integrated chrome stanchion poles
  for (const edge of [start + 0.055, end - 0.055]) {
    // Floor-mounted steel hip windscreen panel closing the bench end cleanly
    parts.box(side * 1.315, 0.44, edge, 0.53, 0.84, 0.024, brushed, 'seat');
    parts.box(side * 1.430, 0.92, edge, 0.29, 0.14, 0.024, brushed, 'seat');
    parts.box(side * 1.320, 0.02, edge, 0.50, 0.04, 0.034, dark);
    // Protective rubber aisle-edge trim on the steel divider
    parts.box(side * 1.045, 0.44, edge, 0.022, 0.85, 0.030, rubber, 'seat');

    // Perimeter chrome grab-bar rail framing the doorway divider
    parts.pipe(
      [
        [side * 1.55, 0.99, edge],
        [side * 1.34, 0.99, edge],
        [side * 1.24, 0.94, edge],
        [side * 1.07, 0.86, edge],
        [side * 1.02, 0.81, edge],
        [side * 1.015, 0.42, edge],
        [side * 1.015, 0.12, edge],
      ],
      0.017,
      chrome,
    );
    // Floor-to-ceiling vertical chrome doorway stanchion pole (preserves exact aisle clearance)
    parts.rod([side * 0.995, 0, edge], [side * 0.995, 2.164, edge], 0.019, chrome);
    parts.rod([side * 0.995, 0.80, edge], [side * 1.05, 0.80, edge], 0.014, chrome);
    for (const yy of [0.016, 0.065, 2.128]) {
      parts.rod(
        [side * 0.995, yy, edge],
        [side * 0.995, yy + 0.018, edge],
        yy === 0.016 ? 0.061 : 0.030,
        chrome,
      );
    }
    parts.pipe(
      [
        [side * 0.995, 2.0, edge],
        [side * 0.99, 2.15, edge],
        [side * 1.017, 2.3, edge],
        [side * 1.14, 2.42, edge],
      ],
      0.016,
      chrome,
    );
  }

  return benchGeo;
}
