# Android native session authority

Implemented November 19, 2026. These app-owned Kotlin sources are installed into
the pinned `expo-audio` source project by the hash-checked audio patch. The bridge
adds a small set of `ExpoAudio` methods and a per-source Media3 data-source factory.
Canonical changes belong here and in `scripts/audio-create-patch.mjs`; regenerate
the patch from the exact pristine package, apply it, then run the source guard.
Never maintain a manual `node_modules` or generated-Android change.

## Ownership and transport

`CadenceNativeSession` is a process singleton. `CadenceSessionCore` serializes
refresh for JavaScript API calls, Media3 loader threads and managed downloads.
JavaScript never submits a refresh POST when this authority is available. An API
retry names its rejected access token, allowing native code to return a token
already rotated by another request instead of spending the refresh token twice.

Remote playlist sources capture the current session generation and approved
origin. Their initial bearer must have been issued within that generation.
Each network open, including a seek/range or next item, obtains current access
from the broker; a near-expiry credential is renewed before the request. An
HTTP 401 permits one serialized renewal/retry. HTTP 403, TLS errors and redirects
do not trigger a weaker transport or a media-request retry. Both native HTTP
clients retain normal TLS verification and disable redirects. Only original
track streams with an optional exact asset UUID, and exact podcast episode
streams, are admitted. No manifest/cache path or arbitrary remote URI is used.

The playlist and its position are not replaced during refresh. An accepted
response may continue beyond access expiry, matching the server contract; the
server still cancels active responses on device revocation. Local logout changes
the generation before waiting for a pending refresh and each data-source read
checks that generation. Already buffered bytes cannot be recalled. Server logout
remains best effort and its Boolean result must not be presented as confirmed
revocation when the server could not acknowledge it.

## Persistence and uncertain rotation

Only refresh state is persisted. AES-256-GCM uses an Android Keystore key and
authenticated format/application binding. Ciphertext lives under the private
`noBackupFilesDir` in a 0700 directory and a 0600 file. Writes use `AtomicFile`,
explicit file synchronization, directory synchronization and a read-back check
before publishing a newly rotated credential. Keystore access and HTTP run on
IO workers, never the player/main thread. No credentials enter observer events,
logs, URI query strings, download jobs or ordinary preferences.

A durable pending marker is written **before** submitting a rotating refresh.
A lost response, process death or post-response commit failure cannot safely
replay that credential against this server contract. Restart therefore requires
fresh approval instead of retrying the pending refresh. This deliberately favors
session integrity over automatic recovery from an ambiguous rotation; the server
does not provide refresh-operation idempotency. A confirmed refresh denial clears
the local account scope. An uncertain transport result can preserve the
credential-free scope for deliberately downloaded content while blocking further
credential use. Persistence errors fail closed.

An existing Expo SecureStore grant migrates once. Native state records whether
it has been initialized; a committed logout tombstone prevents a stale legacy
entry from being adopted if legacy cleanup was interrupted. Access credentials
remain in process memory. iOS continues through its existing secure-store path
and authenticated iOS playback remains separately gated.

## Offline module contract

`CadenceNativeSession.get(applicationContext)` exposes JSON-result methods to the
app's native offline module. Each result is `{ok:true,value:...}` or a sanitized
`{ok:false,code:...}`. It is not an exported Android service.

- `currentDownloadScope()` loads local state on an IO worker without contacting
  the server. Value is null or `{origin,serverId,principalId,libraryId,sessionId}`.
- `checkDownloadScope(scopeJson)` is a nonblocking identity check after that
  initialization. Use it before each local read/commit. Logout or a replacement
  enrollment invalidates the captured scope immediately.
- `authorizeDownload(scopeJson,rejectedAccessToken)` additionally requires an
  approved `streamUrl`. Its result contains only `accessToken` and
  `accessExpiresUtc`; refresh material never enters a persisted download job.

Offline playback accepts only
`content://<exact-current-application-id>.offline/media/<64-lowercase-hex-id>`
without credentials, query or fragment. The private provider must independently
check completed-file integrity and account ownership. The ContentDataSource
wrapper checks its captured account/session scope before opening and around each
read. No generic file URI, third-party content provider or network fallback is
allowed. An expired network access token does not prevent deliberate offline
playback; logout/replacement still does.

## Validation boundary

The native implementation compiled and its thirteen pure Kotlin tests passed
under `:expo-audio:testDebugUnitTest`. They exercise serialized rotation, queue
bindings across expiry, concurrent API/media 401s, logout during blocked refresh,
commit failures, pending-response restart, identity changes and offline-scope
semantics using injected clocks, stores and HTTP operations. Deterministic
scheduling tests also cover an older logout waiting behind a newer enrollment
and local-state loading racing logout. Generation checks occur both before and
inside the persistence lock; an obsolete logout cannot tombstone a newer grant,
and a delayed load cannot republish the old offline scope. Three initial Android
compile issues were corrected. The typed-stream/content-provider integration and
these generation fixes compiled in the focused native test run. The final
standalone APK must include this source checkpoint.

The first deliberate offline runtime test exposed Media3's internal
`Icy-MetaData: 1` request header on a progressive content URI. The wrapper now
admits only that exact internal header (or no headers), then strips it before
local content IO. Application-provided headers are still rejected at the source
factory; credentials, cookies and other request headers remain forbidden. The
new native regression test covers those allowed/rejected cases. Thirteen broker
and thirteen controls tests passed in the integrated focused run. The corrected
APK still needs the offline runtime repeat; unit tests do not close that gate.

TypeScript session/controller tests passed, as did four patch/provenance tests
and the installed-source guard before the next controls integration. These checks establish implementation and
build evidence, not Android Keystore runtime behavior or sustained playback.
Before marking renewal accepted, use the final standalone APK to verify a saved
grant migration/restart, a background queue transition and range seek beyond
15 minutes with JavaScript inactive, native logout/revocation, and failed
certificate/redirect handling. Record actual emulator/device, APK hash and elapsed
time. Physical radio, Bluetooth, power-loss recovery and iOS remain separate gates.
Native metadata/progress journaling and sleep timers are not implemented by this
credential broker.
