# Music, spoken collections and downloads integration

Updated 2026-11-19. This records the working-tree client separately from the
frozen standalone baseline APK. It is not full-v1 or physical-device acceptance.

## Behavior

- Songs search sends the literal title/artist/album query to the server. Albums,
  artists, artist albums and associated tracks use their own server collections.
  Selecting a query or collection clears its old cursor and invalidates delayed
  responses. Page failures retain rows and allow retry; duplicate page requests
  and repeated cursors cannot produce an endless traversal.
- Music queues contain up to 100 items from the selected result window. They
  are not a persistent, automatically replenished full-library queue.
- Books and imported podcasts appear only with `spoken-collections`; RSS feeds
  appear only with `podcast-rss`. Imported parts retain exact asset identity.
  Chapter offsets are relative to that part, not a whole-book offset. Selecting
  a book part queues up to 100 remaining parts in server order. RSS playback
  uses the protected episode stream, never an enclosure URL from metadata.
- Downloads are reachable from the library navigation and connection/restoring
  screens. A Download action appears on songs only when the native module is
  present. Native storage and transfer state remain owned by `src/offline`.
- Explicit logout/account replacement stops playback, awaits download removal,
  then revokes the session. Failed removal keeps sign-out retryable. Network or
  uncertain renewal errors do not trigger file removal or automatic logout.
  Confirmed authorization/identity errors use the session's credential cleanup.
- Pairing copy directs the personal-release owner to the PC PowerShell pairing
  command and describes the five-minute code. No owner key enters the app.

## Verification

The working-tree music UI ran against the deployed server in the Android
emulator: 683 songs; a `Bonita` query returned nine matches; 36 artists;
A Tribe Called Quest exposed 167 songs and 15 albums; its first album detail
displayed four tracks. Phone and expanded-layout screenshots were inspected.
No exact scroll rank or complete UI traversal was inferred.

The frozen standalone baseline APK, SHA-256
`fbc26ca430b2fa9aa82bcedb016bd385de907bc76a7732d6e813f73042a5f3fc`,
was tested separately with Metro stopped and no ADB reverse mapping:

- Cold launch, editable HTTPS prefill, release copy and fresh device enrollment.
- Real FLAC playback (`1nce Again (Radio Version)`), native pause, seek/resume,
  background playback at 119.013 seconds, and next-track metadata/index change.
- Force-stop and cold relaunch restored the session and live catalog without
  another code; fresh playback advanced to 11.854 seconds with no native error.
- A bounded 500-line current-process check found no relevant fatal/playback
  exceptions. The app was left enrolled and paused at 13.264 seconds.

The emulator is headless and muted. These observations establish neither
audible output nor Fold6, iOS, WAN-transition, M4A-specific, prolonged renewal,
spoken-media or offline-transfer acceptance. The baseline APK does not contain
the new browsing/spoken/download UI. Spoken features were hidden on the old
live server because it did not advertise their capabilities.

Current checks passed: TypeScript; 49 app tests; four native patch checks;
three separately invoked offline-model tests. Focused cases cover stale query
and account responses, cursor/offset separation, exact assets, chapter offsets,
RSS stream routing, logout removal ordering and network-error retention.
Runtime evidence is under the ignored `out/real-library-20261119` directory;
no credentials are included in this document.

Next: build the integrated native app, exercise the new capability-gated screens
with actual collections, verify download/offline/storage behavior, and complete
the remaining approved-v1 platform and physical acceptance gates.

## November 19 late-session integration checkpoint

The working source now adds capability-gated favorites, playlists (including
duplicate entry identities and explicit reorder), recently played, exact spoken
downloads, RSS subscriptions, bookmarks and listening resume/conflict controls.
Music history records actual playback advance once per activation. Spoken
checkpoints persist locally before sync; completion is an explicit action.
Bookmarks use revision checks and expose add, rename, remove and return-to-passage.
Player options expose speed, configured skips, repeat/shuffle and sleep timers.
Protected artwork and the SQLite catalog mirror were integrated by their owners.

Startup queue recovery resolves fresh sources, keeps playback paused, fences
account/user changes and cancels the previous sleep timer. Explicit logout and
account replacement clear the queue, playback preferences, downloads, artwork
and library cache before revoking credentials. A same-origin retry after a cold
offline restore preserves downloads; a deliberately different origin clears the
prior native scope even when JavaScript never reached a connected session.

TypeScript and 103 app tests plus five native patch tests passed before the final
account-retry adjustment. TypeScript and all ten screen-lifecycle tests then
passed, including the added cold-offline retry/replacement regression. These are
code-level checks, not runtime acceptance of the new screens.

Candidate 2 (`dfc389f121668376378dce645619a36d9cd0ef71abef3d64e489dba69fffe318`)
was installed as an update over the standalone baseline, preserving enrollment.
With Metro stopped, native FLAC playback continued locked/background for over
16 minutes. A subsequent OS next opened a fresh track; a seek beyond its observed
buffer then progressed to 185.051 seconds without a native error. These are
observed playback results after the access lifetime, not an inspection of tokens.

Candidate 2 downloaded and verified a 19.7 MB FLAC, retained it and a 1 GB storage
setting across force-stop, and exposed Downloads after a cold airplane-mode
launch. Offline playback failed with native `Source error`; the bounded cause
was `Cadence native session unavailable`. The native owner identified the ICY
header path and prepared a correction for candidate 3. Offline acceptance remains
failed until the corrected artifact passes this same test. Emulator networking
was restored and verified: airplane off, Wi-Fi on, mobile data on. The retained
download and enrollment are available for the retest; no physical phone was used.

Remaining limits include suspended-JavaScript listening checkpoints, restored
spoken queue reattachment to its collection progress context, runtime acceptance
of newly enabled spoken/saved-library screens, iOS and physical/network transitions.
The emulator is muted; no audible-output claim is made.

### Candidate 3 emulator acceptance

The exact candidate 3 APK, SHA-256
`c2c5a2f0b74eb58e39f4ab8e6df29e4c513e6f2a986c8cf6cdd25ec15409ed58`,
updated the enrolled emulator without Metro. A cold airplane-mode launch reported
network unreachable; the retained FLAC then advanced to 11.703 seconds without
a native error. This closes the candidate 2 local-source failure for that artifact.

Online queue recovery restored paused at the displayed 2:13 after a recorded
133.273-second pause. The Android media-session position field remained stale
until the next playback transition; the player UI verified the restored position.
Cold offline queue recovery remained partial: it reconstructed the paused item
but preference persistence lacked the disconnected account identity and prevented
the saved seek. A separate library Retry path was corrected in source to restore
the remembered session before fetching catalog data, preserving downloads and
avoiding mistaken logout after a transient network failure. Ten lifecycle tests
and TypeScript passed after that correction.

With emulator Wi-Fi disabled and virtual data enabled, a fresh streamed track
advanced from 8.941 to 29.958 seconds while locked/background. Android's explicit
media-session dispatcher changed track and metadata, paused, then resumed to
18.633 seconds. Injected key events were inconclusive; the explicit dispatcher
supplies the OS-control evidence. This is not a real carrier-network test.

Compact and expanded screenshots were inspected. Controls expose accessible
names and disabled states; TalkBack was not exercised. The expanded Downloads
label wrapped inside the word, so its rail padding was corrected in source.
The player source copy was simplified to avoid describing offline audio as a
live server source. Those corrections need the next APK visual check.

The original 19.7 MB download, 1 GB storage limit and Wi-Fi-only preference
survived updates and cold launches. The sole download and enrollment were retained
for the next offline queue test; removal and sign-out are intentionally last.
Networking and emulator size were restored. Detailed sanitized results are in
`out/real-library-20261119/candidate3-results.json` (ignored local evidence).

### Candidate 4 offline recovery and cleanup

Candidate 4, SHA-256
`bbb633a5a6511cfac28dcc36651a207ca4f5130380fd67132772e3a63a0cd68c`,
was installed as an update on `emulator-5554`. With airplane mode enabled and
both radios disabled, a downloaded FLAC played, sought and paused at 108.941
seconds. Network probing returned `Network is unreachable`. Force-stop and a
426 ms cold launch restored the queue paused at the displayed 1:48 without the
prior queue-recovery error. The app Play control resumed local playback; a later
OS pause captured 123.315 seconds with no native error. This closes the candidate
3 offline queue-restoration failure for this artifact and tested file.

An earlier `cmd media_session dispatch play` immediately following cold recovery
did not produce measurable progression: the subsequent paused sample was 108.949
seconds. The UI showed the restored paused queue before the command. No separate
media-session dump or notification inspection was taken immediately before it;
a correct paused session and metadata existed in the later dump. This observation
remains unexplained and is not counted as successful cold OS resume. The later
app Play and OS pause measurements are separate positive observations.

Removing the download while offline changed saved storage from 19.7 MB to zero,
removed its row and stopped the active local queue. After network restoration,
retrying the remembered origin restored the 683-song catalog without a new code.
Explicit sign-out then survived force-stop and a 423 ms cold launch: the app
returned to the connection form, no queue returned, Android listed no media
session, and Downloads contained zero items. Because the sole file had already
been removed, bulk deletion during logout was not independently exercised with
remaining files. The device storage policy (1 GB and Wi-Fi-only) remained.

The emulator is now signed out, with airplane mode off, Wi-Fi/data on, and its
original 1080×2400 size restored. A new emulator approval code is needed for
further authenticated tests. No Fold6 interaction occurred. Full sanitized
results are in `out/real-library-20261119/candidate4-results.json`.

### November 19–20 isolated spoken-media acceptance

The separate `com.cadence.mobile.dev.fixture` package used the owned local
container, synthetic books/imported audio and NASA's public Curious Universe
feed. Production trust and existing phone/dev sessions were unchanged. The
fixture APK used scoped localhost development trust; generated production
configuration was restored after building. These tests used Metro JavaScript,
not an assertion that the later signed APK received all the same runtime tests.

The two-hour M4B decoded, exposed chapters at 0, 1:00:00 and 2:00:00, and sought
past two hours. Bookmark add, rename, jump, persistence across process death and
removal worked. Rate 1.25× and the configured 30-second backward skip were
observed. Cold recovery restored the paused 2:00:15 position. A separate chapter
timer test paused at 15.006 seconds in a 45-second first part while locked and
backgrounded, with a second part queued. This distinguishes timer behavior from
natural end of file. Explicit completion/reopen was corroborated by fixture
receipts: revision 11 completed, revision 12 reopened at zero with epoch 1.

Decoder end jitter exposed a progress-write failure: the old native fixture
reported 7,245,013 ms for a 7,245,000 ms book. After the server and JS corrections,
revision 13 acknowledged the canonical duration, revision 14 committed the
queued rewind to 7,215,013 ms and revision 15 committed its advance. A separate
same-display-time conflict required the explicit Use server position choice;
automatic conflict resolution is not claimed.

Imported podcast playback advanced to 3.211 seconds without a native error.
The long book, imported episode and real RSS episode downloaded successfully.
With the fixture server reverse removed, the M4B played from its saved position;
RSS local playback and a cold queue recovery also worked, then advanced to
8.442 seconds. Metro remained available for the isolated development bundle.

The real RSS episode revealed another boundary: its feed advertises 34:29,
while the decoder reports 34:48. Corrected RSS progress handling committed
2,082,455 ms (revision 8), beyond the feed estimate. Fresh Play or resume episode
restored 2,082,458 ms, then playback naturally reached the decoder endpoint
without error. Feed duration is an estimate, not a playback/progress cutoff.

Sanitized evidence is in `out/spoken-fixture-results.json` and associated
`fixture-*.xml/json` files. The owned Metro processes and 5444/8081 reverses were
removed; fixture data remains for isolated follow-up. Emulator networking is
normal and size is 1080×2400. No audible, real-carrier, Bluetooth, physical-device
or iOS acceptance is implied.

### Final signed version 7 cold launch

The signed APK (58,154,258 bytes), SHA-256
`f37cacc61d712b47268e51823a87be0d65f803db2411a7a09b94c8115d646bea`,
updated the signed-out production package successfully. With no Metro listener
and no emulator port reverses, Android reported a cold launch in 1,085 ms.
Version code 7 displayed the connection form with the editable production HTTPS
address, no restored queue and no Android media session. No enrollment occurred;
production remains signed out. Evidence: `out/candidate7-cold-start.json` and
`out/candidate7-final-signed-out.xml`. This verifies standalone installation and
startup; authenticated playback acceptance above belongs to its stated artifacts.

## November 20 — listening review and Android build 8

The original handoff and approved Midnight Signal gallery call for distinct music, book and podcast journeys. The live phone experience opened the music release. The server advertised music, HTTP byte ranges and device sessions only. The fuller emulator build initially had three text tabs above a song list, generic music icons for books and shows and no Home or Search destination.

| Journey | Build 8 result | Open |
| --- | --- | --- |
| Enter and browse | Home, Search, Library and Settings with stable media entry points and a persistent player on expanded displays. An older server can be checked again without re-pairing. | Search currently covers music. |
| Audiobooks | Title and author shelves, progress filters, embedded chapter selection, configurable skips, protected artwork for exact imported assets when available and saved positions. | Actual owner-selected book still needs import on the upgraded media VM. Queues hold 100 parts per selection. |
| Podcasts | Subscriptions and imported shows, feed-address entry, episode details, ordering, resume, downloads and playback. | Live RSS and imported playback require server rollout. Podcast RSS cover images are represented by local title art. |
| Queue | Select a queue item on compact or unfolded Android. The native player validates the item's identity before switching. | Queue reordering and removal are outstanding. |
| Appearance and access | Fresh compact light and expanded dark emulator captures; compact Home shortcuts accessible at 130% system text. Tests exercise library navigation on a music-only server. | Physical Fold6 screen-reader, resize and interruption checks for build 8 remain open. |

**Android acceptance.** The separate, enrolled emulator fixture resumed a two-hour M4B at 2h00m15s. Android reported PLAYING for an RSS episode at 12m36s following an explicit seek, and for the file-backed imported episode. The folded-size shelf displayed books and saved positions and the unfolded library and player appeared together. The final signed production APK installed over the older signed release and cold-launched in 994 ms with Metro stopped and no ADB port reversals. The production emulator remained signed out. The functional playback checks used the fixture build; no second Fold6 enrollment took place.

**Delivery.** [Private Google Drive APK](https://drive.google.com/file/d/1IZwFSew1iem_PJpeauxhvNwHxulBBE4t/view?usp=drivesdk), 58,208,406 bytes. SHA-256 `c8e5851037137c2731bdc9fe4a7509e149c63f3780a570dc2239337220902d93`. Version code 8, existing release signer, v2/v3 verified, arm64 and x86-64. Typecheck, 162 app tests, five patch tests and release-bundle source verification passed. Local screenshots, the release verification log and playback observations are under `out/fold6-review`. Emulator size, font and theme were restored and the dedicated test fixture was stopped.

**Live use.** Complete the authenticated media VM rollout and verify advertised capabilities before testing with the owner account. Imported files must be available in a scanned root and registered under their book or show. See the [private import workflow](../../cadence-server/docs/mobile-audit/spoken-import.md). Feed subscription becomes available in the app when enabled by the upgraded server. No feeds or files were added to the owner library during this review.

## Android build 10

The signed standalone APK upgraded the existing release on the Android emulator. Package identity and the existing release signer were verified. It cold-launched in 1,335 ms with Metro stopped and both test port reversals removed. The signed app opened the offline starter directory with eight publisher covers. All 56 checked bundle inputs matched the final sources. The emulator kept the native player visible on the expanded library layout. System Reduce Motion disables navigation transitions and button scaling.

The enrolled emulator fixture exercised Search, a single synthetic provider submission, deduplication, status recovery across a server and app restart, and explicit playback of the imported original through EOF. Real Lidarr 3.1.6.5079 locally found *In Rainbows* with the expected artist and album identifiers. No tracker or download client was configured on that disposable instance. The exact [fixture evidence](../src/music-requests/README.md) and [public metadata fallback](../src/metadata/README.md) are recorded separately.

Build 10 uses the existing pairing. Live acquisition requires the enabled server adapter, the private provider and a request grant for the enrolled device. Frame timings observed on the emulator included missed frames during navigation. Fold6 motion and physical cellular playback of this specific release remain unmeasured.
