# Release Notes — Echoes, Post-Ride Reports & Accessibility Expansion

This release selectively integrates and improves three features inspired by *Last Local: Night Service* onto the authoritative Last Local `main` architecture while preserving all Story Mode rules, routes, endings, lighting constraints, and save compatibility.

## 1. Echoes: Environmental Storytelling (`src/game/echoes.ts`, `src/components/EchoModal.tsx`)
- Added **13 unique Echoes** distributed across **Car A (4)**, **Car B (5)**, and **Car C (4)** spanning four lore categories: Abandoned Belongings, Passenger Memories, Maintenance Records, and Unexplained Transit Incidents.
- Grounded physical 3D props with subtle gaze highlighting and **zero additional `PointLight`s** (preserving the `<= 6` point light rendering budget).
- Accessible via keyboard (`E` / remappable interact binding), mouse click, and mobile touch prompt.
- Strictly optional and non-scorable: discovering Echoes never affects sanity, suspicion, anomaly accuracy, or ending eligibility, and Echo props never block or hijack live anomaly targeting (even with aim assistance enabled).
- Integrated an **Echoes** tab in **Case Files** with car filters, collection progress (`X/13`), spoiler-free undiscovered entries, deduplicated persistence in `gtrain-echoes`, and retry-safe handling if storage writes fail.

## 2. Post-Ride Reports (`src/game/rideReports.ts`, `src/game/rideReportSchema.ts`, `src/components/RideReportDetails.tsx`)
- Added a dedicated `RideReport` data model and in-ride `RideEventCollector` that records actual Story Mode gameplay events and decisions without fabricating statistics or inferring unrecorded choices.
- Enforced strict runtime schema validation (`version`, nested `sanity`/`suspicion`/`anomalies`/`restraint`/`evidence` objects, required arrays, finite numeric fields, and valid enums) across `loadRideReports()`, `saveRideReport()`, `importSaveBundle()`, `RideReportDetails`, and `ReportScreen`, ensuring malformed saved or imported reports are discarded or rejected cleanly without crashing Case Files or the Travel Report screen.
- Displays route, ending, total journey duration, sanity & suspicion progression, detected & missed anomalies, player decisions & recorded outcomes, Polaroid & EVP evidence counts, Echoes discovered during the journey, and an expandable chronological timeline.
- Archived completed Story Mode journeys in a bounded store (`gtrain-ride-reports`, max 20 entries) accessible under the new **Reports** tab in **Case Files** for reviewing previous runs.
- Free Play, chapter practice runs, and debug runs remain strictly excluded from Story Mode report archiving.

## 3. Expanded Accessibility (`src/settings.ts`, `src/index.css`, `src/components/SettingsPanel.tsx`)
- **Visual accessibility:** Protanopia, Deuteranopia, and Tritanopia color-vision support (CVD-safe UI palettes + lightweight GPU-composited CSS 3D color-separation filters with zero extra WebGL passes), adjustable UI text scaling (`90%–135%`), High-Contrast interface mode, reduced flashing/motion enforcement across animations, and non-color-only labels/chips.
- **Movement & interaction:** Optional reticle **Interaction aim assistance**, **Hold vs. Toggle** input preference for Flagging, Restraint hold, and EVP recording, existing independent camera-shake and head-bob sliders, Arrow/Home/End keyboard navigation across Case Files tabs and Settings radiogroups, visible focus indicators, `>= 44×44 px` touch targets, and reliable quiet pointer-lock transitions for mid-ride overlays (including Echo inspection).
- **Audio accessibility:** Expanded subtitle sizing (`Normal`, `Large`, `Extra Large`), subtitle backdrop toggle, expanded diegetic visual audio cues (chimes, pneumatic doors, brakes, passing trains, ballast sparks, curve screech, whispers, EVP carrier lock, flag note, bulkhead/gangway cues), while preserving independent Game Sounds and Music volume sliders.
- **Persistence:** All accessibility settings persist in `gtrain-settings`, remain backward compatible with older saves, and can be reset independently via **Reset accessibility defaults** without altering Controls, Audio, Display, or saved game progress.
