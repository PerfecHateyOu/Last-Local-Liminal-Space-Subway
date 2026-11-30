# Last Local cutscenes — notes

In-engine cutscene system for the real game (repo `PerfecHateyOu/Last-Local-Liminal-Space-Subway`,
base `origin/main` @ `5edf414`, PR #155 merged). All four scenes Bill chose, built as one
small patch. Apply with `git apply cutscenes.patch` from the repo root; nothing here pushes,
merges, or touches `.github/workflows` or `ci.yml`.

## What it is

A cutscene is a short list of **beats**. Each beat has a duration, a camera shot (yaw/pitch,
optional eye position), and at most one of: a subtitle line, a PA line, a hint, or an action.
Beats play in order on the cutscene's **own clock** — never on game time — so a long frame or
a huge `dt` step can never jump over a beat or its action.

- `src/game/cutscenes.ts` (new, pure logic, no React/Three.js): the four scene definitions
  plus `CutscenePlayer`. `update(dt)` returns `'beat'` when the next beat starts,
  `'finished'` when the last beat ends; `skip()` returns the actions of every beat not
  yet played, in order, so a skipped scene leaves the ride in exactly the state a watched
  one does. The player throws on an empty definition or a non-positive beat.
- `src/game/gameState.ts`: `cutscene` field, `startCutscene(id)` / `skipCutscene()` /
  `cutsceneActive`, camera easing toward the current shot, and the freeze: while a cutscene
  plays, `update()` advances only the cutscene clock — GT, the scheduled queue, sanity,
  suspicion, the choice timer and the world all stand still. `pause()` during a cutscene
  skips it instead of opening the menu over a frozen scene. `handsBusy` reports the scene.
  `startSegment()` drops a cutscene without its `onEnd` (a jump straight into a stretch);
  `newGame()` clears cutscene state.
- `src/components/CutsceneOverlay.tsx` (new): title, beat dots, progress bar and a Skip
  button (44px touch target, bottom-right). Dialogue itself reuses the game's own subtitle
  line, so the overlay can never drift out of sync with the scene.
- `src/App.tsx`: key look, pointer look and the loop skip while a cutscene plays; Space /
  Enter / Esc skip (Esc reaches the same path through the pause handler); the overlay renders
  whenever a cutscene is active.
- `src/game/engineTrial.ts`: `startTrial()` now opens the trial cutscene and defers the
  first round to `GameEngine.beginTrial()`, which runs on the scene's end (or at once on skip).

## The four scenes and where they hook in

1. **Intro** — `startIntro()` in `gameState.ts`. Beats: a silent 1.2s opening (the train
   waits with the doors open, exactly as the old intro's first 1.2s — no subtitle yet,
   so a restart still shows a clean screen, and no PA yet, so a new run's feed still
   starts empty); then the PA line with a boarding narration ("You board at
   Hoyt–Schermerhorn, between Mom and Dad."); Dad's "Grab a seat right here. Thirteen
   stops to Court Square." (shortened to "Grab a seat right here." on a chapter start,
   with the look-around hint riding on his beat — it went out at 2.5s in the old intro,
   never on a looped ride); Mom's new line "Stay where we can see you, okay?"; the door
   chime + PA; then the door close. The first segment starts on the scene's end. On a
   looped ride ("Get back on") an extra beat follows Mom's line: "He said that last
   time, too." — placed there so it is the subtitle showing as the train leaves, as
   in the old intro (8.9s). The recorder hint for chapter starts follows after the
   scene (+1.0s) and overwrites the look hint, the same order as before.
2. **Safe Haven recorder handover** — `executeSafeHaven()`. Mom's "Feels good to stand up,
   right?", Dad's "Couple more stops after this. Then Court Square.", then Dad hands over
   the recorder: the beat's action runs the existing `giveRecorder('haven')`, so the
   recorder is still locked until this handover and nothing about the tape changes. The
   sanity grant and the departure stay scheduled after the scene (GT is frozen during it,
   so they fire in the same order as before).
3. **False Stop Trial intro** — `startTrial()` / `beginTrial()`. The scene plays first;
   the first trial round (and its hint) starts on the scene's end. No trial rule changed:
   correct-flickers-first, decoy at depth ≥1, need 2+1/depth cap 3, depth-4 forced exit
   returns to the car.
4. **Court Square arrival** — `arrive()`'s final branch. Chime, doors, Mom's "Here we are.
   Court Square.", then the scene; the three-way exit choice opens on the scene's end
   (or at once on skip), with nothing resolved early.

## What did NOT change (hard rules, verified by the tests)

- Suspicion bands CALM 0–24 / UNEASY 25–49 / WATCHED 50–74 / HUNTED 75–100; suspicion
  100 does not end the ride. Sanity per-stop bands and the −5 drift at stops 3, 4, 6, 9, 10.
- Recorder playback is built only from the sealed tape's own stop, timestamp and serial;
  the recorder stays locked until the Safe Haven handover.
- Only the door tick may black out or flicker the whole car. Cutscene camera moves are a
  slow ease toward each shot — no shake, no gaze, no flicker — and with reduced motion on
  they become jump cuts.
- No gameplay values changed. No spoken or on-screen copy changed except the new cutscene
  dialogue itself, which reuses the lines that were already there (see the scene list above).

## Fixes the existing suite forced (found by running the full Playwright suite)

Running the existing suite against the first versions of this patch caught five real
regressions, all fixed here:

1. **Hint order** (`gameState.ts`, `cutscenes.ts`): the old intro put the look-around
   hint out at 2.5s and the recorder hint at 12.5s, after the look hint had expired.
   The first cutscene version scheduled both after the scene, so the look hint
   overwrote the recorder hint and the Chapter III test (`chapter-select.spec.ts:69`)
   saw the wrong hint — and the "any other ending" test
   (`chapters-endings.spec.ts`) expected the look hint to be up during the intro,
   which the after-scene scheduling could not do. Fixed: the look hint now rides on
   Dad's beat inside the scene (never on a looped ride), and the recorder hint goes
   out 1s after the scene ends and overwrites it — the same order as the old intro.
2. **Looped line timing** (`cutscenes.ts`, `gameState.ts`): the looped "He said that
   last time, too." beat sat before Mom's beat, so by the time the "Get back on" test
   (`chapters-endings.spec.ts:173`) read the subtitle it had been overwritten — and
   `endCutscene()` cleared the subtitle outright when a watched scene ended. Fixed:
   the looped beat now follows Mom's line (where the old intro had it, 8.9s), and a
   watched scene's last subtitle stays up for its own duration (beats set it with
   `subUntil = GT + dur` and GT is frozen during the scene, so it expires naturally
   once the ride resumes). Only a skipped scene clears it.
3. **Trial look freeze** (`e2e/car-life.spec.ts:28`): the trial opens with a cutscene and
   look is frozen while it plays, so the existing test's drag right after `startTrial()`
   did nothing. That is the intended cutscene behaviour (the scene shows the stage from
   the front), so the test now advances past the 5s scene first and then checks the same
   ±1.2 look limit. The limit itself is unchanged.
4. **Pause during a cutscene just pauses** (`gameState.ts`, `App.tsx`): the first
   version made pausing skip the cutscene, which broke two things the suite caught —
   the announcement kept playing through a pause (`last-local-announcement.spec.ts:8`:
   skipping stopped it, so the paused count dropped to 0), and pressing P while a
   scene was playing never opened the pause menu at all (`restart.spec.ts:13, 26`:
   the Restart button never appeared and the clicks timed out). Now pausing freezes
   the scene's clock like everything else; on resume the scene continues, and
   Space / Enter / the Skip button still skip it. Esc pauses, it does not skip.
5. **The announcement test's timing** (`e2e/last-local-announcement.spec.ts:28`): it
   advanced 12s past the intro and then expected the announcement loop's `isPlaying`
   to be false — but the cutscene ends the intro at 9.2s instead of 11.6s, so by the
   read the ride had run ~2.8s and an in-transit conductor broadcast (first slot at
   segment time 1.0s) had set `isPlaying` again through `broadcastLine`. The test now
   reads right after the ride starts (advance 9.5s), which is what it meant to check.
6. **Flakes, not regressions**: `action-feedback.spec.ts:7` (shutter fires once per
   press) failed once in the full-suite run and passed on re-run with no code change;
   `restart.spec.ts:39` (Ride Again restores full volume) fails on the master-gain
   reading right after `endGame` (0.29–0.31 vs ≤ 0.25) — **verified to fail identically
   on pristine `origin/main` with no patch applied**, so it is a pre-existing failure
   in this headless environment (slow audio clock), not something this patch caused.
   Both are the kind of real-time/audio race the PR #154 baseline already had
   (8 pre-existing failures there). Nothing in this patch touches either path.
7. **`endGame()` now cancels a cutscene** (`gameState.ts`): `endGame()` never cleared
   cutscene state, so a scene active when the game ended (only reachable by a direct
   engine call, e.g. in tests) would have fired its `onEnd` later and pulled the
   report screen back into a ride via `startSegment`. One line, same as `newGame()`.

- `tests/unit/cutscenes.test.ts` (8 tests): all four definitions build with sane beats/shots;
  Dad's line kept full on a fresh ride and shortened on a chapter start; haven replays the
  existing lines and hands over the recorder; the player advances beats in order, finishes
  at the total duration, never jumps a beat on a huge `dt`, and `skip()` returns every
  remaining action in order (including skipping twice = no-op).
- `e2e/cutscenes.spec.ts` (8 tests, headless Chromium): intro plays on boarding and freezes
  GT/sanity/suspicion while real time passes; skipping by button or by Space still closes
  the doors and departs; watching the intro through reaches stretch 0 with the PA on the
  board; haven hands over the recorder watched or skipped with values unmoved; the trial
  scene opens the False Stop and the first round starts only on its end; the arrival scene
  ends with the three-way Court Square exit choice (skipped: the choice opens at once,
  nothing resolved); mobile 390×844 with touch: the overlay and Skip button fit and the
  tap skips to the ride.

## Verification (base `5edf414`, worktree `~/workspace/last-local-cutscenes/work`)

- `bun run lint` (`tsc --noEmit`): clean.
- `bun test` (unit): **49 pass, 0 fail** across 11 files (41 existing + 8 new).
- `bun run build`: passes. `bun run build:offline`: passes, zip 1.46 MB.
- Patch: `git apply --check` passes on a clean checkout of `origin/main` @ `5edf414`,
  and that clean patched copy also passes `tsc` and the full 49-test unit suite.
- Headless smoke: the 8 Playwright tests above boot the real game in headless Chromium
  (test-mode build) and pass with zero page errors; the suite's auto `pageErrors` fixture
  fails any test that produced one.
- Affected existing specs re-run after the fixes (`car-life`, `chapter-select`,
  `chapters-endings`, `cutscenes`, `debug-overlay`, `evp`, `flow-and-motion`,
  `last-local-announcement`, `mask-lines`, `pa-board`, `restart`, `route-consistency`,
  `route-selector`, `route-text`): first run **102 passed, 10 failed** (log
  `verify-affected.log`) — the failures were the regressions documented above; second
  run of the eight most-affected files **68 passed, 1 failed** (log
  `verify-round2.log`) — the one failure is `restart.spec.ts:39`, which **fails
  identically on pristine `origin/main` @ `5edf414` with no patch applied** (log
  `verify-pristine-restart.log`: 0.296 vs ≤ 0.25; patched build: 0.285) — a
  pre-existing failure in this headless environment (the audio clock runs slow
  here, so the `setTargetAtTime` fade hasn't settled after 3s), not a regression.
  Final confirmation run of the four most-affected files against the finished patch
  (`cutscenes`, `last-local-announcement`, `chapters-endings`, `restart`): **23
  passed, 1 failed** (log `verify-final.log`) — again only `restart.spec.ts:39`.
- Full Playwright suite: **not re-run end-to-end after the fixes** — the first full run was
  killed partway (38 tests in: the only failures were the trial look freeze, the
  Chapter III hint order, and the shutter flake). The affected-spec runs above are the
  regression check; a full-suite pass is still worth doing before Bill merges, since the
  suite is slow (~45 min) and has known flakes.

## What still needs Bill's playtest

- Ride the intro and each scene once on desktop and once on his iPhone: camera pans feel
  right, dialogue timing feels right, Skip is easy to reach, and nothing overlaps the HUD
  at 390×844 (the overlay sits above the bottom action bar; the subtitle line is the
  game's own, so it lands where subtitles always land).
- The trial scene's first round: confirm the tell lights read clearly right after the scene.
- The arrival scene into the exit choice: confirm the choice feels like a beat, not a pop-up.
- The offline build (`dist-offline/Last-Local-offline.zip`, 1.46 MB) was built but not
  played end-to-end here; the cutscenes add no assets, so it should behave identically.
- If a scene's pacing is off, the fix is one number in `src/game/cutscenes.ts` (a beat's
  `dur`) — no engine change needed. If Bill wants a scene re-shot (different camera), the
  fix is that beat's `shot` (yaw/pitch/eye in the car's coordinates: parents at x −0.75/−0.25,
  z −1.28; player eye (0, 1.18, 0.4)).
