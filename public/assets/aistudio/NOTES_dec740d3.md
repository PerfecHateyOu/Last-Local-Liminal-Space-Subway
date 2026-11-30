# Astra car port — notes

**What this is:** Astra's train car (from the Astra Last Local remake) ported into
Bill's real game as Car B, delivered as `astra-car-port.patch` against main
`b04b94c` (verified: `git apply --check` passes on a pristine main checkout).
CAR ONLY, per Bill's call — no platform, no Astra passengers, no PA voices.
Nothing was pushed; the working clone is in `./repo` on branch `astra-car-port`.
The pre-change scene map is in `MAP.md` next to this file.

## What was ported

Astra's car shell, whole: speckled floor, walls and window band with gasketed
glazing, the orange/yellow scoop-seat benches, stanchions and grab rails with
hanging straps, four sliding door pairs per side with glazed leaves and
"Do not lean on door" stickers, door-top LED signs, 9 twin ceiling tube
fixtures, and the end bulkheads with their windows, fleet number (5632), and
G bullet. Geometry and materials are Astra's own code, carried over nearly
verbatim (see file list).

## How it fits the real game (the core adaptation)

- **Axes:** Astra builds along Z; the real game runs along X. The car is built
  in Astra's coordinates inside a holder group rotated y=+90°, which maps
  Astra's length onto the game's X and Astra's platform side (+x) onto the
  game's platform side (−z). No scaling — Astra's proportions are exact.
- **Orchestration stays with the real game.** Astra's `update()` (its own
  anomaly names, flicker model, door driver) was *not* imported. Instead the
  builder exposes Astra's moving parts through the game's existing interfaces:
  - Each platform-side door group and each tube lens is re-parented into an
    unrotated wrapper group in carGroup via `Object3D.attach()` (world
    transform preserved). gameState's per-frame door write
    (`position.x = x0 + side·0.62·doorOpen`) and its per-index light
    visibility toggles therefore work **unchanged**, and each wrapper's
    `position.x` is the true along-car coordinate the anomaly NEAR_X filter
    expects.
  - Light segments: 18 now (9 fixtures × 2 sides), up from 12. Every consumer
    (blackout, tube flicker, Nightmare bulb-out, lighttemp anomaly) is
    index/length-agnostic and works as-is.
- **Consist re-spacing:** Astra's car is 23.8 m vs the old 18 m, so Cars A/C
  shift 2.9 m outward (group offsets; their children use absolute coords, so
  everything moves together), gangways re-centre at x=±12.65 with the same
  1.5 m gap, and the walk constants in gameState.ts move with them (gangway
  collision planes ±11.78/±11.98, gangway aisle zones to ±13.5, consist clamp
  ±29.9, near-door range [10.5, 13.3], car-index thresholds ±13.1,
  crossing zones [±11.68, ±13.5]). Those constants are the only gameState
  geometry edits.

## Interactive objects — preserved, re-homed

Nothing interactive was replaced by an Astra static version:

- **Canvas ads** (across + near): same AdObjects, canvases, tids, and redraw
  hooks; moved to Astra's frieze band (y 2.07) at x = ±10.5, ±4.9, 0 (across)
  and ±10.5, ±4.9 (near) — span centres verified clear of Astra's door-top
  LED housings (doorways at ±2.85, ±8.45). Three across ads remain within the
  anomaly NEAR_X reach, as before.
- **Route maps:** same objects; now flanking the centre ad at x=±1.45 (their
  old ±4.5 spots would collide with the moved ads).
- **Window panes + decals:** same hit-plane/decal construction (shared
  sticker/stain textures, per-pane jitter); panes sit on Astra's platform-side
  window centres [−6.635, −1.02, 1.02, 4.665, 6.635] at window height 1.397.
  Index 3 (x=4.665) keeps the tutorial's teaching-sticker role.
- **Gangway doors:** the game's own swinging doors (frame, pivot, wire-glass
  window, pull handle, `gangway:front`/`gangway:rear` targets) rebuilt at
  x=∓11.88 in Astra's bulkheads, skinned in Astra's brushed steel.
- **Passengers:** all the game's own models, untouched except three seat
  moves where the old spot is now an Astra doorway: s1 2.35→4.4,
  s2 −2.6→−1.5, c5 3.15→5.6 — all onto Astra bench spans. Seat fit verified
  visually (screenshots in `./shots/`): the parents sit correctly on the
  scoop seats.
- **Tactile strips:** the game's own, at Astra's four platform doorways.

## Adaptations and judgment calls

1. **Bulkhead doorway cut.** Astra's bulkheads are solid with a decorative
   end door — the real game walks through them. In the ported car.ts the
   centre door assembly is omitted and the panels split (bottom panels to
   ±1.06 centres, side boxes narrowed, top panel raised) leaving a real
   doorway |x| < ~0.51 up to y=2.02. Bulkhead windows, fleet number, G
   bullet, and ribs stay. The game's gangway door fills the opening.
2. **LED signs are static** ('G   COURT SQ'). Astra regenerated the sign
   material when text changed; the real ride is always Court Sq-bound (no
   reverse direction exists), so the dynamic machinery wasn't ported.
3. **`scene.environment`** is now set (Astra's generated environment map) in
   buildScene. Astra's PBR materials need it to read as metal/glass. Side
   effect to know about: it also reflects in the game's other
   MeshStandardMaterials (steel poles, gangway parts, any standard-material
   GLB characters). Lambert/Basic materials ignore it. It looked right in
   the visual check, but it's the one global change in the patch.
4. **LightSegObject.mat type** changed MeshBasicMaterial →
   MeshStandardMaterial (Astra's tube material). The lighttemp anomaly now
   also tints `emissive` (Astra tubes glow through emissive; tinting only
   `color` would leave a warm glow under a blue shell), and the ride reset
   restores emissive too — both guarded, so they no-op on materials without
   an emissive channel. `flickerOneTube`'s cold-check reads `color`, which
   the anomaly still sets, so it keeps working.
5. **Car B PointLights** spread to x=[−9,−3,3,9], y=2.45 for the longer,
   taller car.
6. **Door slide distance** stays the game's 0.62 m (Astra's own driver used
   0.685). At full open, Astra's leaves (0.734 wide) still overlap the
   doorway edges by ~12 cm total. Reads fine in the screenshots; one number
   to tweak if Bill wants them fully recessed.

## Deliberately NOT ported

- Astra's poster/route-map faces and frames (the game's canvas ads/maps
  take their place on the same band).
- Astra's simplified adjacent-car shells (the game's Cars A/C stay, with
  their passengers).
- Astra's passengers, platform, station, and scene orchestration; Astra's
  `update()` and anomaly vocabulary.
- Astra's `routeMap()`/`adPoster()` texture painters (they draw Astra's own
  route/ads) and `releaseMaterial()` (only needed for runtime sign/poster
  swapping).

## Files changed

- **New:** `src/graphics/astraGeometry.ts` (Astra geometry.ts verbatim),
  `src/graphics/astraMaterials.ts` (Astra materials subset),
  `src/graphics/astraCar.ts` (Astra car.ts with the adaptations above;
  returns `{ holder, doors, tubes }` instead of Astra's update/dispose API).
- **`src/graphics/subwayCarBuilder.ts`:** buildCar replaced (Astra shell +
  wrappers + re-homed interactives), buildAds/buildRouteMaps repositioned,
  buildAdjacentCars group offsets, buildGangways re-centred, three
  passenger seat moves, Car B light positions, scene.environment,
  LightSegObject type.
- **`src/game/gameState.ts`:** walk/consist constants for the longer car;
  light reset also restores emissive.
- **`src/game/anomalyManager.ts`:** lighttemp tints emissive as well as
  color (4 lines).

## Verification (all on the ported copy)

- `bun install` — clean (193 packages).
- `bun x tsc --noEmit` (the repo's lint) — **clean, no errors**.
- `bun run build` (vite) — **passes** (only the pre-existing chunk-size
  warning).
- `bun test` (unit) — **36/36 pass**.
- Playwright subset (SwiftShader headless Chromium, test-mode build):
  - smoke + car-life + characters + flicker-rule: **18 passed, 1 failed** —
    car-life's passing-train timing test ("late at 5"). Re-ran car-life
    alone on the port: **10/10 pass**. The same test passes on unmodified
    main; the failing assertion is a `Math.random()` draw in pass-planning
    code the patch doesn't touch. Verdict: flake.
  - fair-anomalies + flow-and-motion + atmosphere-polish + glb-passengers +
    person-keep-out + route-consistency: **20 passed, 2 failed** —
    atmosphere-polish's "pausing holds it" (passed on isolated re-run:
    flake) and flow-and-motion's "softens the camera flash"
    (camera-flash element not found after takePolaroidPhoto). The
    flow-and-motion test **fails identically on unmodified main** in this
    environment (verified by stash + run), so it is a pre-existing
    environment failure, not a port regression.
  - Total across the subset: **48 passed, 3 failed — all 3 accounted for**
    (2 flakes that pass on re-run, 1 pre-existing failure on main).
- Visual check: 4 screenshots from a live test-mode session (`./shots/`):
  seated at the station, looking toward each gangway, and under way in the
  tunnel. Seat fit, ads, maps, LED signs, tactile strips, open doorway at
  the station, and tunnel darkness all read correctly.
- The full 58-file Playwright suite was **not** run (the subset above is
  the scene/ride/anomaly-relevant slice; a full run is several hours under
  SwiftShader here).

## What Bill should look at closely

1. **scene.environment** (buildScene) — the one global rendering change;
   check GLB passenger swaps and Cars A/C steel under it on a real GPU.
2. **The walk constants** in gameState.ts — playtest walking the full
   consist: gangway door bumps, the narrow aisle zones, and the ±29.9
   clamp at the far ends of Cars A/C.
3. **Door slide 0.62 vs Astra's 0.685** — cosmetic; bump if the leaves
   look under-opened.
4. **The horizontal grab rail** at z=∓1.49, y=1.90 passes just in front of
   the ad cards' bottom edge (~4 cm) — visible in shot 03; it reads as a
   rail in front of the ads, which real cars do, but worth an eye.
5. Seat-height delta is nil in practice (Astra cushion ≈ the 0.5 m the
   figures were built for — confirmed in the screenshots), but check the
   moved passengers (s1/s2/c5) in their crowd scenes at stops 7–8.
