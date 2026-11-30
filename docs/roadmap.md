# Implementation roadmap — proposed, 2026-11-17

Current stage: milestone 0 approved (Midnight Signal v1); milestone 1 in progress
with independent UI and container work. The secure server foundation and local
container/restore checks are implemented. Live capacity/configuration and physical
Android/iOS acceptance remain open. See [native proof](native-proof.md).

This is a dependency plan, not an implementation or test result. Design approval
comes first. Independent backend/playback/UI work proceeds concurrently with
nonoverlapping ownership; one coordinator owns manifests and common interfaces.

| Milestone | Work | Acceptance before dependent work |
| --- | --- | --- |
| 0 · Approve design | Review audit, deployment readiness, both themes/directions, selected RSS/offline scope and explicit deferrals | Owner approves exact artifact/version or requests revision |
| 1 · Secure native playback proof | Minimal additive native enrollment/session + closed local ingress, Expo dev-client, authenticated queue/seek/background/reconnect; reproduce/fix selected engine header issue | Native Android and iOS result recorded separately; no owner-key shortcut; long-file/auth renewal/OS controls/native timer/journal proven before dependent features |
| 2 · Media and persistence | Typed books/parts/chapters/M4B, podcast shows/episodes, playlists/favorites/history, CAS+epoch progress/bookmarks, stable sync/search | Synthetic rescan/ordering/conflict/isolation/migration tests; preserve old routes/IDs/protocol; backend gates once applicable |
| 3 · Approved mobile UX | Tokens/themes/navigation, persisted shell/player, all details/library/search, recovery/Fold6/accessibility | Real API integration and comparison with approved visuals; no mock production endpoint/data |
| 4 · RSS and offline | Safe server feed/enclosure jobs, dedupe/refresh/failures; safe Linux storage path; phone intentional downloads/resume/Wi-Fi/quota/removal | SSRF/rebinding/size/decompression boundaries; restart in airplane mode; exact media validator and progress-conflict cases |
| 5 · Deployable server | Repair package inputs, reproducible Linux image, bounded non-root runtime, private ingress, persistent state, classified backups/restore/rollback | Local container and safe-write tests; capacity/storage topology inspected; exact deployment diff reviewed before live/public action |
| 6 · Personal delivery | Release-like APK, chosen iOS build/signing route, native performance and sustained playback | Actual device/build/network/library count and artifact hashes; no store publication or paid service inferred |

Initial proof uses synthetic original music and long spoken media, ephemeral
listener credentials and owned services. Real media/endpoint acceptance follows
only after deployment is prepared and authorized. If macOS/iOS access is blocked,
continue independent Android/backend/UI work and retain an explicit iOS gate.

Before any live migration, back up and verify the matching generation. Older
binary + new schema is not a rollback strategy. Preserve existing Jellyfin,
dashboard, private administration and owner recovery. Native performance targets
and full consequential test scenarios live in [native-validation.md](native-validation.md).
