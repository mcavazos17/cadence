# Task roster

## November 23 · Navigation v2

Mikey approved the five-board navigation review. Media work covers Music, Podcasts and Audiobooks. Catalog work covers search, detail, requests and imported music. Motion work covers transitions, native playback controls and appearance preferences. The coordinator owns adaptive navigation, signed packaging, and Android emulator acceptance. Build 22 passed TypeScript and 311 automated tests, retained the paired emulator session, and played a seven-song queue from the live library. A second rendering strategy did not improve warm Android frame timing. The private release, comparison and screen captures are recorded in the project handoff.

## November 22 Android build 17

The discovery work added typo-tolerant album, artist, song and audiobook searches while preserving the selected server edition. Podcast work moved subscriptions and recent episodes to the first tab and verified the publisher feed for the featured show. Metadata work added recording and audiobook facts and improved the artist image and biography. The coordinator compacted the navigation, tested the Cyberpunk layout, followed the featured feed in an isolated library, and verified a misspelled artist search in both phone and expanded emulator layouts.

## November 22 Quarry audio rollout

The coordinator published the fork and staged the checked production images. The audio worker handles album and audiobook downloads and verified imports. The Cadence adapter routes new requests while preserving existing provider assignments and device grants. Android validation requested and played two original albums and one chaptered audiobook on the emulator. On the final images, one request for *Juniper Signals* produced two playable tracks without manual intervention. The independent audiobook run played the selected second chapter. Server receipts are in `out/quarry-e2e`.


## November 20 Android build 9

Mobile architecture verified the eight publisher feeds and implemented the directory and subscription confirmation. Product design implemented and tested the multi-feed landing, independent library loads, and recent-episode previews. Server audit verified the current private and public capabilities and the service's pagination and subscription semantics. The coordinator implemented public search and signed-out discovery, tested custom feed addition against the isolated server, installed the signed upgrade on the emulator and verified private Drive delivery.

## November 20 Android build 8

| Owner | Delivered |
| --- | --- |
| Mobile architecture | Restored Home, Search, Library, Settings, media navigation, album grid, and Fold rail. Added shell interaction checks. |
| Product design | Implemented spoken shelves, book and episode details, bounded progress lookups, visible subscription and import flows. Fixed layout and effect replay after emulator review. |
| Server audit | Verified the public server still advertised music only. Wrote the private filename-based spoken importer and checked its plan, apply and SSH transport against fixtures. |
| Coordinator | Compared the initial handoff and approved boards against fresh emulator screenshots, integrated UI and session changes, tested M4B, RSS and imported playback, signed and verified the standalone APK, and checked the private Drive upload. |

## November 19 Android release and server update

| Owner | Work and verification |
| --- | --- |
| Coordinator | Verified receipt of the post-scan backup on the laptop, distributed the signed music APK, and integrated the library mirror, artwork cache, server catalog and subscription capabilities. |
| Mobile architecture | Built the signed standalone Android package, native download manager and playback journal. Packaging the offline playback fix for emulator acceptance. |
| Server audit | Validated native session renewal and local content access. Preparing media VM staging, verification and rollback. |
| Product design | Implemented and tested podcast retrieval and native playback controls, including chapter sleep and listener preferences. |
| Fold6 readiness | Owns emulator acceptance, listening and storage screens, session lifecycle and player integration. The owner separately confirmed streaming on the Fold6. |

## November 17 implementation milestone

Mikey approved Midnight Signal v1 and selected a media-VM container on November 17.
Active branches: `codex/native-playback-proof` (mobile) and
`codex/mobile-container-foundation` (server). Workers were actually resumed in
parallel with nonoverlapping code ownership. Root alone owns manifests, shared
contracts, generated configuration, integration, container packaging and the vault.
The playback worker was explicitly assigned native plugin generation/build fixes
and this documentation reconciliation; root now owns further runtime evidence in
`native-proof.md` and final validation.

| Agent | Implementation ownership | Current evidence / next step |
| --- | --- | --- |
| `/root` | Mobile session/bootstrap/shared config; container/smoke scripts; canonical records | Trusted TLS container smoke/restore and both protocol gates; clean install, TypeScript, 29 tests, Expo20/20; emulator and physical Fold6 enrollment/audio/seek/controls/revocation evidence. Owner confirmed locked/unfold playback. Coordinating read-only VM inspection; no deployment. |
| `/root/server_audit` | Server Mobile subsystem, Startup integration, Mobile tests and canonical API | Additive native listener, rotating device credentials, active-response revoke and Linux directory commit implemented. Release/protocol and focused TLS/auth/art/durability checks are recorded in the server API document; physical/WAN and live deployment remain separate. |
| `/root/mobile_architecture` | Playback controller/driver, pinned patch/source guards and native build plugins; independent server review | Corrected x86_64 and ARM64 APKs built with DEX/policy verification. Fixed precompiled-audio bypass and repeated media-session activation; 14 controller/lifecycle tests plus three patch tests pass. Artifacts handed to root. |
| `/root/product_design` | Native UI; independent integration/visual review | Proof shell and asynchronous recovery notice implemented. Credential/lifecycle races reproduced and fixes reviewed. Actual folded/unfolded screenshots exposed pane allocation defect; fix passed two layout tests and physical visual review. Full accessibility/state/iOS matrix remains open. |

Runtime work is authorized on isolated fixtures. No live VM/DNS/proxy deployment,
charges, or public exposure is authorized by this milestone. iOS playback remains
explicitly blocked pending safe native auth/redirect handling and Mac/signing.
The bounded physical Fold6 proof is not background-expiry, interruption,
durable-resume, gapless or long-form/offline acceptance. Required release scope
still includes imported podcasts and RSS, books and managed offline downloads.

## Historical audit/design assignments

The rows below describe the earlier, completed preapproval phase. Three workers
actually spawned concurrently using collaboration tools. At that time ownership
was limited to documentation/prototypes and no production code or shared
dependency manifests were edited.

| Agent identifier | Ownership | Status | Result / blocker |
| --- | --- | --- | --- |
| `/root` | Integration, infrastructure, index/brief/roster, instructions, canonical Obsidian | Completed; owner later approved Midnight Signal v1 | Reconciled evidence, selected RSS/offline/personal scope, inspected visuals and recorded limits |
| `/root/server_audit` | server `docs/mobile-audit/server-capabilities.md`, later `deployment-readiness.md` | Completed | 25 capability rows; 91 capability and 46 deployment references checked; independent architecture review |
| `/root/mobile_architecture` | mobile `docs/mobile-architecture.md`, `docs/native-validation.md` | Completed | Official stable SDK/engine/source research, environment inventory, validation plan and independent design review |
| `/root/product_design` | mobile `design/review-v1/**` | Completed | Two directions, 16 rendered boards, optional HTML prototype, tokens/motion/accessibility guidance and source/output manifest |

Each task specified objective, context, owned files, deliverable, acceptance,
dependencies and prohibitions. Preapproval restrictions barred scaffolding and
server changes. Approval superseded those restrictions only for the assigned
implementation; live infrastructure and worker vault writes remain excluded.
Shared configuration, lockfiles and contracts retained one coordinator owner.

Follow-up delegation was actually used: server worker evaluated tower deployment
after the owner's clarification and independently checked architecture against
published sources; architecture worker revised scope and reviewed prototype source
and rendered boards; design worker corrected findings and rendered static vector
documents when browser preview failed. All authors reported owned files/checks
and remaining gates. Coordinator updated canonical notes, not workers.

Current open gates are listed in [native-proof.md](native-proof.md),
[ui-proof.md](ui-proof.md) and the [container preparation package](../../cadence-server/deploy/docker/MEDIA_VM.md).
Visual approval and the Android emulator toolchain are resolved. Native physical
acceptance, iOS, remaining selected media/offline features and separately approved
live/public deployment are not complete. Local isolated fixtures are distinct
from a deployed Cadence service in the media VM.
