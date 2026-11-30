# Midnight Signal native UI proof

Date: 2026-11-17. The owner approved Midnight Signal from the exact `cadence-mobile-review-v1` artifact. The frozen review files are preserved. This source work implements the narrow first native proof; it does not claim the complete first-release scope is finished.

## Source and ownership

The UI worker owns `src/ui/`. Root owns Expo Router bootstrap, manifests/configuration, secure sessions and shared contracts; the playback worker owns the native player/service.

- `src/ui/ProofScreen.tsx`: exports `ProofScreen` and `ProofScreenProps`; direct HTTPS setup, device code/name entry, real catalog, connection/settings state and adaptive shell.
- `src/ui/Player.tsx`: miniplayer, full-player presentation, native seek slider and read-only queue view.
- `src/ui/theme.tsx`: approved Midnight Signal semantic tokens, controlled Light/Dark/System preference and live reduced-motion preference.
- `src/ui/layout.ts`: bounded pane allocation from usable window width, with compact/large-text fallback.
- `src/ui/components.tsx`: scalable text, >=48-unit controls, notices, local artwork/fallback and duration formatting.
- `src/ui/Icons.tsx`: consistent SVG control geometry and approved-direction Cadence mark.

`ProofScreen` receives catalog, connection and playback state plus action callbacks. It creates no session, player, HTTP request or credentials. Queue display reads the shared `PlaybackSnapshot`; only input commands receive privileged media sources in the owning service. The artwork component accepts only local `file://` or `content://` sources. Missing/failed art shows a neutral music symbol, never a sample cover.

## Implemented presentation

- Configurable HTTPS origin entry, no invented endpoint. The input rejects embedded user credentials, paths, queries and fragments. Root repeats authoritative validation.
- Server approval code and device name. A secondary action returns to server selection through root's disconnect/reset callback. Root must keep failed code attempts in the approval phase with a safe message, and handle disconnect when no session exists.
- A virtualized real track list with pagination, refresh, loading skeletons, empty state, recoverable error and current-track indication. No fabricated history, counts or recommendations.
- Persistent miniplayer; full player with play/pause, previous/next, native seek control and actual queue metadata. No duplicate miniplayer/tab bar beneath the full player. Queue editing, shuffle/favorites and spoken-media controls are absent until their contracts are implemented.
- Asynchronous playback failures are also shown in a main-screen error notice, independent of action errors, so a protected-stream rejection is visible while browsing or in Settings. The notice uses fixed sanitized copy keyed by the error code. Session/permission failures offer a user-initiated connection check or library refresh through the existing root callback; they never automatically retry audio or display exception details. Root verified the native revoked-session notice and its Check connection action returning to approval/setup.
- Light/Dark/System appearance controlled by root so persistence is independent of the theme context. Settings presents the configured server and sign-out with a standard platform confirmation.
- Two-pane browse/player layout requires at least 700 usable logical units after horizontal safe-area insets. The explicit allocation reserves an 80-unit rail and 8-unit margin, at least 300 units for the library and 288–420 for the player, with no flex growth/shrink on the fixed panes. At the observed unfolded Fold6 width of about 707 units, it assigns about 331 to the library and 288 to the player. Large text (font scale >=1.5) and narrower usable widths return to one column. The corrected light-theme allocation was verified in the physical phone capture below.
- Font scaling remains enabled. Pressable controls have >=48 logical-unit targets, text can wrap, full player/settings can scroll, safe-area insets are applied, and native modal animation honors reduced motion. Accessibility labels identify track/action, progress is adjustable, and ordinary position changes are not announced as live alerts.
- The first-build scope is explicitly identified on setup and in Settings. No disabled podcast/book/offline feature catalog pretends those selected release features already work.
- Proof navigation has exactly two destinations: **Library** and **Settings**, shown as bottom tabs on compact windows and a rail on expanded windows. The full approved release navigation remains future work; this two-destination shell is the current music milestone only.

## Checks actually run

`npm run typecheck` passed against the installed pinned Expo dependencies after strict TypeScript corrections. `git diff --check -- src/ui` passed. The source was reviewed for sample-data leakage, credential-bearing artwork URLs, full-player duplication and basic resizing constraints. The UI worker independently inspected the native screenshots listed below. Native interaction, gesture, screen-reader and physical playback checks have not been performed by the UI worker.

An independent read-only session review also found and reported a credential race: an old `tracks()` continuation could send an A-server bearer to newly selected server B because request dispatch used mutable origin after an await. An in-memory synthetic transport reproduced the result without network or real credentials. Root owns the fix and its regression evidence. Additional review findings were sent to root about logout `401` not confirming revocation, metadata validation, fresh-install keychain isolation and response-size bounds. This note is not a claim that those findings remain open or are fixed; consult root's session validation record.

The subsequent app callback review found stale catalog-fetch and sign-out completion races. Root corrected the generation and operation ownership. `src/integration/screen-lifecycle.test.ts` now exercises the actual route callbacks and real `SessionClient` against an in-memory transport: four tests pass for new-connection loading, stale fetch cleanup, stale sign-out completion and delayed approval recovery. Each test was also checked against an in-memory reintroduction of its corresponding bug and failed as expected. The hook facade retains state/ref/callback identity across explicit renders; it does not run startup effects or model React/native scheduling, rendering or hardware behavior.

After the physical Fold6 layout failure below, two additional tests in `src/integration/pane-layout.test.ts` passed for readable pane minima at the observed device width, bounded total allocation over a range of window sizes, and compact/large-text fallback. TypeScript passed after this correction. These tests verify the width calculation, not Yoga rendering or device acceptance.

## Actual Android screenshot review — 2026-11-17

These are captures of the native application, separate from the frozen SVG design boards. Root captured them on an Android API 36.1 x86_64 emulator running a debug development build, at 1080 × 2400 pixels and approximately 411dp wide. The local HTTPS fixture contains three original synthetic 45-second PCM tracks; it is not the owner's real library. `https://localhost:5444` visible in Settings is the isolated fixture route, not a proposed public server hostname. Root owns the APK/server revision and runtime evidence record.

| Capture | Independently observed appearance |
| --- | --- |
| [Setup, light](../out/native-setup-light.png) | Heading, URL input, connect button, supporting copy and development-scope label fit without visible clipping at the captured size. No keyboard is shown. |
| [Library and miniplayer, light](../out/native-playing-light.png) | Three fixture rows are readable; the first row and miniplayer identify the same track. The miniplayer displays a pause symbol and progress, and Library/Settings labels remain visible above the gesture area. This image establishes presentation, not audible output. |
| [Full player, light](../out/native-full-player-light.png) | Artwork fallback, title, artist fallback, 0:10/0:45 timeline, transport controls and Queue action fit. The full player does not duplicate the miniplayer or bottom tabs. |
| [Settings, dark](../out/native-settings-dark.png) | Dark selection, fixture server origin, device status, sign-out and development-scope copy are readable. The final management footnote crosses the current scroll viewport edge above the miniplayer; an end-scroll check is still needed to confirm its complete reachability. |
| [Full player, dark](../out/native-player-dark.png) | The third track, 0:00/0:45 timeline, play/previous controls, dimmed next control and Queue action fit without product-content clipping. |
| [Queue, dark](../out/native-queue-dark.png) | All three rows and the close control fit. The third row has both an accent title and current-track symbol, so its visible indication does not rely on color alone. |

The earlier [first player attempt](../out/native-player-first-attempt.png) was also inspected for layout. Root identified its failed audio request as an SDK prebuilt native binary bypassing the patched Kotlin implementation; it is historical failure evidence, not successful playback acceptance.

The dark modal captures retain light OS status icons and the bottom gesture indicator. The floating gear over the connection label belongs to Expo development tooling and is not a product layout defect.

Root reports that real HTTPS setup, device enrollment, catalog loading and saved-connection restoration after APK replacement succeeded against the owned fixture. Initial queued playback progressed, but a later background transition exposed a foreground-service error. These emulator screenshots do not establish audible output or complete background-playback acceptance; root's runtime record tracks subsequent playback fixes. They also do not verify seeking, button behavior, engine continuity, TalkBack focus/order, hit areas, font scaling, OS reduced motion, release performance or Fold6 adaptation.

## Physical Fold6 follow-up — 2026-11-17

Root installed the build on Mikey's physical Fold6. Mikey confirmed hearing the synthetic tones and reported that they continued while the phone was locked and through unfolding. This is a physical listening and transition observation for the short fixture. It does not establish sustained background reliability, cellular transitions, interruptions, Bluetooth, full-library audio formats or long-form/offline playback.

The UI worker independently inspected [the first unfolded phone capture](../out/fold6-playing-unfolded.png): 1856 × 2160 pixels at the reported 420dpi, approximately 707dp wide. It exposed a real layout failure: the previous flex/min-width combination gave the player about 445dp and squeezed the library to about 174dp, breaking short titles into fragments. The correction uses explicit bounded widths and a single-column fallback as described above.

The UI worker then independently inspected [the corrected unfolded phone capture](../out/fold6-layout-corrected.png), produced after JavaScript reload with the same installed ARM APK. The library heading, all three fixture titles and artist labels are readable without fragmented wrapping. The player remains contained in its pane; artwork fallback, title, timeline, transport controls and Queue action are visible without clipping or overlap. This closes the observed light-theme pane-allocation defect at that device size. The floating gear is Expo development tooling. Dark unfolded presentation, detailed list/focus/scroll retention through folding, other window sizes and large text still need validation.

Root also verified that a revoked-session protected open produces the main-screen error notice and that tapping Check connection returns to approval/setup. This records the observed native recovery path; it does not establish every expiry, in-flight stream revocation or network-loss case.

## Native acceptance checklist

Record platform/device, OS, build variant, app revision, server revision/route and library size beside each observation. Browser or SVG boards cannot satisfy these checks.

- [ ] Capture actual Android native setup, approval, loaded/empty/error library, full player, queue and Settings in both themes. Compare hierarchy, palette, spacing and artwork against the approved board.
- [x] Independently inspect the available 411dp Android native setup/light-library, light/dark full-player, dark-queue and dark-Settings captures listed above. The full state/theme matrix remains incomplete.
- [ ] Check Settings end-scroll reachability on the native app.
- [x] Root verified the native main-screen revoked-session notice and Check connection returning to approval/setup after a rejected protected open.
- [x] Independently verify the corrected light-theme pane allocation on the physical unfolded Fold6 in `out/fold6-layout-corrected.png`; the earlier capture remains failure evidence.
- [x] Record Mikey's confirmation that the synthetic tones were audible and continued while locked and through unfolding; sustained/background and other route tests remain separate.
- [ ] Validate URL entry and code errors with a keyboard present; switching server escapes approval cleanly; normal invalid input exposes no credentials/raw exception details.
- [ ] Connect/enroll against the real compatible HTTPS server, load actual track metadata, select a track, then prove real sound, seeking and queue controls. A UI state change alone is not playback acceptance.
- [ ] Verify mini/full/queue transitions do not recreate the native engine or lose position. Android Back closes queue then player; iOS dismissal returns correctly. Test focus restoration with TalkBack/VoiceOver.
- [ ] Check narrow phone, folded and unfolded Fold6, split-screen/window resizing and font scales 1.0/1.3/2.0. Confirm readable titles, usable seek/transport controls, no clipped buttons and retained list position/selected track. The current shell switches composition; exact route/scroll preservation must be observed.
- [ ] Verify OS Reduce Motion changes while running, system light/dark changes, contrast, screen-reader traversal, selected-tab semantics, native slider increments and minimum hit areas.
- [ ] Verify cached-library behavior during server loss, session refresh without unwanted sign-in, explicit expired/revoked approval recovery, and sign-out stopping audio/clearing the correct connection.
- [ ] Profile release-like scrolling with the real library and a synthetic 30k catalog. Native progress updates must not cause visible list jank. No frame-rate or startup benchmark has been measured yet.
- [ ] Repeat equivalent native checks on iPhone once the Mac/signing/device route is available.

Physical background/audio-focus/Bluetooth/interruption and credential-expiry testing belongs to the shared native validation plan. Books, podcasts/RSS and offline storage remain required release work beyond this initial proof.
