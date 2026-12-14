# LAST LOCAL — Master Game Design Document & Production Roadmap

**Status:** Approved Production Bible (Commercial Transition v1.0)  
**Date:** December 14, 2026  
**Genre:** First-Person Psychological Survival Horror (Observational / Social Pressure)  
**Target Platforms:** PC first (Windows / macOS / Linux via Steam & itch.io; WebGL Act I demo), consoles/mobile post-launch  

---

## 1. Definitive Creative Vision & Identity Pillars

### Vision Statement
**Last Local** is a grounded, deeply human NYC subway psychological survival horror game about **the violence of polite denial**. Trapped aboard the 11:47 PM Court Sq–bound G local between two loving parents who refuse to acknowledge that the world outside—and inside the car—is coming apart, the player must observe what is wrong, collect quiet proof, and survive the unspoken social contract of both New York transit and family grief without letting anyone see them crack.

### The Seven Definitive Answers
1. **Who is the protagonist?**  
   **Sam Reyes (22)**—a Brooklyn-born architecture student home for Thanksgiving weekend. Sam is hyper-observant by habit (noticing typography, lighting temperatures, structural tiles, station sightlines) and conflict-avoidant by upbringing. In the Reyes household, you do not cause scenes in public, you do not correct your parents in front of strangers, and you do not name grief out loud until everyone else is ready.
2. **Why are they taking this particular train?**  
   It is **11:47 PM on a rainy late-November Sunday**. Sam and their parents (**Elena** and **Martin Reyes**) are riding the northbound **G local from Hoyt–Schermerhorn to Court Square** in Long Island City. On the surface, Mom and Dad say they are heading to **Abuela Rosa's apartment two blocks off Jackson Ave** (*"She called this morning—she saved you the corner brownies and said she'll meet us upstairs at Court Sq."*).
3. **What happened before they boarded?**  
   **Abuela Rosa died three weeks ago at 6:52 AM**, while Sam was stuck on a stalled G train near Myrtle–Willoughby, missing two calls from their older sister **Clara**. Tonight, Sam and their parents spent the evening at Clara's Boerum Hill apartment sorting boxes and arguing silently over Rosa's Queens apartment. When Clara asked Sam directly *"Are you even going to say goodbye to the place?"*, Sam froze and walked out to Hoyt–Schermerhorn. Mom and Dad caught up on the platform just as the 11:47 local pulled in, and immediately reverted to the family's lifelong armor: **pretending tonight is an ordinary Sunday visit to Grandma's**. Sam climbed aboard between them and did not correct them.
4. **Why is Court Square significant?**  
   In NYC geography, **Court Square** is the G train's literal northern terminus—the end of the line where the Crosstown dead-ends and forces every rider off into Queens. In Sam's life, Court Square is **the last threshold where the family was still whole**: Abuela Rosa always stood by the upper escalator railing holding foil-wrapped brownies. Reaching Court Square for real means stepping out of underground deferral and facing an empty platform and an empty apartment. Everything uncanny about the ride tries to keep the train from ever genuinely arriving there.
5. **What do the passengers represent?**  
   The riders are **not mindless monsters**; they are **NYC's late-night ecology of private endurance**, split into two overlapping layers:
   - **Real New Yorkers enforcing the unspoken subway code** (*don't stare, don't ask, don't make it awkward*), whose ordinary annoyance at stares, camera flashes, and audible tape decks creates genuine ambiguity.
   - **Unresolved Transit Echoes (The Unacknowledged)**—riders who boarded a late local with an unfinished errand or unspoken goodbye and never quite stepped off.
6. **What is the underlying horror?**  
   **Coercive Normalcy & Liminal Deferral.** The 11:47 G local has slipped into a thin stretch of the Crosstown corridor that feeds on collective pretending. It rewards silence and punishes acknowledgment: look away and you loop forever (*The Eternal Commute*); lose composure and your parents lock down around you (*Exposed*). Crucially, **Mom and Dad are not evil impostors—they are terrified parents trapped in the exact same loop**, terrified that admitting the lights are wrong means admitting Rosa isn't upstairs at Court Square either.
7. **What should the player feel after finishing?**  
   **Quiet, lingering vertigo and tenderness**: the ache of realizing how hard people work to avoid saying one painful truth out loud, paired with a permanent hyper-awareness the next time they sit under fluorescent subway lights at midnight and catch their own reflection moving a fraction of a second late.

### Identity Pillars (Non-Negotiable Gate for Every PR)
1. **Grounded NYC Transit Authenticity** (real G-line geography, R46/R68-inspired interiors, honest operational detail).
2. **Social Pressure as Survival Horror** (danger is *being seen noticing*, never combat or monster chases).
3. **Private Evidence Over Combat** (private flagging, deferred-development Polaroid 600, audible-risk EVP recorder, Pocket Notebook).
4. **Ambiguity of Fellow Riders** (human commuters, corridor echoes, and terrified parents blurred by NYC etiquette).

---

## 2. Campaign Targets (Validated for Solo / Micro-Indie Feasibility)

| Area | Target | Rationale |
| --- | --- | --- |
| **First Playthrough** | **70–95 minutes** | Delivered across a **3-Act / 3-Shift Campaign** (Act I ~20 min, Act II ~28 min, Act III ~28 min) rather than padding a single 10-minute ride. |
| **Completionist** | **5–7 hours** | 8 endings, 45 Psych Log entries, 8 Passenger Dossiers, 20 Echoes, 15 EVP tapes, 16 Achievements, Nightmare Mode. |
| **Endings** | **8 meaningful outcomes** | Existing `resolveEnding()` priority structure upgraded to 30–60 s playable/staged 3D epilogue vignettes. |
| **Major Scripted Encounters** | **12 encounters** (4 per Act) | Tight, high-craft deterministic set-pieces rather than 15 uneven ones. |
| **Randomized Disturbances** | **45 disturbances** | 25 scorable Car A/B/C/window anomalies + 20 environmental/audio/ambient disturbances across 4 tiers. |
| **Recurring Characters** | **8 characters** | Elena (Mom), Martin (Dad), Hector Morales (MTA), Nadia Okafor (Nurse), Devon Brooks (Student), Arthur Vance (Overcoat), Mei Lin (Texter), The Ninth Rider. |
| **Original Soundtrack** | **12 original tracks** (~32 min) | Built on the `theme.ts` `Fmaj7–Em7–Dm7–Cmaj7` motif; DAW stems blended with dynamic in-car degradation. |

---

## 3. Narrative & Worldbuilding Architecture

### Three-Act Campaign Structure
- **Act I — The 11:47 Local (Stops 1–5: Hoyt–Schermerhorn → Bedford–Nostrand Avs | ~20 min)**: Walkable Hoyt–Schermerhorn boarding prologue (abandoned outer tracks visible), baseline NYC commute, Classon Av forgiving False Stop, passing mirror-express stare, ends arriving at Myrtle–Willoughby with the 6:52 AM diner receipt.
- **Act II — Service Change / Signal Drift (Stops 6–9: Myrtle–Willoughby → Metropolitan Av | ~28 min)**: Stop 6 Safe Haven platform breather + Dad's recorder handoff, Stop 6b silent Hollow St false departure, Flushing Av crowding, tunnel blackout, synchronized glance at Broadway, and Metropolitan Av PA Lie with canonical L-line corridor bleed.
- **Act III — Operation Skyward / The Last Stretch (Stops 10–13: Nassau Av → Court Sq | ~28 min)**: Forced parent anomaly at Nassau Av, total speaker silence & Greenpoint Av Restraint Hold (Clara's 6:52 AM voicemail bleed), impossible Newtown Creek elevated steel trestle + 21 St bait stop, and walkable Court Square concourse finale with 3 physical exits.

### Station-by-Station Architectural & Narrative Beats
1. **Hoyt–Schermerhorn** — Vast 6-track cavern; dark outer ghost tracks. Walkable boarding prologue & delayed window reflection.
2. **Fulton St** — Narrow local tile walls. First subtle Tier I anomaly; Devon boards.
3. **Clinton–Washington Avs** — Damp ceiling seepage. First Mask dialogue prompt; Nadia boards.
4. **Classon Av** — Low-lit local, altered chime. Forgiving False Stop #1 teaching the door rule.
5. **Bedford–Nostrand Avs** — Express center track + passing train. Whisper cue; Hector boards.
6. **Myrtle–Willoughby Avs** — Warm local Safe Haven. Step onto platform edge, receive EVP recorder, spot 6:52 AM receipt.
6b. **Myrtle–Willoughby (Phantom)** — Silent false departure; strip map lists *Hollow St*.
7. **Flushing Av** — Heavy crowd boarding; Mei and Arthur board; social pressure escalates.
8. **Broadway** — Vaulted ceiling; double-anomaly stretch, tunnel blackout, synchronized stare.
9. **Metropolitan Av** — L-line transfer bleed; PA Lie (*"This is Court Square"*); Mei exits into the dark.
10. **Nassau Av** — Sparse slate platform; forced parent anomaly; Hector's quiet warning.
11. **Greenpoint Av** — Dead speakers; stalled tunnel Restraint Hold with Clara's voicemail static.
12. **21 St (via Newtown Creek Trestle)** — Impossible open-air rain-lashed viaduct; 21 St bait False Stop.
13. **Court Sq** — Walkable terminus concourse with Main Escalators, Abandoned Lower-Level Gate, and Emergency Surface Hatch.

### Environmental Storytelling Layer
- **16 Evolving Overhead Ads**: Grounded NYC local businesses whose copy, addresses (*Hollow St*), and hours (*Open until 6:52 AM*) drift subtly across Acts I–III.
- **6 Readable Floor Newspapers & Flyers**: Track weekend G work → unscheduled Newtown Creek sighting → smeared obituary date.
- **20 Optional Echoes**: Non-scorable grounded artifacts across Cars A, B, C, and walkable platforms.
- **Clocks & Reflections**: Phones, watches, and countdown boards drift toward `11:47` and `6:52`; window reflections lag at Low/Critical sanity.

---

## 4. Core Gameplay Loop

1. **Scan & Move**: Sit between Mom and Dad in Car B or walk into Cars A/C (leaving too often raises parental attention).
2. **Observe Privately**: Private mental Flag (`F`) or physical Polaroid 600 capture (`C`; blinding flash startles riders and raises suspicion if watched; prints develop only at leg end).
3. **Manage the Mask (Social Pressure)**: Avoid prolonged dwell stares, head-snaps (`headSnapRadPerSec`), raised tools while watched, or audible tape playback near parents. Answer timed Mask Dialogue prompts calmly.
4. **Investigate via EVP & Notebook (Act II+)**: Tune 70–180 kHz carriers between stops to record real transmissions while ignoring decoy tones; cross-reference entries in the Service Notebook (`Tab`).
5. **Read the Arrival & Doors**: Verify arrival chime, ceiling lights, and PA/station sign agreement before choosing **Stay Seated** or **Step Off**.

### Failure Philosophy (No Generic Game Over)
- **Suspicion >= 60 (Intervention)**: Parents physically pull Sam back to Car B (`interventions++`, steering toward *Exposed*).
- **False Stop Exit**: Enters the playable **False Stop Trial** (`-20 Sanity`, `+20 Suspicion`, steering toward *Collapse* or *Eternal Commute*).
- **Restraint Failure**: Caps Act III sanity ceiling at `9` instead of `15`.
- **Sanity Collapse (<30% retained)**: Triggers *The Eternal Commute* loop with looped intro dialogue.

---

## 5. Recurring Cast, Encounters & Disturbance Catalog

### 8 Recurring Characters
1. **Elena Reyes (Mom)** — Car B (Stops 1–13). Emotional anchor of polite denial.
2. **Martin Reyes (Dad)** — Car B (Stops 1–13). Practical denial; checks map until Stop 9.
3. **Hector Morales (MTA Inspector)** — Car B → Car A (Stops 1/5–10). Knows relays are wrong.
4. **Nadia Okafor (Night-Shift Nurse)** — Car B → Car C anomaly (Stops 3–9/11). Warns Sam if treated respectfully.
5. **Devon Brooks (Student)** — Car B/C (Stops 2–13). Headphones leak early distorted `theme.ts`.
6. **Arthur Vance (Overcoat Insomniac)** — Car A/B (Stops 7–13). Never sways with inertia; vanishes on Polaroid film.
7. **Mei Lin (Texter)** — Car B/C (Stops 7–9). Falls for the Stop 9 Metropolitan PA Lie.
8. **The Ninth Rider ("Daniel")** — Far seat / cab glass shadow. Never seen boarding; embodies missed goodbyes.

### 12 Major Scripted Encounters
1. Delayed Reflection (Stop 1) · 2. Wrong Chime at Classon (Stop 4) · 3. Mirror Passing Express (4→5) · 4. Safe Haven & 6:52 Receipt (Stop 6) · 5. Hollow St Phantom Departure (Stop 6b) · 6. Tunnel Blackout 180° Turn (7→8) · 7. Synchronized Glance (Stop 8) · 8. Metropolitan PA Lie & L-Line Bleed (Stop 9) · 9. Unspoken Parent Anomaly (Stop 10) · 10. Greenpoint Stalled Hold & Voicemail (Stop 11) · 11. Newtown Creek Impossible Trestle (11→12) · 12. Court Square Walkable Threshold (Stop 13).

### 45 Randomized Disturbances
- **Tier I — Subtle Observational (15, scorable)**
- **Tier II — Uncanny Environmental & Social (12, scorable)**
- **Tier III — Psychological & Multi-Car (10, scorable)**
- **Tier IV — Critical & Non-Scorable Ambient Car Cues (8)**

---

## 6. Visuals, Audio, Progression & Technical Targets

- **Visuals**: Grounded PS2-era NYC transit realism; `<= 6` visible `PointLight` budget; `< 120` draw calls; 4 modular NYC station architectural kits; optional retro dither/quantization pass (auto-disabled under Reduced Effects / High Contrast).
- **Audio**: 12-track DAW-produced soundtrack rooted in `theme.ts` (`01_Last_Local_Title` through `12_Morning_On_Jackson_Ave`), true 3D Web Audio `PannerNode` spatialization, recorded NYC PA/EVP voices (retaining procedural `paVoice.ts` strictly for corrupted/uncanny PA anomalies), and recorded/hybrid rail foley.
- **Progression & Endings**: All 8 endings (`secret_mask`, `eternal_commute`, `signal_archivist`, `skyward_void`, `dawn_horizon`, `exposed`, `collapse`, `civilian_extraction`) upgraded to 30–60 s staged/playable 3D vignettes. Free Play 2.0 & Observation Deck frozen as an unlockable bonus Railfan Mode.
- **Technical & Accessibility**: 1080p60 on integrated GPUs / Steam Deck 800p60; Electron + `steamworks.js` PC wrapper for Steam/itch.io; Gamepad support; versioned atomic save system (`saveManager.ts`) with per-Act campaign checkpointing + Steam Cloud; typed `src/i18n/` localization foundation; full accessibility suite preserved.

---

## 7. Scope Control & Active Development Freeze

### Explicit Non-Goals (v1.0)
- No combat, weapons, stamina meters, or monster chase sequences.
- No open-world NYC street exploration outside platforms, cars, Trial rooms, and epilogue vignettes.
- No multiplayer, co-op, leaderboards, or runtime AI/LLM chat features.
- No engine migration off Three.js + TypeScript + React.
- No separate full story campaigns for L and 7 lines.

### Development Freeze
Suspended until Release Candidate: full AI remakes, agent benchmarking competitions, engine rewrites, Free Play feature expansion, and non-gameplay integrations.

---

## 8. Ten-Phase Production Roadmap

| Phase | Priority | Core Deliverables | Acceptance Criteria | Est. Effort (Solo FT) |
| --- | --- | --- | --- | --- |
| **1. Definitive Creative Vision** | Critical | Commit `docs/GDD.md`; repo hygiene (remove leaked scratch files & orphaned GLBs); enforce freeze | Zero scratch leaks in `dist/`; GDD approved | 0.5–1 wk |
| **2. Narrative, Worldbuilding & i18n** | Critical | Full 3-Act script; replace all 12 `// DRAFT` dialogues; `src/i18n/` foundation; 16 ads, 20 Echoes, 15 EVP | Zero `// DRAFT` markers; all narrative keys validated by unit tests | 2–3 wks |
| **3. Deepen Core Loop & Split Engine** | Critical | Decompose `gameState.ts` (<800 LOC/module); 3-Act campaign checkpoints; data-driven disturbance engine; gamepad | 100% existing unit + E2E green; campaign checkpoints survive reload | 3–4 wks |
| **4. Characters & Scripted Encounters** | High | `PassengerScheduler` boarding/alighting; 8 recurring cast; 12 scripted encounters; 45 disturbances; **Act I Vertical Slice** | Act I 20-min slice passes blind tone review; deterministic seeded tests | 5–6 wks |
| **5. Environmental & Visual Overhaul** | High | 4 modular NYC station kits; grime/newspapers/reflections; trestle/tunnel polish; optional PS2 shader | Every key station visually distinct; `<= 6` point lights; 60 FPS target | 4–5 wks |
| **6. Original Music & Spatial Audio** | High | 12-track OST stems; 3D `PannerNode` spatialization; recorded NYC PA & EVP voices; rail foley | Zero clipping; clean unmount silence; full visual-audio-cue parity | 3–4 wks |
| **7. Progression & Playable Endings** | High | 8 staged 3D epilogue vignettes; full Case Files (Psych Log, Passenger Dossier, Echoes, Tapes, 16 Achievements); Nightmare | All 8 endings reachable & tested; v1→v2 save migration lossless | 3 wks |
| **8. Optimization, PC Build & QA** | High | Electron + `steamworks.js` builds (Win/Mac/Linux/Steam Deck); chunk splitting; 2-hr soak test; full CI E2E | 60 FPS Steam Deck/iGPU; zero console errors; 100% CI pass | 2–3 wks |
| **9. Independent Playtesting** | Essential | Wave 1 blind observed alpha (10–15 players) + Wave 2 Steam Playtest (50–100+); tuning & balance patch | Median first run 65–100 min; >85% unassisted rule clarity; 0 softlocks | 3–4 wks |
| **10. Commercial Release Prep** | Final | Act I Next Fest / itch Demo; Steam store page, trailer, key art, press kit; signed `v1.0.0` RC | Valve review pass; demo-to-full save handoff verified | 2–3 wks |

**Safe Cuts If Schedule Tightens**: Full Mom/Dad voice acting (keep subtitles + vocal foley; record PA/EVP only), trim cast from 8→6, trim disturbances from 45→32, defer non-English translations to v1.1 (with `src/i18n/` ready at v1.0).
