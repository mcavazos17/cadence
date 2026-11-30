# Android playback controls

Canonical Kotlin sources here are copied into the pinned `expo-audio` project by the reviewed hash guard. The adapter attaches to its existing `AudioPlaylist` and Media3 player. It creates no second player or service, changes no source transport, and leaves the native session broker responsible for authorization.

Controls support speed 0.5–2x, integer backward/forward steps of 5–120 seconds, repeat off/one/all, and native shuffle. Next/previous use the native playlist order. The queue's original indices remain stable for metadata and progress. A small service patch updates notification buttons and seek intervals without replacing the current MediaSession.

`preferences.ts` serializes a small SecureStore-backed settings record scoped to the exact listener/server/library/device session. Music and spoken speed are separate (both initially 1×); repeat/shuffle apply to music only. Skip intervals are shared. Queues restore these settings before loading, and native item transitions choose the appropriate rate even while JS is suspended. An unreadable record uses defaults without replacing the stored record; a failed setting change reports an error and preserves the active settings. `clearPlaybackPreferences()` must be called for intentional sign-out/account replacement; its serialized clear wins over pending writes. Sleep is never stored. Identity and queue-generation checks fence late restores/changes. No bearer or refresh credential is stored in this settings record.

Cold offline restoration uses the native broker's retained credential-free scope
through `readQueueScope`, with asynchronous identity checks before and after
storage. It does not depend on a successful JS capabilities request or mark a
session connected. This fixes candidate 3's offline restore stopping at settings
restoration before the saved seek. Six preference tests now cover the retained
scope path, delayed scope/account replacement, persistence and logout; actual
cold airplane-mode restore still requires the next bundled APK check.

Sleep modes are:

- **After a duration:** a monotonic `elapsedRealtime` deadline, 1 second–12 hours, continues through pause/buffering and item changes. A native Handler checks at most once per second and pauses at expiration. No JavaScript timer is involved.
- **Selected chapter boundary:** a Media3 position message targets a position inside the current file, including a chapter inside one M4B. Seeking backward retains this selected boundary; seeking to/past it pauses and clears the timer. If native playback passes the boundary while the bridge command is in flight, it pauses immediately. An explicit item change cancels the timer. An automatic transition/end pauses before continuing. Omitting an end position selects end-of-item, including episodes without chapters.
- **Off / queue clear / destroy:** cancels native callbacks and restores the prior pause-at-end policy. Generation checks prevent an already-queued callback from pausing a replacement timer or item. Cold-restored queues intentionally do not restore sleep timers.

The UI must label the selected chapter/title or target time. Native status reports the active mode, remaining seconds, target index and captured chapter end; source URLs and credentials never enter that status. Settings from an older binary without the bridge reject with a safe “update this app build” message.

The implementation uses [Media3 position messages](https://developer.android.com/media/media3/exoplayer/listening-to-player-events) with the player's application looper and [native player repeat/shuffle/speed APIs](https://developer.android.com/media/media3/exoplayer/hello-world). An end-of-item pause also prevents automatic queue continuation before an end message is observed.

Focused JVM tests cover deadline/replacement/seek/item-change policy and the actual native adapter against injected Media3/Handler objects. TypeScript tests cover native command delegation, invalid-input preservation, status allowlisting and logout fencing. These are not device timing or background acceptance. A new APK must verify audible speed, notification skips, repeat/shuffle, timer expiration while JavaScript is suspended, internal M4B chapter sleep, seeking across its boundary, cancel/replacement, interruptions and process restart. iOS remains separately gated.

Verified locally November 19: the patched Kotlin compiled; all 13 control JVM tests passed alongside 13 broker regressions, including the reviewed Media3 ICY metadata request-header compatibility fix. All 31 focused playback TypeScript tests, five patch tests, TypeScript checking and the installed-source hash guard passed. The full app suite remains the coordinator's combined integration gate; this record covers the owned playback slice.

Regenerate/apply with `node scripts/audio-create-patch.mjs out/native-session/package` and `node scripts/audio-patch.mjs`; use the exact pristine pinned package. Coordinate this single-writer patch with native broker changes. Run `node scripts/audio-patch.mjs --check`, TypeScript/tests, and the focused `:expo-audio:testDebugUnitTest` before packaging. Do not infer the native implementation from a JavaScript-only reload of an older APK.
