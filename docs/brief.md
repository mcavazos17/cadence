# Brief and proposed scope — 2026-11-17

Fresh daily-listening app for iOS and Android using TypeScript, React Native and
stable Expo with native development builds. Support normal phones and folded /
unfolded Galaxy Z Fold6. Use configurable direct HTTPS to Cadence Server without
a Cadence relay dependency. Preserve existing server peer/relay functionality.

Before implementation: evidence-backed audit, material questions, two actual
light/dark visual directions, explicit approval of an exact artifact version.
Historical Studio Pulse and Midnight Signal inform exploration.

## Proposed release scope (not approved)

- Music: songs/artists/albums/playlists/favorites/search, correct ordering,
  queue/shuffle/repeat/recent listening; incremental catalog/cache for 26k+ tracks.
- Books: first-class author/narrator/series/chapter metadata, M4B and ordered
  multifile support, book-wide resume/bookmarks/speed/configurable skips,
  completion and native-validated sleep/end-of-chapter behavior.
- Podcasts: shows/episodes/publication order/descriptions/played state/progress,
  speed/skips/timer. **Owner selected imported files and RSS on 2026-11-17**;
  feed retrieval, safe URL fetching, refresh and deduplication are server work.
- Connection: owner-approved device enrollment, revocable per-device sessions,
  saved-server startup, private media/art caches, no browser-login redirects in
  native audio. One default server first; isolate by server/account immediately.
- Offline downloads: **included by owner on 2026-11-17**, with storage controls,
  verified resume, Wi-Fi preferences and account-scoped cleanup. Cache is separate.
- Mobile settings: themes/System, playback, account/device/session, connection
  status/storage. Propose keeping roots/volumes/import/peer/relay administration
  in server administration; owner may revise this disposition.
- Propose deferring CarPlay/Android Auto, casting, lyrics, EQ, social/recommendation
  services and multi-server switching. Do not silently add external integrations.

Owner selected personal-only first release: Android APK and iOS development build.
Cadence Server is **not running**; owner requests deployment-readiness evaluation
for a dedicated tower VM versus a container inside the media VM. No endpoint is
deployed and no hostname is selected. Current media count, host capacity and
macOS/iPhone signing route remain unverified. Design is still unapproved.
Native proof must settle engine/token/codec/background support before acceptance.

Use virtualized paginated lists, bounded art/memory, transactional incremental
sync, stable scroll and isolated player subscriptions. Performance targets and
measurement conditions belong in native-validation.md. No fps, gapless, WAN or
iOS acceptance is claimed at design review.
