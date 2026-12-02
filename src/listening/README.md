# Listening progress journal

`await getListeningJournal()` returns the journal for the current direct HTTPS origin,
server, library, principal and enrolled device session. The journal contains only
entity/part identifiers, revisions, positions and pending operations. It contains
no bearer or refresh credential. An account/session change fences every pending
request and disk acknowledgment; an older journal is never silently adopted by
a replacement enrollment. On Android the authoritative identity comes from the
existing native broker's retained, credential-free scope, even when the server
is unreachable at cold launch. Scope is checked asynchronously before and after
storage acknowledgments. This does not mark the JS session connected: server
GET/POST operations require a connected session with that exact identity.

The UI calls `load(entity)` for its durable local snapshot, `refresh(entity)` to
read server state, and `bindNative(entity, partIds, lastPartId, startIntent)` when beginning a new playback
session. Remote playback can reserve the journal operation while Android prepares the queue. The write awaits
that queue and its initial seek. Starting writes the playback session, first position and native queue binding
in one durable commit, then compares the binding with the selected native queue before issuing Play.
An unchanged server position avoids an additional secure-storage write. A checkpoint calls `record(entity, intent)` first, then `flush(entity)`.
Recording commits locally before any POST; flushing marks an operation as
possibly sent before submitting it. The HTTP request runs outside the serialized
disk-write lock so later checkpoints can still be saved while offline or slow.
Only an unsent forward checkpoint for the same part and playback session can be
coalesced. A possibly sent operation is immutable and retries with the same
operation ID and payload after a lost response or process restart.

Each write carries the server revision and epoch it was based on. Reading a newer
revision leaves queued requests intact. After a definite progress conflict, the
journal compares the part, playback epoch, completion state and displayed second.
Equivalent places accept the server checkpoint silently. A different position
stays available in the player's **Saved places** sheet while the active session
continues. The journal records that alternate and its replacement operations in
one durable write. Replacements have new receipt identities and preserve queued
seeks, restarts and completions in order. Each flush handles at most two
conflicts before leaving the next retry to a later checkpoint.

If the server has finished or restarted the title while an older player was
offline, ordinary checkpoints from that lane keep its place locally. A new
explicit play resumes that place against the latest server state. No passive
checkpoint reopens the completed book. The journal keeps up to 32 alternate
positions per title on this device. Switching to an alternate also saves the
current position. Existing journals with a pending manual review migrate on
first read, even offline.

The adapter uses the existing Expo SecureStore module with a separate service
name and device-only accessibility. The Android implementation's acknowledged
encrypted preference commit was inspected. Journals are bounded to 128 pending
operations and 96 KiB per entity; a full or corrupt journal fails visibly without
silently dropping older operations. Persistence failures do not publish an
unacknowledged state as saved. Runtime acceptance of this adapter, including
process restart with pending state, remains part of the final APK verification.

## Native checkpoint recovery

The existing Android queue journal observes the same `AudioPlaylist`/Media3
player on events and every five seconds. A spoken binding adds only entity/part
IDs, the real last part ID, a binding/playback lane ID, the captured revision and
epoch, sequence and exact relative position. The native journal contains no
titles, URLs, headers or credentials. Native scope and exact queue IDs/media
kind are checked before capture and read. No second player or JS background
timer is introduced.

`bindNative` commits that association before playback starts. Native recovery
imports a checkpoint as an exact-position `seek`; it never infers completion,
restart or reopen. `importNativeCheckpoint` atomically commits the new pending
operation and imported sequence before HTTP. Repeated reads and process restart
cannot duplicate the same checkpoint, and an older binding/lane cannot override
an explicit new playback or completion. Previously attempted writes remain
unchanged. A pure server GET never advances the native lane's revision; another
device's newer point is reconciled only after the server rejects the old write.
Selection suspends the previous recorder/context before fetching the new point.

Startup calls `progress.recover(owns)` **before** `restoreQueueJournal(owns)` can
replace its file, then `progress.reattach(recovered, owns)` after successful queue
restoration. It restores paused with sleep off, retains the same listening lane,
and reconnects the recorder to resolved queue metadata. Foreground AppState
recovery follows the same import/reattach path and preserves already loaded
chapter metadata. Validated book details also persist by server, library, principal,
device and book ID. Cold and downloaded playback recover embedded chapters,
author, narrator and full-book offsets for the exact asset. Only the selected
downloaded part is playable from that offline queue. Older linked downloads can
fill missing metadata when connected. The stored real last-part ID keeps
a bounded queue window from being mistaken for the end of a complete book.

Fresh spoken starts from Downloads now return to the main route with only an
opaque download ID and a fresh request ID. The request waits for initialization,
is consumed once and is canceled if the account command generation changes. The
native scoped resolver supplies metadata, media and optional spoken provenance;
route parameters cannot supply an entity, position, source URL or credential.
Music keeps its existing direct playback path.

New book downloads retain the validated collection ID and real final-part ID.
Imported spoken playback uses the exact asset ID instead of the catalog's logical
track ID. Legacy RSS/imported podcast entries can derive their one-part identity
from the exact source; an older book can use a matching account-scoped native
checkpoint association. Without that evidence the book still plays and visibly
states that its listening position is not linked. Opening the known book while
connected and choosing Download again backfills missing provenance without
redownloading the completed file. Conflicting known provenance is rejected.

`prepareOffline` loads the local journal without a remote GET, resumes a matching
saved part, and binds the same native player. Choosing a different downloaded part
starts that selected part at zero with a visible notice. Selecting an alternate
in an unavailable part preserves playback and displays how to open that part
online or download it. A single non-final downloaded
part cannot mark the whole book complete.

The checkpoint interval bounds ordinary process-loss exposure to roughly five
seconds plus storage scheduling. Disk failures, force-stop behavior and actual
suspension remain device acceptance, not guarantees established by unit tests.
The earlier candidate 3 APK did not contain this bridge; a newly bundled native
APK is required. iOS native progress recovery remains a separate platform gate.

Verified locally November 19: the combined suite passed 129 TypeScript tests,
five audio patch tests and TypeScript checking after the offline entry point
landed. Focused tests execute the actual route and progress-hook callbacks with
synthetic platform adapters, covering once-only cold route requests, delayed
resolution/logout, deleted files, exact asset provenance, unlinked-book notices,
true final-part gating and another-part conflict choices. Journal tests cover
lost-response replay, persistence before HTTP, account replacement, stale lanes,
explicit conflict/completion and GET-rebase prevention. The native worker
separately compiled the Android module and reported 24 tests passing, including
checkpoint sequence, cold sequence floors, exact queue binding and provenance
validation. These checks do not establish actual JS suspension, process-kill,
network transition or audible playback acceptance. Candidate 4 remains immutable
and predates the fresh offline spoken entry point; the next compiled artifact
needs isolated device acceptance before that path is called verified.

## Decoder EOF normalization

The isolated M4B fixture reported 7,245,012 ms at EOF for a catalog duration of
7,245,000 ms. New recorder checkpoints, activation positions, bookmark positions
and explicit completion writes are bounded to the current part's catalog
duration when supplied. The decoder's reported duration is not substituted for
that metadata. Reaching that bound still does not imply completion.

Existing possibly-sent operations keep their original payload and operation ID.
The server's reviewed compatibility rule may normalize a positive EOF overshoot
of at most 250 ms. The client accepts only that bounded downward position change;
revision, epoch, part and completion must still match the original operation.
The lost-acknowledgment regression replays the original 7,245,012 ms request,
accepts its 7,245,000 ms receipt, removes the head and sends the later queued seek.
Forward changes, larger shifts and changed operation semantics remain errors.
Resume selection applies the same narrow allowance without rewriting the pending
operation; a larger out-of-range saved position still requires recovery.

The native queue reference also retains an optional validated catalog duration.
Capture uses one bounded per-index position for both the saved queue and spoken
checkpoint, and cold restoration bounds its seek using freshly resolved catalog
metadata. Legacy references without a duration remain readable. The coordinated
client EOF check passed 137 TypeScript tests, five patch tests and TypeScript
checking; the isolated Android fixture still needs to exercise the rebuilt code.

## RSS duration estimates

Publisher RSS durations are advisory. The real enclosure fixture declared 2069
seconds and decoded to roughly 2088 seconds. RSS queue items retain that estimate
for display with `durationKind: 'estimate'`; it is never a limit for progress,
bookmark creation, completion, seek or resume. Until the decoder supplies a
positive duration, playback uses the existing one-year global position bound.
After decoding, the native duration bounds RSS playback/checkpoints. Imported
asset durations retain their exact catalog bounds and EOF normalization.

Native download playback derives duration semantics from its stored resource
kind, including jobs created before the new field. Direct RSS queue references
discard old publisher bounds; old offline podcast references without explicit
exact semantics also discard the bound conservatively. Fresh source resolution
restores exact semantics for imported podcast files. No media payload or original
pending request is rewritten.

The coordinated RSS change passed 143 TypeScript tests, five patch tests,
TypeScript checking and 30 native offline/journal tests after Android compilation
(no failures or skips). Focused cases cover a 2080-second saved position beyond the
2069-second estimate, actual 2088-second bounds, bookmarks, explicit completion,
cold restoration, legacy download metadata and unchanged imported-file bounds.
Version 6 remains unchanged; this source requires a newly compiled artifact for
the native behavior. Publisher and physical-device acceptance remain separate
from these deterministic checks.
