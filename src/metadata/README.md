# Attributed music metadata

## Shared catalog profiles

Mobile first asks Cadence for the current artist, album or recording by library
ID. The server stores verified profiles and image data in its private SQLite
database. A phone keeps up to 128 recent responses in memory for five minutes.
Concurrent readers share the same request within one account. A failed or
missing lookup can be retried immediately. A change of account or a metadata
reset invalidates outstanding results.

The player and album view can display additional facts with source links.
Shared profiles may use an Apple Music or Deezer identity when the provider,
entity type and numeric ID match the source link. These IDs stay separate from
manual MusicBrainz and Wikidata choices. When providers confirm the same value,
the app shows the fact once and attributes the agreement in the source list.
An album title alone cannot identify an edition. The server checks current
catalog identity, and an explicit artist selection takes precedence. If a
profile is unavailable, existing public lookups can still fill in details.

## Discovery

My Library ranks locally mirrored music. Find Music keeps Apple, MusicBrainz
and YouTube results separate because their identifiers refer to different
kinds of records. A storefront search grows the mixed window first, then
unions independent artist, album and song windows by type and public ID.
Apple can repeat the first page when given an offset. Literal matches and
spelling suggestions keep independent continuations.

MusicBrainz requests use the selected recording or release group ID.
YouTube searches fetch metadata only. Preview and import use the same video
ID. Album imports preserve the selected tracks in playlist order and save
individual operation IDs and receipts, so a retry can skip completed tracks.

## Details on the player and audiobook pages

The expanded music player looks up recording facts by song, credited artist and album. A single matching Apple Music record can supply genre, release year, disc, track number and an explicit-content label. A duration disagreement greater than three seconds excludes a recording when both durations are known. The result links to its catalog entry. Playback and Deezer previews use their existing sources. [Apple Search API](https://developer.apple.com/library/archive/documentation/AudioVideo/Conceptual/iTuneSearchAPI/UnderstandingSearchResults.html)

The audiobook About tab preserves the library description, narrator and chapter information. It looks for a unique Open Library work with the same title and author and uses its publication year, subjects and linked description. If the work record is missing or incomplete, Apple Books can supply an independently matched publisher description. A mixed result links each source. The existing metadata transport bounds and caches these requests and omits Cadence credentials. Podcast show and episode details continue to use the publisher RSS fields. [Open Library Search API](https://openlibrary.org/dev/docs/api/search)

Artist and album profiles can include linked Wikidata genres and a group's founding location. Artist photos retain their original proportions and link to the source image page. A long biography opens with a sentence-length excerpt and can be expanded in place.

Artist and album details may read public metadata without sending any Cadence
credentials. This does not change the server's separate opt-in enrichment setting
or modify music tags, catalog IDs, embedded artwork, or descriptions supplied by
the library.

`ArtistProfile` takes the real local `artistId`, `name`, up to three known album
names, and an optional verified MusicBrainz ID. An existing scoped listener
selection or supplied verified ID may be reused. Otherwise an automatic match
requires an exact normalized artist name, exact known release title, and that
release's artist-credit MusicBrainz ID. Ambiguous or truncated searches do not
select an artist automatically. The listener can choose and later change a match.

If MusicBrainz is unavailable, a bounded Wikidata fallback searches at most two
known album titles. It requires an exact English/multilingual label, an album or
studio-album type, that album's P175 performer relation, and an exact artist label
on a musical-group/human entity. Search truncation or multiple matching performers
requires explicit selection. A previously verified MusicBrainz artist can use the
fallback only when the corroborated Wikidata entity's canonical P434 matches
that exact MusicBrainz ID. Identifiers retain their provider prefix; no synthetic
MusicBrainz ID or name-only attribution is generated.

`AlbumProfile` owns the album-detail cover surface. It preserves protected album
artwork first, then can use a uniquely matched release group's approved front
cover. It reads a release description only through that exact release group's
canonical Wikipedia/Wikidata relation. No generated biography or name-only
encyclopedia lookup is used.

Android build 25 retries missing artwork while its album tile is visible, starting
after 15 seconds and backing off to five minutes. Leaving the viewport or
backgrounding the app stops the checks. A successful fetch retires the retry.
An open artist page also picks up a newly credited server portrait. Album detail
retains the protected image's source credit alongside its cached bytes. The
server supplies this optional credit only when it serves that shared image.

Sources and rights:

- [MusicBrainz API](https://musicbrainz.org/doc/MusicBrainz_API): IDs, credits,
  release matching, dates, and canonical URL relations. Core data is attributed
  as CC0; requests identify Cadence and are spaced at least 1.1 seconds.
- [Wikidata API](https://www.mediawiki.org/wiki/Wikibase/API/en): canonical English
  article and P18 image for the linked entity. Wikipedia summaries must have the
  same Wikidata ID; disambiguation pages are not biographies.
- [Wikipedia page summaries](https://www.mediawiki.org/wiki/Page_Content_Service):
  bounded plain-text excerpts, displayed with the source article, Wikipedia
  contributors, and a CC BY-SA 4.0 license link. No synthetic summary is substituted.
- [Commons image metadata](https://www.mediawiki.org/wiki/Extension:CommonsMetadata):
  source file page, creator/custom attribution, and license are retained. Images
  need an identified CC BY, CC BY-SA, CC0 or public-domain license; unknown or
  non-free Commons metadata is rejected. A missing image never blocks the text.
- [Cover Art Archive API](https://musicbrainz.org/doc/Cover_Art_Archive/API):
  an approved front cover of the uniquely matched release group, with a link to
  that release's artwork page and “artwork © respective owners.” CAA covers are
  not represented as freely licensed images. Existing embedded art wins.

`Artwork.release = {artist, title}` enables **cache-only** fallback for an already
verified release. Shelf/player renders never launch MusicBrainz searches. A
binding includes the full credential-free listener/server/library/device scope,
artist, and album title. The album detail registers a binding only after a safe
image download; it notifies existing covers. Reconnecting to another account
cannot reuse the previous account's local identity mapping. Public profile/image
content is reusable; account bindings expire and never include access tokens.
`clearMusicMetadata()` removes all owned persisted matches, cover mappings, and
photos on completed sign-out/account switch. Generation and scope checks fence
late requests from recreating the cleared data. Changed image source URLs get
fresh local file URIs, keeping cached pixels tied to their original attribution.

Network/cache bounds: 12-second requests; 384 KiB JSON; 2 MiB compressed image;
PNG/JPEG dimension admission at most 4096×4096 and 16 million pixels. Credentials
and cookies are omitted. JSON uses fixed official hosts. CAA's documented archive
redirects are followed manually at most three times, only to HTTPS archive hosts;
arbitrary redirect hosts are rejected. Legacy archive HTTP links are upgraded
before making a request. No cleartext request is made. MusicBrainz failures cause
a 30-second local backoff, with no automatic retries. Public transport caches up
to 128 replies for seven days; at most16 requests may be pending. Durable cache
keeps at most128 profiles/identity bindings/release bindings and40 images/24MiB.

Validation: focused parser/transport tests cover ambiguous and incomplete
matches, canonical linked article identity, license admission, bounded responses,
redirect rejection, rate spacing, raster bounds, and account-bound release
fallback. Tests execute the actual ArtistProfile/AlbumProfile callbacks to check
explicit selection, stale account results, and embedded-cover precedence. The
read-only public smoke on2026-11-20 encountered an official MusicBrainz503 busy
response and successfully exercised the Wikidata alternative: In Rainbows
[Q223295](https://www.wikidata.org/wiki/Q223295) identifies Radiohead
[Q44190](https://www.wikidata.org/wiki/Q44190) via P175. Canonical Wikipedia
summaries returned388/398characters for artist/release; Commons returned the
[Raph_PH photograph](https://commons.wikimedia.org/wiki/File:RadioheadO2211125_composite.jpg)
with CC BY4.0 credit and CAA returned approved front-cover metadata. Wikimedia's
[documented2026 thumbnail migration](https://wikitech.wikimedia.org/wiki/Thumbor)
requires the fixed `thumb.wikimedia.org` host in addition to `upload.wikimedia.org`.
These were metadata API checks, not native screenshots or physical image-display
acceptance. Root coordinates device screenshots and full build acceptance.

Book/imported-show descriptions remain the actual supplied catalog text. RSS
detail screens load the publisher's full bounded description after opening a
show/episode; list summaries remain bounded. Their `artworkRef` contains only a
protected `podcast-feeds` or `podcast-episodes` ID, never a publisher URL. This
requires the matching server cover routes; old servers retain usable fallbacks.
