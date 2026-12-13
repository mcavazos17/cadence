# Exact design review artifact — 2026-11-17

Artifact: **cadence-mobile-review-v1**. Status: **Midnight Signal v1 approved by Mikey on 2026-11-17**.
Recommended direction: Midnight Signal. Alternate: Studio. Both include light and
dark. Scope confirmed: imported podcasts + RSS, offline storage controls, personal
Android APK/iOS development build. These scope decisions are not visual approval.

[Complete gallery](../design/review-v1/GALLERY.md) ·
[Specification](../design/review-v1/DESIGN.md) ·
[Rendering method/limits](../design/review-v1/RENDERING.md) ·
[Output manifest](../design/review-v1/manifest.json)

The gallery includes 16 boards: four core boards with 16 required screen variants,
plus 12 recommended-direction boards covering details, queue/settings, onboarding,
states, downloads/RSS/conflict and Fold6. All content is fictional sample data.
Images are directly rendered SVG design documents; the optional HTML prototype
has not passed browser interaction QA. No native/runtime acceptance is implied.

## Review snapshot hashes

Coordinator recomputed and matched all 32 PNG/SVG output hashes in the manifest.
The manifest and source SHA-256 values below identify the exact review snapshot:

| File under `design/review-v1` | SHA-256 |
| --- | --- |
| `manifest.json` | `33682c58c61c511e67dcc8f1d21620db6a1b69d30b3def729d1a74915f85b7fe` |
| `index.html` | `b599ff66fdbc4900f9e9e625098f5f2924f0f5cbef979d1fd563d86d6ad4d773` |
| `app.js` | `31bb70e324506fd49f2228573cd24f70866fe8cc0d71e494fdc7a07992cba347` |
| `styles.css` | `55b8f4119a027b794e2d53aab6848a77e0ad1042ef0dcd497847295e1b55df7f` |
| `DESIGN.md` | `17cc569bcf52398f838abe68c8650e19d059eb554dbe3140d9977ca5ee26ae3e` |

Owner approval: “I approve Midnight Signal v1. Start implementation with the native
playback proof and prepare the server for deployment in a container on the media VM.”
This approves the Midnight Signal light/dark designs in the snapshot above, without
requested revisions, and starts implementation. The archived artifact is unchanged.
Live deployment, public exposure, charges and disruptive service changes retain
their separate approval boundary. A revised visual package needs its own record.

## November 23, 2026 · Navigation v2 approved

Mikey approved all five boards in [Navigation v2](../design/navigation-review-v2/index.html) for native implementation. Music, Podcasts and Audiobooks are the primary destinations. The Fold6 uses a bottom bar on the cover and a labeled rail when unfolded. The player persists across media. Mikey also requested motion across navigation and controls, with the system and app accessibility settings respected.

## December 3, 2026 · Fold Listening v1 music Now Playing

Mikey approved the [Now Playing screen](../design/fold-listening-v1/player.html) with Vivid as the sole motion treatment. The native screen uses the current cover for its lighting, keeps the existing Cadence controls and supports a sideways sleeve drag. System and app reduced-motion preferences take precedence. The gatefold, timed mix and audiobook catch-up remain separate prototypes.

On December 3, 2026 Mikey approved native implementation of the Fold Listening v1 [album gatefold](../design/fold-listening-v1/gatefold.html) and [I have 23 minutes](../design/fold-listening-v1/minutes.html). The gatefold opens from music Now Playing. The timed mix opens from Home and previews whole songs before replacing playback. Audiobook catch-up remains in design review.

## December 12, 2026 · Glass player v71

Mikey approved the [revised transition](../design/glass-player-v71/Cadence-glass.mp4) with a single continuous glass connection in both directions and no bubbles. The [Library, Search, and full player frames](../design/glass-player-v71/README.md) define the Midnight Sleeve layout. The mini-player and tab bar share a surface. Opening Now Playing leaves a compact navigation bar below the player. Preserve system insets, larger text, solid surfaces and reduced motion on device.
