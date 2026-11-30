# Static rendering evidence — review v1

Date: 2026-11-17. Artifact ID: **cadence-mobile-review-v1**. Status: design proposals; approval pending.

## What these images are

`rendered-mockups/*.png` are **directly rendered static SVG design documents**. They are not browser screenshots, React Native screenshots, device captures or proof that the HTML prototype runs correctly. The SVG documents reproduce the authored design's theme tokens, local cover artwork, icon geometry, screen composition and sample content with explicit layout coordinates.

The PNG/SVG gallery is the reviewable visual artifact for this version. The optional `index.html` prototype illustrates intended navigation and interactions in source. Browser preview attempts were blocked in this environment; interactive browser QA remains unverified. No browser security policy, local-network setting or firewall rule was changed to obtain these images.

## Reproduce the documents

Run `node render-mockups.cjs` from this folder with an existing **sharp** library available. The script resolves `CADENCE_SHARP_PATH` when provided, otherwise the normal `sharp` module. In this session the Codex `load_workspace_dependencies` tool located a bundled runtime; `CADENCE_SHARP_PATH` was set to that runtime’s `node_modules/sharp` path for the render command. No runtime version or machine path is hardcoded into the renderer. It uses sharp / libvips / librsvg for SVG rasterization and makes no network or browser calls. No production package manifest or dependency installation is introduced.

- Four core boards: 2 directions × 2 themes × 4 screens = 16 core screen variants.
- Twelve recommended-direction boards: details, manage, extras, states, Fold6 and onboarding, each in light and dark.
- Standard board: 1600 × 1050 PNG. Fold board: 1212 × 1050 PNG. Individual compact frames: 360 × 786 design units. Expanded frame: 760 × 786. These are review dimensions, not claims about actual device pixels or density.
- Fonts: installed Windows Segoe UI for UI text; Georgia for Studio display headings. Native SF/Roboto roles and text scaling remain implementation work. Shaping, wrapping and antialiasing can differ from an eventual browser or native renderer.
- Covers: original local PNGs are preserved. The SVG export uses 640px JPEG encodings at quality 88 to keep the review package compact; this is export compression only. The underlying generated artwork is unchanged.
- Control paths are reused from `app.js`; geometry-only mark and symbols are authored prototype vectors.

`manifest.json` records output filenames, byte sizes and SHA-256 hashes. SVG sources are retained so the images can be inspected and regenerated.

## Actual checks

1. `node --check app.js` passed after source corrections.
2. `node render-mockups.cjs` generated all 16 PNG/SVG board pairs without renderer errors.
3. Core boards were opened through image viewing by both author and coordinator. Ancillary boards were opened by the author, with independent architecture-worker and coordinator reviews covering details, manage, extras, states, Fold6 and onboarding.
4. A bounded correction pass fixed a chapter-row subtitle obscured by the mini-player, wrong media types under Albums, misleading connected indicators in setup/offline states, a hidden storage-management entry, and renewal/reapproval wording. Final affected boards were inspected again.
5. Semantic token contrast was calculated separately; values are in `DESIGN.md`.

These checks establish legibility and composition of the static boards. They do not establish touch-target behavior, scroll/resize preservation, keyboard execution, animation performance, accessibility tree quality, native playback, background controls, endpoint access or app/server implementation.

## Confirmed scope versus approval

The owner selected imported podcasts **and** RSS, offline audio with storage controls, and personal Android APK/iOS development builds. These are first-release scope choices, not design approval. The server is not currently running; the connection screen retains “Your server URL” and makes no deployment/hostname claim. All titles, identities, durations, storage amounts and listening states are fictitious samples.
