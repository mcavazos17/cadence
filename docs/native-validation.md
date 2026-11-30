# Cadence native validation plan — 2026-11-17

Status: **historical preapproval acceptance plan; implementation now underway**.
Mikey approved Midnight Signal v1. Current build/device evidence and remaining
gates are recorded in [native-proof.md](native-proof.md); the inventory below is
the original audit snapshot, not a current claim that nothing has been installed.

Mikey selected imported podcasts **and** server RSS, offline downloads **with storage controls**, personal Android APK and iOS development build on November 17. These are required scope, while production implementation remains gated by explicit visual design approval. The server is not running; deployment/readiness and VM/container placement are being evaluated. The iOS Mac/signing/device route remains a practical acceptance gate.

## Environment actually inspected

| Observation | Result | Meaning |
| --- | --- | --- |
| `node --version` | `v24.13.1` | Satisfies proposed Expo58 package range. |
| `npm --version` | `11.10.0` | Available; no install run. |
| `dotnet --version` | `10.0.404` | Available for server work; server's global.json governs. |
| `java -version` | Temurin `25.0.2` | Default PATH Java; do not assume Gradle accepts it. |
| Installed JDK folders | JDK `17.0.16.8` and `25.0.2.10` | JDK17 available for an explicit build environment; choose against actual generated Gradle requirements. |
| Android Studio bundled JBR | `21.0.9` | Separate installed option; not selected automatically. |
| Android SDK platforms | `android-36`, `android-36.1` | Proposed SDK58 compile API37 missing. Install only after approval. |
| Android build tools | `35.0.0`, `36.1.0` | Need generated project's matching build-tool checks. |
| `Get-Command adb` | Not on PATH | Full SDK path exists. |
| Full-path `adb version` | ADB `1.0.41`, platform tools `36.0.2-14143358` | Tool works; device access was not enumerated/verified. |
| `Get-Command xcodebuild`, `Get-Command pod` | Not found on this Windows host | No local iOS compilation route here. |
| Fresh repository inspection | Initial commit `7c28de6`, README only | No native projects, app configuration, dependency manifest or lockfile to validate. |

Commands were `Get-Command` for tool paths, `Get-ChildItem` for known SDK/JDK directories, tool version queries, repository status and file reads. The Android SDK inspected was the user's existing `%LOCALAPPDATA%/Android/Sdk`. No SDK manager, Gradle, Expo project creation, npm installation, device install or running service mutation was executed. No signing material was read.

## First approved milestone: establish engine viability

One configuration owner creates the minimal Expo58 app only after explicit design approval. Backend and visual authors can proceed on independent work, but the playback owner must not build dependent playback features on an unproven engine.

In parallel, the backend worker implements the minimal additive `/api/mobile/v1` device-session/auth slice and a closed mobile-only ingress using synthetic fixtures. The app consumes that listener contract for the proof. This is an early dependency of native authentication, not work postponed until all typed-media features are complete. No development-owner key shortcut is acceptable even for the first proof. Canonical proposal: [server audit](../../cadence-server/docs/mobile-audit/server-capabilities.md).

1. Install/pin the approved stable baseline and `expo-dev-client`; run TypeScript, `expo install --check`, `expo-doctor` and reproducible Android prebuild/build. Verify generated permissions include playback service and exclude microphone/recording. Record Gradle/JDK/SDK versions.
2. Read the exact audio package's native source. For `expo-audio@58.0.12`, add and test the narrow per-source Android playlist header fix, or use a newer stable patch only after proving it contains the fix. Check in exact patch provenance, apply-failure checking and removal criteria; verify a clean install/prebuild reproduces it. Test per-item different headers and initial/add/insert/replace/removal/repeat/range paths. A newer source branch or a green JS test suite does not suffice.
3. Use an owned local test server with synthetic music and a long chaptered M4B; issue ephemeral native device credentials through the proposed server auth surface. Validate headers on initial GET, seek Range requests and subsequent queue items. Do not use a production owner key.
4. Run the same slice in a native iOS development build on a suitable Mac and actual device. If blocked, record that platform as blocked and continue independent work; do not mark the engine cross-platform verified.
5. Repeat authentication/Range/queue/background tests against the actual approved HTTPS ingress and authorized real media. Verify no Access HTML login redirects, credential leaks to redirects, TLS bypass, unprotected artwork or shared cache leakage.
6. Select the engine only after the following minimal acceptance passes: authenticated queue transition while locked, seek after access-token expiry, silent refresh without UI, native sleep boundary, persisted position after abrupt process termination, and restored native state without recreating the player. If adaptation becomes extensive, choose the app-owned Media3/AVQueuePlayer route or evaluate RNTP5 under the agreed license scope.

Possible commands after approval (not commands already run): `npm ci`, `npx expo install --check`, `npx expo-doctor`, `npx expo prebuild --platform android`, `npx expo run:android --device`; on macOS, the matching iOS prebuild and `npx expo run:ios --device`. Use the SDK's accepted dev/release build modes and inspect generated native changes before any clean regeneration. Record exact commands, exit codes and artifact hashes in an execution log when work occurs.

## Consequential acceptance matrix

All rows are **NOT RUN** as of this document. Use fresh synthetic fixtures first; real-library tests require an approved endpoint/session and consented media selection. Every native result must name platform/device, OS, app/dependency versions, build mode, server revision, network and fixture.

| Area | Scenario and evidence | Required result |
| --- | --- | --- |
| Enrollment / scope | Enroll two devices with separate credentials; one permitted library, one denied. Restart app/server; exercise rotation and refresh reuse detection. | Scope enforced on catalog, audio, artwork and mutations; no owner authority or cross-account cache. |
| Logout / revocation | Revoke a device during an already-open long audio response and artwork response; then range-seek/request the next item/artwork; logout online and offline; reinstall with retained iOS keychain. | Active audio/artwork leases cancel and open responses terminate; subsequent reads fail. Already buffered or deliberately downloaded bytes cannot be remotely recalled, so local playback/download policy is explicit. Server revocation remains distinguishable from local logout; no silent reuse of stale installation identity. |
| Transport | Valid HTTPS, invalid chain/name, clock skew, redirects, HTTP endpoint, Cloudflare Access challenge and server outage. | Valid path succeeds; invalid TLS/HTTP/auth paths fail closed with recoverable UI where appropriate. No less-trusted fallback. |
| Range semantics | GET and HEAD; open-ended/suffix/valid/invalid ranges; validators and media change mid-download; stream and artwork with no/expired/revoked credentials. | Correct `200/206/416`, Content-Range/length and identity; authorization never bypassed; no stale bytes appended across revisions. |
| Authenticating queued media | Different ephemeral auth headers per queue item; skip, reorder, repeat, add while locked; token expires before next track and before seek. | Native requests include correct current credential. No UI wake required, no credentials sent cross-origin. Known Expo playlist defect covered. |
| Basic listening | Browse/select/play/seek/pause/resume, mini/full player navigation, queue reorder/shuffle/repeat. | One engine and consistent position/state across UI and OS. No player reset on navigation or window resize. |
| Background | At least 60 minutes locked with >3 native queue transitions, then repeat a sustained long-book session; inspect process/service and native event journal. | No unexpected pause; correct metadata/control updates; queue window replenishes; progress persists even while JS/UI is inactive. |
| OS controls | Lock screen, notification, wired controls, Bluetooth play/pause/seek/skip; disconnect headset and reconnect. | Native command matches selected media type; unplug pauses; no unexpected speaker blast or duplicate commands. |
| Interruptions | Incoming call, navigation prompt, competing music app, Siri/assistant, audio-focus loss/duck, interruption cancellation. | Appropriate pause/duck and only policy-approved resume; manual pause is never undone by a later interruption event. |
| Process lifecycle | Background UI unmount, Android swipe-away, force-stop, OS process kill, crash during checkpoint, device reboot. | No false promise of playback surviving force-stop. Last durable queue/position restored correctly; replay never overwrites newer server progress. |
| Connectivity | Wi-Fi -> cellular -> Wi-Fi; airplane mode then reconnect; DNS/IP change; slow connection; server restart. | Bounded retries; confirmed position retained; no full-library reload or unnecessary login. Already buffered audio may continue until exhausted. |
| Codec/container | Synthetic FLAC, MP3 CBR/VBR, AAC M4A, AAC/ALAC M4B, Ogg/Vorbis/Opus when present; 2+GB and 20+hour media. | Record actual decode/seek matrix by platform. Unsupported media yields clear error; never silently modifies originals. |
| Gapless | Known seamless adjacent fixtures, capture output around boundary at normal rate with identical then mixed encodings/sample rates. | Report measured gap/overlap and fixture. Do not claim universal/sample-perfect gapless from documentation alone. |
| Audiobook | Single-file chapters and ordered multifile book, seek across chapter/file, speed changes, bookmark, chapter sleep, completion then intentional restart. | Stable book-wide location and chapter mapping; timer stops natively at selected boundary; state survives app/network/device changes. |
| Progress conflicts | Device A advances; offline B rewinds then reconnects; out-of-order/duplicate requests; manual restart; completion vs older advance; time skew. | Revision conflict handled explicitly; delayed update cannot overwrite newer state; intentional rewind at current revision accepted. |
| Podcast imports and RSS — required | Imported files plus server RSS subscription/refresh/enclosure retrieval; publication order with ties/missing dates, played/unplayed, resume, speed/skip/sleep; changed enclosure, duplicated GUID, imported/feed duplicates and bad feed. | Stable episode identity/order/progress; refresh/ingestion errors visible without deleting existing episodes; no duplicates from repeated fetches; SSRF, redirect/DNS-rebinding and fetch-budget tests remain backend-owned. |
| Offline and storage controls — required | Download/resume/cancel under bad network; Wi-Fi-only policy; insufficient space and capacity limits; media revision changes; kill/restart; airplane-mode play; per-item/total storage display; remove download while preserving progress; logout cleanup. | Only verified files marked available; no network needed for downloaded item after restart; retry/resume safely handles validators; intentional files stay separate from evictable cache; storage totals/removal are accurate; credentials/account state and files remain isolated. |
| Catalog at scale | 30k synthetic library, 100k stress, real verified count later; initial sync, incremental edits/deletes, interrupted sync, cursor reset. | Stable identities, atomic checkpoints, virtualized views and bounded active result memory; no missing/duplicated rows. |
| Themes/accessibility | Light/Dark/System, text size at 100/150/200%, VoiceOver/TalkBack, reduced motion, bold text/high contrast where available. | Legible controls/labels, visible focus and no clipped essential actions; contrast measured against actual tokens. |
| Fold6 | Folded/unfolded and split screen during browsing, scrolling, transition, playback and queue reorder. | Layout fits measured window; focus/scroll/navigation retained; no engine duplication or seek reset. |
| Personal delivery — required | Offline launch of embedded-JS release-like Android APK; matching iOS signed development build through the resolved Mac/signing route. | APK install and iOS development install documented; production-like offline listening needs no Metro, Expo account or cloud-update service; build/signing identity recorded without secrets. |

Android media behavior should be checked against [MediaSessionService](https://developer.android.com/media/media3/session/background-playback); iOS interruption behavior against [Apple's handling guidance](https://developer.apple.com/documentation/avfaudio/handling-audio-interruptions). Simulator success does not verify Bluetooth, hardware decoding, battery or real radio transitions.

## Performance targets, not observations

Use a release-like build with embedded JS, no debug inspector, a known 30,000-track fixture and measured network. Profile on the Fold6 folded/unfolded and a named physical iPhone; report OS, refresh rate, device thermal state, build, library count and network RTT/bandwidth. Establish a baseline, then fix the measured worst bottleneck.

| Measure | Initial target | Method |
| --- | --- | --- |
| Cached cold launch to actionable home | p95 <=1.5 s | Native launch markers to first actionable content across >=20 launches; no claim from Metro. |
| Tap to visual feedback | p95 <=100 ms | Instrument input and committed feedback; separate later network completion. |
| Cached search/results | p95 <=150 ms after query debounce | Instrument local query and first visible rows on 30k fixture. |
| Playback start | p95 <=2 s LAN; <=5 s on defined cellular test | Native play intent to audible start; separate cache hits, formats and RTT. |
| Seek recovery | p95 <=2 s on defined healthy connection | Native seek request to audible target; record accuracy per codec. |
| Scrolling / player transitions | <=1% missed 60 Hz frame deadlines in a scripted 30 s interaction | Platform profiler, not inferred from React rerender counts. Evaluate 120 Hz separately against 8.3 ms; do not promise it before measurement. |
| Active catalog memory | No monotonic growth after repeated browse/search; initial incremental-memory budget <=100 MB over idle shell | Native/JS heap samples through repeatable loops; decoded artwork bounded. Establish and report total PSS separately. |
| Crash recovery position | <=5 s lost while actively playing; action transitions persisted immediately | Abrupt kills at randomized checkpoints, compared with native monotonic elapsed playback. This target requires native durable writes. |
| Progress network writes | Coalesced roughly every 15 s plus pause/seek/chapter/end | Verify no per-frame requests; errors leave durable pending actions, not dropped updates. |

A failure changes engineering priority, not the reported measurement. Lower-confidence targets should be revised with evidence and rationale. No battery or frame-rate claim is made by this audit.

## Responsibility and result recording

Configuration/dependency owner alone changes manifests, lockfiles and generated-client/common interface definitions. Playback worker owns native engine/service/media controls; backend worker owns sessions, progress/media contracts and server tests; UI worker owns approved visuals and navigation consumers. Agree contracts before consuming them.

Every execution record should include date; test ID; exact command/action; code/dependency revisions; synthetic fixture specification or non-sensitive real-media classification; device/build/network conditions; observed result; sanitized evidence location; PASS/FAIL/BLOCKED/NOT RUN; and next action. Never save tokens, raw signed URLs or personal media payloads in Git or Obsidian.

An agent other than the author should review the playback-auth and progress-conflict changes once implementation begins. The coordinator integrates results and is the sole writer of canonical Obsidian status. Current blockers: explicit design approval; server deployment/readiness and actual approved direct HTTPS endpoint/device-session surface; Android API37 toolchain completion; physical device access; macOS/Xcode/iPhone signing route. RSS and offline storage acceptance are required by selected scope, not deferrable by default. No native acceptance has passed yet.

Design review evidence is tracked with the isolated prototype. Browser preview reachability/rendering failures are design-tool evidence only; neither those failures nor a successful browser mockup establish native audio, authentication, offline or performance behavior.
