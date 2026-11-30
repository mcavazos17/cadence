# Cadence mobile architecture proposal — 2026-11-17

Status: **audit proposal, now superseded in part by approved implementation**.
Mikey approved Midnight Signal v1 on November17. The fresh scaffold and native
proof are in progress; see [current implementation evidence](native-proof.md).
The engine acceptance and platform limitations below remain gates until measured.
This document belongs to the fresh `cadence` repository, observed at `7c28de6` with only a README before this audit. The older bTunes implementation is historical context, not the starting codebase.

**Scope selected by Mikey on November 17:** both imported podcast files and server RSS subscriptions; offline downloads with storage controls; personal Android APK and iOS development build. Scope answers do not constitute visual design approval. Mikey also confirmed that Cadence Server is not running. Deployment readiness and VM/container placement are under separate evaluation; no live endpoint is assumed.

## Recommendation and release gate

Use TypeScript, stable Expo SDK 58 and its React Native 0.88.1 / React 19.3.0 baseline, native development builds, and generated native projects. The framework choice meets the brief; no departure is justified. React Native recommends a framework for new apps and identifies Expo as an option; Expo's hosted services are optional. [Framework guidance](https://reactnative.dev/docs/environment-setup), [stable release, October 15](https://expo.dev/changelog/sdk-58).

The first playback candidate is **expo-audio 58.0.12 behind a Cadence playback interface**, with a deliberately bounded native proof immediately after design approval. It is not ready to adopt unchanged: the published Android playlist path drops authentication headers, and reliable native progress journaling, credential renewal, and sleep-at-chapter behavior still need an implementation path. A successful one-track demo does not close these gaps.

Before dependent playback features, prove authenticated queued playback and the native lifecycle requirements in [native-validation.md](native-validation.md). Prefer a later stable package with the header fix if verified available at that point; otherwise assess a small checked-in, version-pinned patch and native lifecycle adapter. If those changes would require maintaining much of the engine, use an app-owned Expo native module around Media3 and AVQueuePlayer. Keep the same TypeScript interface. Do not silently substitute expiring credentials in public URLs or a long-lived owner key to make a demo pass.

The first milestone includes the minimal additive `/api/mobile/v1` device enrollment/session and closed mobile ingress, built by the backend worker in parallel with the native build shell. That secure vertical slice precedes completing typed books/podcasts/listening state. The [server audit](../../cadence-server/docs/mobile-audit/server-capabilities.md) owns the canonical proposed API and progress contract; this document is a consumer plan.

RNTP v5 is a credible alternative if its licensing fits the selected audience and an actual SDK 58 build passes. It is not the default because it introduces a restricted license and the retrieved package's example/development dependency is RN 0.83, not proof of RN 0.88 compatibility. Production engine selection is therefore **conditional**, not falsely recorded as verified.

## Stable dependency snapshot

Retrieved November 17, 2026. Official SDK reference identifies SDK 58 as latest stable, RN 0.88, React 19.3.0, Android minimum 7 / compile API 37 / target API 36, iOS minimum 16.4 and Xcode minimum 26.4. The published `expo@58.0.26` package supplies the exact native dependency mapping below. Node 24.13.1 satisfies that package's Node range. [SDK compatibility](https://docs.expo.dev/versions/latest/), [package metadata](https://registry.npmjs.org/expo/58.0.26), [published dependency map](https://unpkg.com/expo@58.0.26/bundledNativeModules.json).

| Purpose | Proposed exact initial version | Evidence / condition |
| --- | --- | --- |
| Expo / React Native / React | `58.0.26` / `0.88.1` / `19.3.0` | Published SDK mapping; no beta/canary. |
| Native development client | `expo-dev-client` `58.0.21` | SDK mapping. |
| Playback candidate | `expo-audio` `58.0.12` | SDK mapping; known Android playlist header defect below. |
| Navigation | `expo-router` `58.0.32`; `react-native-screens` `4.30.1`; safe-area-context `5.11.1` | SDK mapping; validate native transitions and resizing. |
| Gestures / motion | gesture-handler `3.3.0`; reanimated `4.7.1`; worklets `0.13.0` | SDK mapping; one owner installs the matched set. |
| Local database / credentials | `expo-sqlite` `58.0.18`; `expo-secure-store` `58.0.3` | SDK mapping. |
| Artwork / files / connectivity | `expo-image` `58.0.18`; `expo-file-system` `58.0.14`; NetInfo `12.0.1` | SDK mapping; credentials never enter image URLs. |
| Large lists | FlashList `2.3.2` | SDK mapping; benchmark against ordinary virtualized lists before adding complexity. |
| Feedback | `expo-haptics` `58.0.8` | SDK mapping; obey user/system settings. |
| Server request cache | TanStack Query, stable v5 line | JS-only proposal; resolve and pin exact patch during approved scaffold, not yet installed. |

These are a reviewed **pin proposal**, not an installed lockfile or a compatibility test result. After approval, one configuration owner checks the current stable patch mapping, pins exact direct versions, commits the lockfile, runs `expo install --check` / `expo-doctor`, and compiles both platforms. Do not update React Native independently of Expo. SDK compatibility does not imply every third-party module passes.

## Audio engine comparison

| Candidate | Evidence for relevant capabilities | Consequential limitation | Disposition |
| --- | --- | --- | --- |
| expo-audio `58.0.12` (MIT) | Native `AudioPlayer` and `AudioPlaylist`; queue add/insert/remove/skip and repeat; HTTPS source headers; local files; speed; seek; native media controls; plugin supplies Android foreground playback service and iOS background mode. Playlist documentation describes gapless support. | Published Android playlist ignores source headers even though the common source type documents them. No documented native sleep timer, end-of-chapter boundary, durable progress journal, or in-flight credential-refresh callback. Lock-screen artwork API exposes a URL, not an auth-header object. Exact gapless/codec/queue behavior requires devices. | First proof candidate because current SDK supplies native queue/service support and permissive licensing; must fix or replace the broken authenticated queue path before acceptance. |
| RNTP `@rntp/player` `5.13.0` | Maintainer describes New Architecture/bridgeless RN >=0.76, background queue/control support, native caching/preloading; product page advertises native sleep countdown/end-of-track. Native sample `setupPlayer` has explicit audio focus and noisy-route behavior. | New commercial license; personal use has a narrow definition. No verified SDK58/RN0.88 build. End-of-track is not an arbitrary chapter boundary inside an M4B. Cache is not a durable, user-managed download contract. Auth refresh, source headers, and long-file accuracy still need native proof. | Alternative after license/audience and exact integration evidence, without purchasing or activating anything. |
| RNTP v4 (`react-native-track-player`) | Apache-2.0 branch retains established background service/queue API and historical Expo integration. Branch observed with September 30, 2026 commit. | v5 is a rewrite, not a compatible upgrade. Older bridge/native implementation cannot be assumed compatible with RN0.88 simply because package peer ranges permit it. | Do not anchor a new SDK58 app to v4 without a separately demonstrated reason and build. |
| react-native-audio-pro | MIT; README documents Media3/AVFoundation, audio and artwork headers, long-form playback, dev-build installation. | Maintainer's current README explicitly says archived/no longer maintained; queue progression examples depend on JS callbacks. | Reject for a fresh app requiring maintained dependencies. |
| App-owned Expo module: Media3 + AVQueuePlayer | Android's official MediaSessionService supports playback independent of UI activity; Apple's AVAudioSession/AVQueuePlayer and remote commands provide native system integration. Gives control over auth, native timers and durable position events. | Highest engineering/maintenance cost; two native implementations and platform-specific codec tests. Gapless is a measured behavior, not implied by class names. | Contingency if the narrow Expo adapter becomes a fork of the player; still Expo/RN, not a stack departure. |

Evidence: [Expo audio reference](https://docs.expo.dev/versions/v58.0.0/sdk/audio/), [published audio package](https://unpkg.com/expo-audio@58.0.12/package.json), [RNTP owner README](https://github.com/doublesymmetry/react-native-track-player), [RNTP package](https://registry.npmjs.org/@rntp/player/5.13.0), [RNTP license](https://github.com/doublesymmetry/react-native-track-player/blob/main/license.txt), [RNTP v4](https://github.com/doublesymmetry/react-native-track-player/tree/v4), [Audio Pro owner README](https://github.com/evergrace-co/react-native-audio-pro), [Android service](https://developer.android.com/media/media3/session/background-playback), [Apple audio session](https://developer.apple.com/documentation/avfaudio/avaudiosession).

### A release-specific defect, not only an issue report

`expo-audio@58.0.12/android/.../AudioModule.kt` constructs `AudioPlaylist` with `DefaultDataSource.Factory(context)` and a callback returning bare `MediaItem`s. `AudioPlaylist.kt` calls `addMediaItem` using that shared factory. By contrast, the single-player `createMediaItem` path constructs a `MediaSource` with `httpDataSourceFactory(source.headers)`. This directly explains why a single authenticated track is insufficient proof of authenticated queues. [Released AudioModule.kt](https://unpkg.com/expo-audio@58.0.12/android/src/main/java/expo/modules/audio/AudioModule.kt), [released AudioPlaylist.kt](https://unpkg.com/expo-audio@58.0.12/android/src/main/java/expo/modules/audio/AudioPlaylist.kt).

Upstream [issue 51434](https://github.com/expo/expo/issues/51434) and [PR 51745](https://github.com/expo/expo/pull/51745) describe this defect/fix. The retrieved stable [58.0.12 changelog](https://unpkg.com/expo-audio@58.0.12/CHANGELOG.md) and released source do not contain the fix. Do not equate a proposed or merged fix with a shipped stable patch. The changelog does show customizable lock-screen skip intervals in 58.0.10, while the rendered reference type omitted those fields; verify the shipped TypeScript/native definitions before using them.

### Required engine extension boundaries

- The native player, including its queue and OS media session, has one lifetime independent of React screens. Do not mount a `useAudioPlayer` or `useAudioPlaylist` per screen. An application-owned service may wrap a non-auto-releasing factory, provided native lifecycle tests prove it remains alive.
- Time-based sleep and end-of-chapter stopping must execute natively. JavaScript `setTimeout` and foreground progress callbacks are not a reliable locked-screen timer. Single-file books need a time boundary; multifile books additionally need prevention of automatic advance after the selected chapter.
- Record native position checkpoints and user actions to durable storage before relying on JS delivery. Reopening the UI reads the native authoritative snapshot. An engine emitting events does not prove those events were persisted while JS was suspended or before process death.
- Auth belongs to a source resolver. The native layer must be able to obtain a fresh short-lived media credential or replace a failed source at its confirmed position without waking UI. A fixed header captured when queueing a track may expire before that track plays. Test refresh with queued items and seeks. Never forward a bearer to a different origin following a redirect.
- Fetch protected artwork through the authenticated client into an account-scoped local file. Validate that the engine's OS metadata loader accepts that local URI; if it does not, add a native metadata adapter. Do not make covers public to work around an API limitation.
- Keep an ordered queue of stable media IDs, source revisions and intent in SQLite. Load a bounded native window with enough prefetched items for continuous background use; a native mechanism must replenish it if JS cannot run. Exhausting that window while locked is a failure, not a reason to reload the whole library.
- Do not promise gapless for every encoding. Use synthetic gapless album boundaries, original FLAC/MP3/AAC and real format samples after approval. M4B is a container/metadata convention, not a universal codec guarantee; chapter parsing belongs to the server and decoded playback to the device. [Android format and seek limits](https://developer.android.com/media/media3/exoplayer/supported-formats).

The smallest proposed local native module has three responsibilities: **session source resolution** (same-origin credential renewal and source replacement), **durable playback coordination** (native snapshot/journal, command ordering and queue replenishment), and **timed boundaries** (sleep countdown/chapter stop and interruption policy). It must control the selected engine's actual native player, not create a second player. Whether Expo's native objects can be safely extended through supported interfaces must be proven during the spike; no such adapter is implemented or assumed to exist. If accessing those responsibilities requires invasive Expo internals, move ownership into the app module around the platform engines and record that decision before dependent consumers proceed.

Any temporary dependency patch must apply to the exact published package with a checked-in diff, source/version/hash provenance, a clean-install failure if it no longer applies, upstream issue link, and a removal criterion. Verify initial/add/insert/replace/repeat/seek paths, per-item header isolation and cross-origin redirect behavior on native Android. Regenerate from a fresh checkout to show the change survives prebuild; do not leave a manual `node_modules` or generated-Gradle edit as the implementation. Native timer/auth/journal code must have platform tests plus locked-device evidence; a TypeScript mock of the adapter cannot validate its lifecycle.

## Application boundaries

```mermaid
flowchart LR
  UI[Home · Search · Library · Settings] --> P[Playback commands and selected state]
  UI --> Q[Request cache]
  Q --> API[Typed HTTPS API client]
  API --> S[Cadence Server native API]
  P --> N[One native player and media session]
  N --> R[Authenticated media resolver]
  R --> S
  N --> DB[(Local SQLite journal and queue)]
  Q --> DB
  API --> K[OS secure credential storage]
  DB --> SY[Revision-aware synchronization]
  SY --> API
```

**Navigation and layout.** Expo Router with native stacks for detail screens and a persistent app shell for the player; Home, Search, Library and Settings entry points should follow the approved design. Use actual window width and safe areas, not device names, for compact/expanded layout. Fold6 expansion preserves navigation, selected item, scroll offset and playback. UI can show the same detail/player in a second pane without creating a second engine. Full-player dismissal respects platform back navigation; gesture and animation versions come from the SDK mapping.

**Server state and catalog.** Use a typed transport layer and bounded request cache for active server queries. Persist the catalog, sync checkpoints, queue and pending user actions in SQLite, keyed by `(serverIdentity, principalId, libraryId)`. Bootstrap visible pages, then perform checkpointed sync; a change-feed reset rebuilds that catalog namespace transactionally. Cache state remains browseable during outages and does not force sign-in for transient network errors. Track count is historically about 26,035, not verified current; test 30,000 synthetic tracks initially and 100,000 as a stress case.

**State subscriptions.** The player exposes a small selected-state store. Progress updates may redraw time labels and seek progress, never the root navigation or library list. UI animation interpolates between native position samples and resynchronizes after seeks/rate changes. Pause, seek, skip and reorder commands carry IDs for deduplication; optimistic UI reflects acknowledged/error state.

**Media domains.** Music history, book/episode resume records and transient player position are separate. Book position is `(bookId, partId, offsetMs)` with a derived book-wide offset, explicit completion and a chapter map from the server. Episode identity comes from its server record, not mutable title/URL. Audiobook speed/skip preferences can differ from podcast preferences. Queues preserve stable IDs; metadata changes do not silently change the item being played.

**Podcasts and RSS.** Both imported episodes and subscriptions are selected first-release scope. Feed ingestion, periodic refresh, enclosure retrieval, identity/deduplication and visible job failures belong to Cadence Server. The phone browses typed show/episode data and submits subscription commands; it does not fetch feeds independently or retain infrastructure secrets. Server fetching must validate schemes, redirects and resolved destinations, resist SSRF/DNS rebinding, and bound payloads, decompression and time. Imported files and feed entries can map to the same stable episode only through explicit dedupe evidence; mutable titles alone are insufficient. Preserve publication order with deterministic ties and played/unplayed state independently of music history.

**Progress conflict contract.** Follow the canonical server audit before dependent implementation. Every mutation includes an idempotency ID, device ID, per-device sequence, playback session ID, base server revision and listening epoch, plus operation intent (`advance`, `seek`, `restart`, `complete`, `reopen`). The server accepts a mutation based on the current revision and returns the next revision; restart/reopen increments the epoch, and duplicate IDs return the prior result. A stale revision/epoch returns `409 progress_conflict` and retains the local alternate point, rather than overwriting newer state based on largest position or client clock. An intentional rewind based on the current revision is valid. The user can choose an old checkpoint and send a fresh explicit action against the new revision; do not silently rebase offline batches. Playlist edits need their own revision, while the initial queue remains device-local. Progress is not a generic last-write-wins blob.

**Files and offline.** Offline downloads with storage controls are selected first-release scope and required release acceptance. Deliberate downloads use a manifest separate from evictable artwork/buffer cache. Verify media version/hash/length; support HTTP Range resume only against the same revision/validator; stream to a temporary file and atomically mark complete. Namespace files by server/principal; expose per-item status, retry/resume/cancel, Wi-Fi preference, total storage use, capacity limits and removal that preserves listening progress. Reconcile offline progress on reconnect. A buffered native audio file is not an offline feature. Logout behavior must explicitly stop playback, revoke device credentials and remove that account's downloaded and cached files; failure to revoke while offline cannot be described as server revocation. Already downloaded bytes cannot be remotely recalled by revoking a session; enforce the local cleanup policy when the app can process it.

**Settings and accessibility.** Light/Dark/System tokens, text scaling, screen-reader names and adjustable actions, >=44 pt iOS / 48 dp Android targets, reduced-motion alternatives, and purposeful haptics. Request no microphone permission for a listening-only app (`expo-audio` plugin recording permissions must be disabled). Optional casting, CarPlay/Android Auto, equalizer, lyrics and social integrations stay separate unless approved.

## Native authentication proposal

The server audit reports that the existing native API uses `X-StreamBox-Key` and existing LAN admission is not a safe public native-session surface. This app must use an additive server device-session contract; do not put the development owner key in a phone. Existing signed peer/relay protocols remain intact. Route and contract details belong to the server audit and owning code, not a second specification here.

Proposed lifecycle: a user enters the discovered HTTPS endpoint once, confirms server identity and completes an owner-approved device enrollment; the phone receives a revocable device session scoped to a principal and permitted libraries. Store the refresh credential in OS-backed secure storage, keep API access tokens transient, rotate refresh credentials transactionally, serialize refresh requests, and revoke the device on logout. An API `401` may trigger one credential refresh; `403`, revocation, TLS failures and unexpected redirects are terminal for that attempt, never invitations to use HTTP or a less-trusted route. Network errors retain cached state and resume at the confirmed position after bounded backoff.

For locked-screen listening, refresh material needs a background-compatible secure accessibility policy after first unlock; do not require an interactive biometric prompt during automatic refresh. Android backup must exclude unrecoverable secure-store entries. iOS keychain material can survive reinstall, so a missing local installation marker must trigger explicit re-enrollment/cleanup instead of silently selecting a prior identity. No credentials in query strings, logs, analytics, crash reports or artwork cache keys. [SecureStore behavior](https://docs.expo.dev/versions/v58.0.0/sdk/securestore/).

A server-issued media session may use a separate narrowly scoped credential for the active playback session, but its expiration, native renewal, per-library authorization and revocation must be tested. Longer credential lifetime alone does not solve background correctness. All media and artwork requests require authorization; response caching must be private and proxy behavior verified. Mikey confirms the server is not running; there is no verified deployed Cadence hostname or native endpoint. Deployment placement, Cloudflare DNS/CDN/Tunnel/Access decisions and live ingress authorization remain the coordinator's infrastructure work. Neither design nor scope selection authorizes new public exposure or disruptive deployment.

## Native project and build policy

Use Continuous Native Generation: commit app configuration, config plugins, local Swift/Kotlin modules, exact dependencies and lockfile; generate `android`/`ios` as reproducible build outputs. Never depend on manual generated-file edits. Before regeneration, inspect native directories and preserve any previously unported modifications. Custom platform behavior belongs to a local Expo module and lifecycle subscriber. [Custom native code](https://docs.expo.dev/workflow/customizing/).

Use `expo-dev-client` from the first approved scaffold. Local `expo run:android` compiles with Android SDK/Gradle; `expo run:ios` needs macOS/Xcode. EAS/cloud builds remain optional and are not a media or application-data dependency. Release-like acceptance embeds the JS bundle and works without Metro, Expo login or an Expo-hosted runtime. [Development builds](https://docs.expo.dev/develop/development-builds/introduction/), [local build workflow](https://docs.expo.dev/guides/local-app-development/).

Personal Android APK for the Fold6 and iOS development build are the selected delivery scope. Use a distinct development application ID so the new app cannot accidentally replace the older bTunes/Cadence install and its data. Decide the final release identity/signing lineage before distribution. The practical iOS Mac/Xcode, device and signing route remains unresolved: native proof requires a suitable Mac and physical iPhone, or an explicitly approved alternative build route plus device testing. No Apple subscription, cloud build charge or publication is authorized merely by the selected scope.

## Selected scope and remaining gates

The coordinator received the selected scope recorded at the top: imported podcasts plus RSS, offline downloads/storage controls, personal Android APK and iOS development build. These capabilities must appear in the implementation and acceptance plan after design approval; they are no longer optional assumptions. Remaining gates are explicit approval of an exact visual artifact/version, server deployment and direct HTTPS readiness, authenticated native engine proof, and practical iOS tooling/signing/device access. Do not ask the user to select routine libraries or treat unresolved iOS tooling as a reason to stop independent documentation/design work.

## Evidence boundary

This task performed documentation and published-source research plus read-only local tool inventory. No package installation, migration, native build, emulator/device playback, public endpoint test, performance profile or production edit was performed. The proposal intentionally exposes the audio/auth blocker before design approval. Exact commands observed and native acceptance gates are recorded in [native-validation.md](native-validation.md).
