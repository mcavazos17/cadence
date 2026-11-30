# Managed Android downloads

The local `modules/cadence-offline` Expo module owns downloads and app-private
files. It uses AndroidX WorkManager **2.12.0**, the stable version published on
September 23, 2026, with a minimum API level of 24. This matches the app's Android
baseline. [Official release notes](https://developer.android.com/jetpack/androidx/releases/work).

`downloads.enqueueTrack(id)` resolves the track's exact available original asset.
`enqueueAsset({ id: assetId, title, author?, collectionTitle?, durationSeconds?,
mediaKind: 'audiobook' | 'podcast', spoken? })` resolves an imported book/show part through
protected asset identity and selects that exact file; it never substitutes the
first duplicate. `enqueueEpisode({ id, title, showTitle?, durationSeconds? })`
uses the protected RSS episode identity and original-byte stream.
The optional `spoken` relationship contains only `{ entity: { kind, id },
lastPartId }`. Imported spoken playback uses the asset ID as its logical part ID;
RSS uses its episode ID, and music keeps its track ID. Legacy imported/RSS episode
relationships can be inferred from those exact identities. A legacy book with
no recorded collection identity remains playable, with progress limitations
reported by the listening UI. Re-enqueueing its exact asset can fill the missing
relationship without changing completed bytes, offset, validator or worker
generation; a conflicting known relationship is rejected. The native return
checks the current account lease before and after building playback metadata.
The integrated native module compiled and passed 24 focused tests, including four
pure provenance tests. The metadata-backfill branch's no-redownload behavior is
code-inspected; SQLite/WorkManager runtime backfill acceptance is still separate.
Every enqueue captures the native account scope before fetching metadata, and the module
checks that lease again before accepting the job. Persistent content identity
includes HTTPS origin, server identity, principal, library, resource kind, track
or episode ID and asset ID. A download attempt also binds the device-session ID.

WorkManager stores only an opaque download ID and generation. The private SQLite
index stores metadata, scope, validators and committed offsets. Neither contains
access or refresh credentials. Every network open obtains short-lived access
from the shared native session broker. Redirects, HTTP, arbitrary paths and
cross-origin sources are rejected. The broker remains the sole refresh owner.

New jobs, explicit retries and resumed workers require the server's
`managed-downloads` capability and matching server identity. A missing capability
does not delete an already completed local file. Music also requires the protected
`/tracks/{trackId}/assets/{assetId}/download` permission/identity response, with
matching IDs and authoritative byte length, SHA-256 and strong ETag. Transfers
require an original-byte HEAD response matching that identity. Each 4 MiB range must return the exact requested Content-Range,
length and ETag. The file is synced before advancing its durable offset. On
restart, an uncommitted tail is truncated; a truncated partial restarts from zero.
The complete file must match the server SHA-256 before it is atomically renamed
and indexed. Playback
verifies length/digest and uses only the private own-app content provider. Explicit
logout or account replacement invalidates the broker's active scope; native
playback checks it on each read. The application stops playback and clears local
downloads on explicit sign-out/account switch.

The ETag itself is not assumed to be a content hash. The episode transport is
separately gated by the bearer-protected `/podcasts/episodes/{id}/identity` route.
It requires the server's authoritative SHA-256, byte length and matching strong
ETag before accepting podcast bytes. It never stores or fetches an upstream RSS
enclosure URL. Unsupported identity endpoints fail without a download fallback.

The UI exposes a quota, free/used storage, unmetered-Wi-Fi-only mode, retry, per-item
removal and clear-all. Work is split into bounded slices rather than an unbounded
foreground service. Android can defer constrained work; normal process death does
not turn a partial file into a completed item. User force-stop prevents background
work until the app is opened again. Active workers serialize access to each file,
and removal invalidates their generation before waiting for the writer to close.

`app/downloads.tsx` uses the existing singleton playback controller. There is no
second player. Long-term local playback does not require a current network access
token; it does require the same locally retained account identity. Confirmed grant
denial and explicit sign-out remove that identity. Uncertain refresh transport is
not permission to replay a possibly consumed rotating token.

`queue-journal.ts` observes the existing Android native playlist through this
module. It stores only scoped queue references (track/asset/episode/download IDs
and optional exact catalog duration in milliseconds with its duration kind),
position and rate/repeat/shuffle/skip settings. Native player events and five-second
checkpoints continue when JavaScript is suspended. A private no-backup AtomicFile
is flushed, atomically committed and its directory synced on a single writer.
Generation checks reject stale writes after replacement or explicit clear.
Neither headers, tokens, stream URLs, display metadata, a playing flag nor sleep deadlines
are persisted. The scope includes the local enrollment; replacement invalidates
the old journal. Restore resolves new sources and display metadata, remains paused
and cancels sleep. A local downloaded queue can restore without network access;
remote sources await a usable connection. A missing file leaves the journal for
retry rather than starting a partial queue. Root startup integration serializes
restore with user commands and clears the journal on explicit logout/switch.

The next source revision adds an optional spoken checkpoint to that same native
player observer. Its context contains only a binding UUID, progress entity,
playback-session UUID, captured server revision/epoch, exact ordered queue part
IDs and the real final part ID. Each changed native position/part receives a
monotonic sequence; repeated paused reads retain that sequence. Foreground reads
request a main-looper checkpoint before the serialized disk read. Recovery uses
an exact-position `seek` intent and never infers completion, reopening or a new
epoch. The listening journal imports/deduplicates that checkpoint using its
captured revision before contacting the server. Cold queue restore stays paused
and reattaches the binding with its prior sequence floor. Account replacement,
queue identity mismatch and a stale progress anchor cannot bind the old lane.
The local native scope also supplies preference identity without requiring a
successful network session restore.

The EOF correction bounds each native snapshot and spoken checkpoint by that
imported queue part's exact catalog duration. The observed M4B decoder position of 7,245,012 ms
therefore records 7,245,000 ms when that is the catalog endpoint. The same bounded
position feeds both journal records, preserving the progress binding, revision,
epoch and sequence rules; repeated decoder overshoot does not create progress.
Legacy references without duration remain readable. Cold restore resolves catalog
metadata again and bounds the seek to that current duration. Already pending
listening operations retain their original payload; their bounded server-receipt
compatibility is handled by the listening layer separately.
The EOF slice compiled and passed all 27 focused native module tests, including
the exact observed overshoot, distinct per-part endpoints, unchanged paused
checkpoint sequence, legacy duration-free references and malformed-duration
rejection. Seven focused queue JavaScript tests and typecheck also passed; the
combined application suite subsequently passed 137 TypeScript and five patch
tests. Runtime verification against the next signed artifact is a separate gate.

RSS duration is advisory. A subsequent fixture exposed a publisher estimate of
2,069 seconds for an enclosure decoding to about 2,088 seconds. RSS queue items
therefore carry `durationKind: 'estimate'` for display; that estimate is omitted
from the journal's authoritative duration bound. Native RSS checkpoints use the
actual player's positive decoded duration, or the existing one-year safety cap
while it is unknown. Direct RSS references discard legacy duration bounds even
if labelled exact. Legacy offline podcast references without an explicit kind
also discard their old bound; fresh imported-file resolution supplies exact
metadata before restore. Download playback derives the kind from stored resource
identity, so older RSS jobs need no database rewrite. Imported files retain the
exact EOF correction. This later source correction is not present in the frozen
version-6 APK; it needs a new native artifact and separate runtime acceptance.
The correction compiled and passed 30 native module tests with no failures or
skips. Its regressions cover the publisher/decoder mismatch, unknown decoder
duration, bounded native positions, legacy direct/offline references and old-job
duration-kind inference. Nine queue TypeScript tests and typecheck passed, and
the combined application run passed 143 TypeScript plus five patch tests.

This extension compiled and passed 20 focused native tests (including five new
checkpoint tests) and nine offline TypeScript tests. The added tests exercise
part transitions, cold sequence continuity, unchanged paused checkpoints, stale
anchors, wrong media kinds/queue IDs and strict credential-free serialization.
They do not establish real background/process-death or power-loss behavior; the
next artifact must be exercised on Android. Cold spoken restoration resolves
queue display metadata; reopening the collection restores its detailed chapter
metadata.

Validation on November 19/20, 2026: the expanded native module compiled; 15 focused
tests passed (7 protocol, 5 real loopback HTTPS/filesystem tests, 3 journal schema
tests). Eight TypeScript offline tests and typecheck passed. The HTTPS tests use
an ephemeral trusted localhost certificate, production OkHttp transport and byte
writer; hostname/chain validation remains enabled. They cover permission denial
before authorization, exact identity, resumed range bytes, digest mismatch,
changed validators, bounded 401 renewal and redirect rejection. They do not
instantiate Android WorkManager, Keystore, AtomicFile or the live Media3 observer.
The final native-session/control run also passed 13 playback-control and 13 broker
tests, including the local-header regression described below.
The separately frozen signed version-2 candidate predates this permission/hash
and queue-journal closure and the broker race correction. It is interim evidence,
not the final source artifact. Device acceptance remains separate. Required runtime
scenarios: complete original download; offline seek/play after process restart;
interrupted range resume; Wi-Fi loss/restoration; quota exhaustion; changed ETag;
401/403/redirect; logout during write/play; deletion of an active item; corruption
rejection; and episode authoritative-hash verification. A compiled APK does not
establish those outcomes.

The coordinator's candidate-2 cold offline trial retained the completed 19.7 MB
FLAC but failed playback with a native source error. Source investigation found
that the strict local DataSpec guard rejected Media3's internally generated
`Icy-MetaData: 1` header. [Media3 1.9.1 adds that header to progressive reads,
including local sources](https://github.com/androidx/media/blob/1.9.1/libraries/exoplayer/src/main/java/androidx/media3/exoplayer/source/ProgressiveMediaPeriod.java#L1161).
The native-session owner added a narrow allowlist for that internally generated
header and strips it before the local provider; caller-provided source headers
remain rejected. The focused native regression passes; the next artifact's cold
airplane-mode playback/seek remains required. Candidate 2
does not satisfy offline release acceptance.

Candidate 3 is now frozen at `out/cadence-standalone-candidate3.apk`, versionCode 3,
SHA-256 `c2c5a2f0b74eb58e39f4ab8e6df29e4c513e6f2a986c8cf6cdd25ec15409ed58`.
Its 58,118,374-byte universal APK contains ARM64/x86_64, the bounded ICY fix,
download permission/hash closure, native queue observer, SQLite catalog and final
account-switch UI correction. Private signing, APK v2/v3, bundled JavaScript,
non-debuggable/cleartext-disabled policy and non-exported/no-grant offline provider
were inspected successfully. The bundle SHA-256 is
`47bacc6672e4074381b58c9c7dda655e0183ead0388907e7a818dc102a41aa7c`.
Those are packaging results; the coordinator owns actual emulator acceptance.
The coordinator then reported cold airplane-mode playback advancing to 11.703 s
without a native source error. Queue restoration exposed a separate preference
scope bug: the reconstructed player stayed paused at zero when JavaScript lacked
a network-restored session identity. The next source uses the retained native
scope for preferences and listening persistence; it requires a new APK and the
same cold offline seek/restore acceptance before that defect is closed.
Candidate 2 and the earlier owner-installed baseline remain separate preserved
artifacts. No device install was performed by the packaging worker.

Candidate 4 is frozen at `out/cadence-standalone-candidate4.apk`, versionCode 4,
SHA-256 `bbb633a5a6511cfac28dcc36651a207ca4f5130380fd67132772e3a63a0cd68c`.
Its 58,139,038-byte universal release includes the native spoken checkpoint and
local-scope preference correction. The final listening conflict-race fix and
managed-downloads UI gate landed before bundling. The Metro source-map contents
were compared with the eight frozen startup/listening/preferences/queue files;
all matched (`out/candidate4-bundle-inputs.json`). The APK passed private signer,
v2/v3, release policy, bundled-JavaScript and native-interface marker inspection.
Its JavaScript bundle SHA-256 is
`cd6f00891afa4bf8f14a2c40c15913c461630e2ae5972ab8c90ff37cc97b2eab`.
Runtime acceptance remains separately recorded by the coordinator against this
exact artifact. Candidate 4 does not include the later fresh spoken-download
relationship flow described above. Its native bridge retains a spoken lane
explicitly attached while selecting spoken content; it does not invent a book
identity from an ordinary file.

Candidate 5 is frozen at `out/cadence-standalone-candidate5.apk`, versionCode 5,
SHA-256 `203795842323d5e5531ede9ddc5ae5db992ebb72c4892e6aff9b6a4ca7c41df0`.
Its 58,151,434-byte universal release adds the explicit spoken-download
relationship and root-owned playback-request flow. The fifteen selected Metro
source-map inputs match the final routing/listening/offline source
(`out/candidate5-bundle-inputs.json`). Private signing, APK v2/v3, ARM64/x86_64,
non-debuggable/system-trust-only networking, no fixture CA/development launcher,
bundled JavaScript and native provenance/journal/control markers passed packaged
artifact inspection. The JavaScript bundle SHA-256 is
`35ab69cbfff2508ef43eadbeb872077a22b0840e174c96343bac994a0d0da2bd`.
Release assembly completed successfully; the frozen APK, verification sidecars
and `out/candidate5-r8-mapping.txt` preserve its evidence. Candidate 4 remains
unchanged. These are build and packaging results. Isolated spoken-media runtime
acceptance runs separately in `com.cadence.mobile.dev.fixture`, preserving the
existing production and development enrollments; it is not inferred from this
release build or the native provenance unit tests.

Candidate 6 is frozen at `out/cadence-standalone-candidate6.apk`, versionCode 6,
SHA-256 `aafe80377637b02764bd9a4898084b99393f3f6b4fb42baf18e00176681451f6`.
Its 58,152,962-byte universal release includes the catalog-duration EOF bound,
JavaScript progress/bookmark bounds and bounded receipt compatibility. Eighteen
selected source-map inputs match the final source, including the position helper,
recorder and resume selection (`out/candidate6-bundle-inputs.json`). Recorded
native journal/provenance source hashes remained unchanged through the build.
The APK passed the same private signer, v2/v3, release network/debug policy,
both-ABI and native-interface inspections. Its JavaScript bundle SHA-256 is
`b0470f19a79b49ad8348e93d28d7114de95a6157d2a6a97c92dd7a1811485e56`.
Candidate 4 and 5 hashes remain unchanged. Packaging performed no device install;
the signed package's cold-launch/playback acceptance remains the coordinator's
separate check.

Candidate 7 is frozen at `out/cadence-standalone-candidate7.apk`, versionCode 7,
SHA-256 `f37cacc61d712b47268e51823a87be0d65f803db2411a7a09b94c8115d646bea`.
The 58,154,258-byte universal APK includes the RSS estimate/decoded-duration
correction. Twenty selected bundled source inputs match the frozen files, and
five recorded native input hashes remained unchanged through assembly. The
stable private signer, v2/v3 signatures, ARM64/x86_64, release networking/debug
policy and duration-kind/provenance/journal/control markers passed inspection.
Its JavaScript bundle SHA-256 is
`d87bd5f5ab4aec93cd64995847cd42e5e3d6d4a47a57048fc7f60e215200c965`.
The coordinator verified the separate RSS fixture committed 2,082,455 ms at
revision 8 beyond its 2,069,000 ms publisher estimate before authorizing this
build. Final signed-package cold launch remains separate from that fixture and
from packaging evidence. Prior APKs remain preserved; this worker performed no
install, upload or live-service change.

Journal acceptance additionally requires a queue seek/mode change, process kill,
cold launch with the same scoped queue paused at its last native checkpoint, and
an offline-only replay without network/Metro. Explicit logout must stop playback,
remove the journal and prevent queued writes from recreating it. Abrupt device
power-loss durability is a separate hardware check. The Android implementation
does not establish iOS offline or queue restoration.

References: [Android AtomicFile](https://developer.android.com/reference/android/util/AtomicFile),
[pinned JVM JSON test implementation](https://github.com/stleary/JSON-java/releases/tag/20240303),
and [OkHttp 4.12.0 test server source](https://github.com/square/okhttp/tree/parent-4.12.0/mockwebserver).
