# Cadence mobile design review v1

Date: 2026-11-17. Status: **proposed, awaiting explicit approval**. This is an isolated HTML/CSS/JavaScript design prototype, not an Expo scaffold or native app. Every title, cover, date, progress position, download size and listening item is sample content. No live requests or audio playback occur.

## Review the artifact

Open `index.html`, or run the dependency-free `node serve.cjs` static helper from this folder (loopback port 8766). The preview uses only local files; there are no CDN fonts, remote scripts, analytics or external artwork requests.

- **Core listening**: Home, Library, Music Now Playing, Audiobook Now Playing. Switch direction and theme for all 16 required variants.
- **Browse & details**: Search/results, Album, Podcast show, Audiobook details.
- **Connect & manage**: Server connection, Podcast episode, Queue, Settings.
- **More listening flows**: Playlist, Downloads (v1), RSS subscription (v1), progress conflict.
- **Recovery states**: loading, empty library, disconnected, expired/revoked device approval.
- **Fold6 layouts**: compact library beside expanded library/player composition.
- **Try prototype**: all screens including device approval; illustrative interaction code for navigation, tabs, appearance, sample search filtering, play/pause state, seek, queue movement, speed, sleep, bookmark feedback and dialogs. Browser execution remains unverified.

Durable review ID: **cadence-mobile-review-v1**. Approval must identify this version and a direction, plus revisions. Nothing in this document records approval. Static boards under `rendered-mockups/` are direct SVG-to-PNG document graphics, not browser screenshots; no native behavior is verified. [GALLERY.md](GALLERY.md) contains every board.

## Recommendation and tradeoffs

**Midnight Signal is recommended.** It develops the historical near-black navy/cyan direction into an equally considered light theme. Familiar labeled Home/Search/Library/Settings navigation, dense readable collection views and restrained surfaces are well suited to a 30,000-track target. Artwork carries the atmosphere; cyan identifies action and selection. It has the closest continuity with the historical approved Cadence references.

**Studio is the alternate.** Warm paper/charcoal with copper actions, editorial serif headings and smaller corner radii give albums and books a more intimate feeling. It remains the same information architecture, making the choice primarily identity and reading rhythm. Its serif display needs more care at large text sizes and long translated titles; it has less continuity with the cyan identity. System sans remains on labels, body copy and controls.

These directions intentionally preserve shared navigation and semantics. They differ in material warmth, heading voice, corner treatment and action color; selecting Studio does not alter the product scope. Historical Studio Pulse and Midnight Signal boards were inspected as inputs, not treated as approval for this new app.

## Semantic color tokens

| Token | Signal dark | Signal light | Studio dark | Studio light |
| --- | --- | --- | --- | --- |
| Background | `#0D151D` | `#F7FAF9` | `#201E1B` | `#F7F2E9` |
| Surface | `#19242E` | `#E9F0EF` | `#2C2924` | `#EEE6D9` |
| Raised surface | `#21313C` | `#DCE9E6` | `#38332C` | `#E5D9C7` |
| Primary text | `#F3F6F7` | `#14272C` | `#F6F0E6` | `#302A24` |
| Secondary text | `#AEBCC7` | `#4F646B` | `#C2B8AA` | `#6D5B4A` |
| Action / active | `#5CE0D4` | `#006E66` | `#F5AA6C` | `#9A470D` |
| On action | `#082C2B` | `#FFFFFF` | `#322010` | `#FFF8ED` |
| Divider | `#30414D` | `#CEDCDB` | `#4D453A` | `#D7C9B6` |
| Error text | `#FFB4A5` | `#A23424` | `#FFB4A5` | `#A02C22` |

Production maps roles to native components and high-contrast variants. Theme preference is Light/Dark/System; changing it must not recreate playback or navigation. No artwork-dependent text colors. The original review mark is a geometry-only C with two pulse strokes; it is a proposal, not replacement approval for installed icons/signing identity.

## Type, spacing and components

- Native implementation: SF Pro text styles on iOS; Roboto/Material roles on Android. The browser uses local system sans to avoid external requests. Studio uses a serif only for display headings; production font selection/licensing remains a small implementation task after direction approval.
- Native roles: large title about 30–34, title 22–24, section 20, body 16–17, labels 13–14, secondary 12–13. All adapt to OS text scaling. Prototype contact sheets compress some metadata to 11–12; those are visual-review dimensions, not final accessibility acceptance.
- Spacing: 4/8/12/16/20/24/32. Compact outer margin 20; 12–16 between related objects; 24–32 between sections. Core screens avoid nested decorative cards.
- Content cards use artwork aspect ratios; media rows have a title, secondary identity/status and one trailing affordance. Icons have one stroke system; production uses platform-equivalent SF Symbols/Material icons with the same meaning.
- Signal surface radius 13; Studio 8; artwork 8–12. Primary action and selected chip are the strongest color. Settings are grouped rows with descriptions, not unexplained icons.
- Production targets 48dp Android / 44pt iOS hit areas, including enlarged invisible padding for compact visual buttons. Text does not rely on color alone. VoiceOver/TalkBack names expose item, artist/author, position and action. Seek supports accessible increments and chapter selection. Prototype dialogs trap keyboard Tab and restore focus on explicit Close/Escape. Full native screen-reader focus isolation and return-path testing remain acceptance requirements.

## Navigation and media behavior

Home combines local-library shelves with continue listening, not invented recommendation services. Library has first-class Music/Podcasts/Audiobooks segments. Music has Albums/Artists/Songs/Playlists; spoken media has progress/completion filters. Search is one entry, grouped by type and scoped to the authorized library. Settings stays directly reachable.

The mini-player sits above bottom navigation. Tap the body to expand; play/pause and next are separate accessible actions. The full player deliberately has **no duplicate mini-player or tab bar**. Down/Back returns to the previous screen and scroll location. Production drag-to-dismiss has a threshold and must not override iOS edge Back or Android predictive Back.

Music emphasizes artwork, track/artist, seek, shuffle/repeat, queue and favorites. Audiobooks emphasize book-wide progress separately from chapter position, narrator, chapters, speed, configurable skip, bookmarks and sleep. Podcast episodes use played/unplayed and episode progress, speed and skip, without music shuffle/repeat. Book/episode resume is never inferred from the transient music queue.

Sleep sheet offers durations and end-of-chapter, conditional on indexed chapter boundaries and native timer validation. End-of-episode belongs to podcast context. Bookmarks are durable typed positions. Queue defaults to device-local restoration; synchronized cross-device queues are deferred.

Progress conflict screen presents the canonical server resume and a retained local offline alternate. Canonical is the default. Choosing the local position is explicit and confirmed before writing against the latest server revision; no maximum-position or client-clock winner. See the owning server audit for operation/revision/epoch semantics.

## Motion and adaptation

- Mini-player to full player: shared artwork/container movement, 220–280ms ease-out, independent authoritative playback state. Swipe down reverses; background progress does not animate the whole screen.
- Tabs/actions: immediate state feedback, 150–200ms content transition. Haptics only on meaningful deliberate actions (bookmark, queue reorder), configurable and system-aware.
- Reduced motion: instant state change or 100–150ms crossfade; no large translation, looping pulse or mandatory animation. No startup choreography.
- Folded/normal phones: bottom navigation and stacked browsing. Expanded Fold6: labeled navigation rail, browsing pane plus selected detail/player pane. Resizing preserves queue, player, route, search, scroll and selection. It is not merely a stretched phone.
- Breakpoints depend on available window width and hinge/insets, not device name. Proposed 600dp threshold requires hardware testing. The visual Fold6 board demonstrates composition, not a claim about physical pixel/dp measurements or hinge acceptance.
- Large text may replace side-by-side cards with list rows and make player content scroll, retaining all essential transport controls. Keyboard, display cutout and safe-area insets are native acceptance gates.

## Existing versus proposed

The server audit establishes music catalog, albums/artists, originals/ranges, artwork, incremental sync and peer aggregation. The new direct HTTPS ingress and native sessions are proposed. Playlists, favorites, listening history, typed books/shows/episodes, chapter metadata, bookmarks and progress require additive server work. M4B requires scanner/parser and native codec validation. A native engine must prove playback before dependent controls become promises.

The owner confirmed Downloads with storage controls and both imported podcasts plus RSS for the first release on 2026-11-17. Their screens remain proposed implementation; design approval is still pending. Downloads distinguish intentional saved audio from evictable cache and provide Wi-Fi policy, progress, storage/removal. Feed retrieval belongs to the server with safe URL validation, stable identities, scheduling, deduplication and failure states. No external content directory, torrent automation, casting, car mode, equalizer or lyrics scope was silently added.

Administration stays on the trusted server surface: root registration, imports, storage reclamation, grants, updates, pairing/peer transport and operational diagnostics. Mobile provides listener-safe status and redacted diagnostics. These are proposed first-release dispositions, not omissions approved by the owner.

## Recovery and honest states

Cached catalog first; skeletons fill only unavailable content. Empty library explains the server action and offers refresh. Disconnected browsing retains metadata and saved places but does not imply offline audio. Routine token refresh is automatic. Expired or revoked device approval preserves queue/progress and requests re-enrollment; TLS mismatch and HTTP denial never offer a weaker transport. A feed failure retains imported content and exposes retry. Download errors must identify retry/resume/removal without deleting the server original.

## Artwork, methods and provenance

Four original sample covers were generated with built-in ImageGen and copied into this folder: `assets/after-hours.png`, `assets/amber-echoes.png`, `assets/long-way-home.png`, `assets/small-hours.png`. Full prompts are in `ASSETS.md`. They are fictitious example records, not copies of personal media. No legacy mobile source was reused. Only the historical visual boards were viewed.

Skills consulted: Product Design routing/critical overrides/context, Impeccable design/craft/native guidance, Image Generation. Impeccable launcher could not load because its engine was absent and external cache was not writable; its documented direct-context fallback was used. Product Design preflight found no saved user-context file. The explicit user brief authorizes two isolated design prototypes and controls the approval gate. No production scaffold, package install, migration or infrastructure change occurred.

## Validation and remaining acceptance

`node --check design/review-v1/app.js` passed. The optional Node static helper binds only `127.0.0.1:8766`, not a public interface. Shell-hosted preview reachability was blocked in this environment. Browser preview attempts failed in this environment; no browser interaction acceptance was completed. The boards were rendered as SVG documents with bundled sharp/libvips and inspected with image viewing. The HTML implements illustrative interactions and passes syntax checks; those interactions were not executed in a browser. See [RENDERING.md](RENDERING.md) for exact method and limits.

A standard sRGB luminance calculation checked secondary text/background, secondary text/surface, action/background and on-action/action for each theme. All 16 pairs exceeded 4.5:1: Signal dark 9.47/8.11/11.44/9.30; Signal light 5.94/5.40/5.84/6.14; Studio dark 8.50/7.40/8.59/8.04; Studio light 5.80/5.22/5.74/6.07. This is token-level contrast evidence, not a complete rendered accessibility audit.

An independent architecture-worker source review identified episode skip null access, missing episode speed/contextual sleep, and focus/target-size limitations. The prototype now provides an episode timeline and speed control, episode-end timer label, null-safe skipping, modal Tab trapping and focus restoration on explicit dismissal. Mini-player buttons are 44px; the smaller visual play button has a 48px hit region. Range inputs have a 36px browser hit region; production minimum targets remain a native acceptance check. No review claims audio or backend effects from these simulated interactions.

Still required after design approval: real app implementation, native screenshots in both themes/platforms, dynamic type/TalkBack/VoiceOver, focus management, 48dp/44pt target audit, Fold6 folded/unfolded resizing, measured animation performance, real endpoint authentication and background/seek/reconnect playback. The design makes no 60/120fps or gapless claim.
