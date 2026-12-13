# Cadence mobile: implementation handoff

## Android build 75 · Integrated search

**My library** and **Find music** keep your original query and current filter.
With **Luna** enabled, a missed or weak search can send the typed phrase to OpenAI
through Cadence after a pause. Tap **Luna** beside the Search heading to turn this
off on this device. Search still works without a model or a compatible server.

A close spelling can supply results automatically. Tap **Original only** to remove
those results or tap a suggestion to search for it instead. Larger changes such as
added artist credits are offered as suggestions. The app never starts a download
or playback from a suggestion. Library ranking stays local. Find music can send
one close spelling to the existing catalog sources, keeping the original pages.

## Android build 74 · Other Cadence Intelligence features

Open a song’s actions or scroll down in Now Playing for **Check metadata & duplicates**. In **Liked Songs → Missing**, open a proposed match and tap **Compare recordings**. Replacing the video discards the comparison. These actions can send music details through the server to OpenAI when configured. Results identify the source and leave tags, files and import decisions unchanged.

Open the **Library** song sort menu and select **Possible duplicates** to compare versions. This uses the server’s local catalog only. Loading additional groups never sends songs to the model.

**Android build 73 · Find music, faster player close and Cyberpunk 2077.** Swipe between **Best Match** and **Preview** or tap their labels. Both cards sit above the same filtered list. Check the artist, title and source on Preview, which may have a different recording from the first result. Tap to listen. Switching cards alone never imports or autoplays music.

Pull down at the top of an artist’s tracks to refresh. Screen reader users can use the Refresh Library action on the artist count. Existing rows stay visible through refreshes. Initial loads use static placeholders across library shelves, discovery, saved music, spoken search and downloads. Now Playing keeps its 480 ms opening and returns to the dock in a 300 ms animation.

In **More → Appearance**, Midnight Sleeve is now **Cyberpunk 2077**. Saved choices still work. Its original skyline, passing aircraft, glowing signs, angled type and yellow selections share a dark blue backdrop. Reduce motion stops the flight and glow. The Android launcher adds Ribbon, Sundown, Platter and Nightline.

**Android build 72 · Library, Find music and Now Playing.** Use **Music**, **Audiobooks**, **Podcasts** or **All** under the same Library heading. The magnifier and **+** follow the selected collection. Choosing a media tab opens its shelf. Back from More restores the last detail. Midnight Sleeve is the default, and your saved appearance setting still takes precedence.

Tap the mini-player to open the floating player. The transition targets 480 ms. The return animation keeps its previous timing. Reduce motion skips both transitions.

**Find music** now compares the words you type with titles and artist credits, allowing partial names, accents and small spelling mistakes. If the first YouTube page has no close match, Cadence can try the artist and title separately and use likely spellings to look again. Original results stay available. A channel name can help order similar results. Preview and import always use the specific upload you selected. An uncommon upload may still need more of its title.

**Android build 71 · Combined search and a floating player.** In **Search → Find music**, enter an artist, song or album. Apple Music, MusicBrainz and YouTube results appear together as each provider responds. Switch between **All**, **Artists**, **Albums** and **Songs** without choosing a provider. Artist results use verified artist records. A YouTube channel name is a credit on the video or playlist. Select **Load more results** for the next available pages. If one source fails, retry it while keeping the other results.

Open a video to check the recording before choosing **Import audio**. For a playlist, load the tracks you want, select them, then check their order, title and album artist before importing. Unavailable entries are reported. An interrupted import retains receipts for completed tracks on that device.

The **Library** tab shows the latest albums by the date a track entered Cadence. During a cache upgrade or when dates are unavailable, the shelf shows **Albums**. Open the song sort menu for **All media** or **Liked Songs**. Tap the magnifier to search your library or **+** to find music to add. The server combines verified fields from MusicBrainz, Apple Music, Deezer and Wikidata, with linked biographies and art. Credits show when another source confirms a field.

Lists scroll behind the floating controls, with room for the final item to move fully above them. Tap the mini-player to open Now Playing above the compact navigation bar. Collapse it with the chevron or Android Back. The [motion study](../design/glass-player-v71/README.md) shows the continuous glass transition. The app uses the active theme and respects reduced motion. With no current track, the upper row can show shortcuts for the current page. On an artist’s **About** tab, expand longer lists for the full credits.

**Android builds 69–70 · Playback, local search and profiles.** Batched track lookup reduces queue preparation requests. **My library** searches cached song, artist and album records after a 180 ms typing pause. Cadence Server can fill in shared profiles and artwork in the background. Open **Credits** to see which sources supplied an entry.

**Android build 68 · Interrupted device renewal.** If Cadence reports that connection renewal was interrupted, tap **Approve this device**. Enter a fresh five-minute mobile enrollment code from your Cadence Server and tap **Approve this device** again. The form shows the remembered server address. Cancel leaves the existing connection data in place. After approval for the same account and library, Cadence can reopen a saved queue of streamed music paused at its previous position.

**Android build 67 · Saved queue recovery.** If the server is unreachable on startup, reconnect to resume restoring the saved queue. If Library is already connected, **Retry saved queue** retries playback recovery directly. A recovered queue opens paused at the saved item and position. Selecting a new queue takes precedence over a pending retry.

**Android build 66 · Library and Search navigation.** Opening Library from the bottom bar keeps the shelf in place between visits. Opening Search from Library returns to **My library** and preserves an unfinished local search. Both tabs animate on the display’s frame clock and respect Reduce motion. While Home is idle, Cadence prepares the first Library rows and reuses downloaded covers for local Search. Find music starts when opened.

**Android build 65 · Album gatefold and timed mixes.** In music Now Playing, tap the book icon labeled **Open album sleeve**. Swipe between Front, Inside and Back, or use the labeled tabs. Inside, tap a printed track to play it. On the Fold cover display, switch between the track list and notes. The inner display can show both pages together.

From Home, choose **I have 23 minutes**. Set a budget from 1 to 120 minutes, rebuild the mix or pin a closing song. The preview shows its runtime and time left. Confirm **Play this mix** to replace the current queue and play the songs in their preview order. Completed, account-scoped music downloads with known durations can be used offline.

**Android build 64 · Vivid Now Playing.** Open a song and drag the artwork sideways. The sleeve tilts with your finger and settles when released. Swipe vertically in the player body to scroll. Pull down from the top bar to dismiss it. The player's ambient light takes its colors from the displayed cover, blends into the next cover, and rests when playback pauses. The existing appearance and accessibility settings apply. The artist detail header also stays in place when switching Tracks, Albums and About.

**Android build 63 · Library and artist profiles.** Open an album from the mixed Library and press Back once to return to the same spot. Library also remembers recently viewed lists. Saved playlists show the first rows before loading the rest and reuse song details after a reorder. Open an artist’s **About** tab for their biography, portrait and available facts, including genres, aliases, places, dates and members. Open **Credits** for attribution and licenses.

Audiobook progress and bookmarks follow the live player independently of Library rendering. Saved queues restore alongside the catalog, and a cached cover can open without scanning the artwork folder. The phone uses count-free library sync, batch track reads and filtered Spotify pages when the server advertises those capabilities. Older servers continue using their existing APIs.

**Android build 61 · Now Playing controls.** Press the previous button once to restart the current song or chapter. Press it again within 600 ms to go back one song or chapter. Screen reader users can also choose the button’s **Previous** action. On music, tap **Shuffle** to toggle it, or tap **Repeat** to cycle through **Queue**, **One** and off. The queue button is beside playback settings. On audiobooks, the outer arrows move between chapters, and the buttons beside Play skip by the configured number of seconds.

**Android build 60.** In **More → Requests**, open a Quarry album that needs a track list. Cadence looks up matching Apple Music releases by artist and album. Preview the edition and tap **Confirm and use this track list** to send its ordered titles to the saved request. Manual entry is available when the directory has no complete match.

On an artist page, **Albums** shows the album covers inline. Opening a library album and going back returns to the artist’s Albums tab. Home adds space beneath the latest song’s artwork. The background light moves gently and stays still with **Reduce motion** enabled. **More → Appearance → App icon** offers Original, Groove, Tide and Orchid on Android. The gear on the connection screen also opens Appearance before pairing.

**Torrent-aware server deletion.** Open a song’s library actions, an audiobook’s **⋯** menu, or **Playback settings** in the full player. When a torrent is using the song or any part of the audiobook for seeding, Cadence shows an accessible explanation. An eligible item offers **Delete from server…** followed by a confirmation naming the song or whole book. Whole-book deletion removes the book, its chapters, bookmarks, listening positions and audio files used only by that book. The server keeps audio files used by another library item. Both media types require a connected server advertising `torrent-protected-deletion` and an owner grant for this device. Downloaded audio on the phone can still be managed separately from Downloads.

**Android build 55.** Opening a song’s actions checks its deletion eligibility with Cadence Server. Songs from protected library folders show “Stored in your read-only music library.” The permanent deletion action requires a positive result for that song and device.

**Android build 54.** The audiobook Continue listening card uses the same themed glass as the other Home panels, including the opaque fallback for reduced transparency.

**Android build 53.** Home shows the last-played audiobook in a compact Continue listening card. Tap its jacket for chapters or Resume to play. Monday Mix has a new cassette photograph on the shelf and mix page. The full player slides up from the bottom and slides back down when dismissed. With reduced motion enabled, it opens directly.

Opening Search from Library selects **My library**. The magnifying glass in Books and Podcasts searches the titles and authors in that collection. **Library → song actions → Delete from server…** is available when the connected server advertises music deletion. A device with a separate deletion grant can confirm **Permanently delete song** to erase its server files and track-specific metadata. Offline downloads remain available on the device.

**Android build 52 · Midnight Sleeve.** The default appearance follows Board 2, with a blue horizon behind real book jackets and smoked-glass controls across Home, Library, Search and the player. Tap a book jacket to open its details or use Resume for direct playback. The audiobook player puts chapter time and whole-book position alongside the waveform. The launch mark lights up on a cold start. Reduced motion shortens the transition, and supported accessibility settings can make glass panels opaque.

**Android build 51.** Search opens directly to Find music. Liked Songs keeps its Spotify summary and the All songs, Missing and Playable in Cadence controls when switching filters. The full player restores the animated seek bar and shows a book’s embedded chapters, chapter time, overall progress and available narrator credit after resume. Linked downloads retain these details after Cadence has loaded the book while connected. Older downloads can fill in their chapters on the next connected listen.

**Android build 50 · Resume spotlight.** Home puts the latest listen first, followed by other recent songs, books and podcasts. Library opens a mixed list with Music, Podcasts and Books filters. A book’s chapters share one entry. Books → Continue listening keeps the most recently heard unfinished book first after switching back to music. The device records actual playback, including downloads, and merges its history with available server music history. Earlier builds did not record when a book played. Their saved positions remain available, and the next listen establishes its order.

The full player uses the title’s artwork, verified artist imagery and biography when available, and exposes the queue below the controls. An uncredited stage photograph fills an absent artist image. Spoken playback reconciles equivalent saved checkpoints silently. For different positions, open the player’s **Saved places** to revisit the alternative. A deliberate rewind, restart or finish is respected, including during offline reconciliation.


**Android build 47.** Android Auto opens to Music, Podcasts, Audiobooks and Downloads. Albums, shows and books request cover grids, while song and episode lists keep their titles and artists readable. The car can load a cover for the currently playing item even when playback started on the phone. Android playback leaves the selected output route to the system and requests long-form media focus.

**Android build 46.** Cold launch shows the Music layout while the saved connection restores, with Downloads still available. Music reserves space for the recent or album shelf above Your library. Podcasts reserves room for subscriptions and episode previews. Audiobooks shows the grid as soon as titles arrive and reserves the resume card while saved positions load. The placeholders use each theme's surface colors and stay still with reduced motion.

**Android build 45.** When a car connects during phone playback, the media browser sends the current title, playback position and available controls before delivering its first session token. A controller can open Now Playing without first requesting a library folder. Connecting leaves the current song playing.

**Installing a Drive build for Android Auto.** On the phone, search Settings for **Android Auto**. At the bottom, tap **Version** to expand it, tap **Version and permission info** ten times, and accept the developer prompt. Open **⋮ → Developer settings → Unknown sources** and enable it. Return to **Customize launcher** and make sure Cadence is selected. Reconnect the parked car and open Cadence from the car launcher once. Use Android Auto's dashboard to see media beside Maps. [Sideloaded media apps](https://developer.android.com/training/cars/testing#unknown-sources) · [Dashboard and quick controls](https://support.google.com/androidauto/answer/6348063)

**Android build 44.** Open the full player and tap **Cast to a speaker** to choose a Google Cast speaker or speaker group on the same Wi-Fi network. The receiver needs HTTPS access to the paired Cadence server. Its stream URL grants access to the selected audio and expires when the phone stops the Cast queue. Android Auto uses the phone's paired library and playback session. Pair Cadence on the phone before opening it from the car's media launcher.

Music has an animated seek bar in the mini-player and full player. The animation pauses with the song and follows the reduced-motion preference. **More** now opens Appearance, Playback, and Server connection directly. Sheets fit short forms, cap long lists at 85% of the available height, and dismiss when a downward pull starts at the top.

For a sideloaded APK, enable **Unknown sources** in Android Auto's own developer settings so the car can list Cadence. [Google's Android Auto testing instructions](https://developer.android.com/training/cars/testing#unknown-sources)

**November 23, Android build 31.** If Android evicts the album cover cache while the grid is open, Cadence recreates it for the same account and displays new artwork as the server supplies it. The Android fixture stayed on the same grid while the cache disappeared before an artwork retry and again between the image write and its final rename. The cover appeared without a refresh, and its detail screen showed the matching credit.

The signed ARM64/x86_64 v31 APK has SHA-256 `824640f9c540fe5338b5430836f36ec6f0d5b710f3bba32b65a3686792949705`. The pinned v2/v3 signatures verified. The embedded Hermes bytecode matched Gradle and all 91 checked source files matched the Metro source map. TypeScript, 328 application tests, five audio patch tests and 20 Expo Doctor checks passed.

**November 23, Android build 30.** The music player, mini-player and queue can use a track's exact album cover when its track artwork is missing or fails to display. The lookup uses the album ID from that track's catalog record. A restored queue can recover the album ID from the same protected detail response used for audio source information. The player reuses a protected cover already cached for the album tile when available.

The signed ARM64/x86_64 v30 APK has SHA-256 `631170dce317f19c43b7569fbc89d4d4ad5fd7ffa1ec1774bdeacac514f10b51`. Its pinned v2/v3 signatures verified. The embedded bundle matched Gradle, and all 91 checked source files matched its Metro source map. TypeScript, 328 application tests, five audio patch tests and 20 Expo Doctor checks passed.

**November 23, Android build 29.** On the artist page, a protected local portrait takes priority over a public lookup, tracks have compact numbered rows, and shuffle describes the queue it can play. Audio startup now prepares the progress journal and the selected native queue concurrently. It verifies queue setup, the starting position and the current account before saving the first checkpoint. If either operation fails, the app finishes both before admitting a retry. Hidden Home and music library views retain their position without reconciling on each player update.

On the enrolled Android fixture, optimized JavaScript and the real Android mixer started the first part of a fresh seven-part book in **2.07 s** and a directly selected fourth part in **1.40 s**. A second part immediately before an unavailable file started in **1.43 s**. Each fresh trial made one stream request for the selected asset and zero per-part identity requests. The earlier development-mode first-part trace took 17.04 s, including a long interval between native preparation and the journal binding. These single-run measurements describe the local synthetic fixture; physical-device and WAN startup percentiles remain unmeasured.

The signed ARM64/x86_64 v29 APK has SHA-256 `8a9e1c1a2d1a096ca3f50bf4b671d8d483be8dbc70fb6aa886585d63068e5160`. Its v2/v3 signatures verified against the pinned signer. Gradle's JavaScript bundle matched the APK, and all 91 checked source files matched the release source map. TypeScript, 327 application tests, five audio patch tests and 20 Expo Doctor checks passed.

**November 23, Android build 28.** The teal Listening Desk artist page brings Play, Shuffle, the local track list, discography and About into the same view. The music player shows the next queued tracks and lets listeners select one. It displays the format, bit depth and sample rate when Cadence can identify the playing asset and the catalog provides those values. The audiobook player shows the author, available narrator credit, chapter controls, bookmarks and overall elapsed time when the full book duration is known. Embedded chapter markers seek within their original file.

Opening a book on the updated server supplies the exact track and asset IDs for every available part. Play or Resume can open the selected stream without fetching identities for later chapters. An unavailable later part is shown in the chapter list and playback stops at that gap. A listener can select an available chapter beyond it. Older servers still require the earlier per-asset lookups. Starting spoken playback commits the first position and its native recovery information in one secure-storage write.

The signed ARM64/x86_64 v28 APK has SHA-256 `6974748ae0c6dd81f23ede6f86fce2752a323c16595290d6367d895fdbab5c8f`. Its v2/v3 signatures verified against the pinned signer. The embedded JS matched Gradle's output and all 90 checked source files matched the Metro source map. TypeScript, 322 application tests, five audio patch tests and 20 Expo Doctor checks passed.

**November 23, Android build 27.** In Liked Songs, the Open in Spotify action moves below the recording title and artist when Android text scaling reaches 135% or the viewport is narrower than 340 dp. This gives the link the width of the row. On build 26 at 200% text size, the link broke the word “Spotify” across lines. [Accessibility review](accessibility-review-nov23.md)

The locally signed ARM64/x86_64 APK has SHA-256 `079934289709d85a5a2ec48657ec2af5b1b0ca70604f6658e648b5f8b29e61bc`. The embedded bundle matched the Gradle output and all 85 checked source files matched its Metro source map. TypeScript, 317 application tests, five audio-patch tests and 20 Expo Doctor checks passed. The signed v27 upgrade retained the paired emulator account. At 200% text the Spotify action fit on one line below the recording. Native playback reached PLAYING after restoring the original font scale.

**November 23, Android build 26.** The full player and expanded mini-player show a higher-contrast seek rail. The player menu, artist and album links, discovery filters and Spotify links have 48 dp minimum touch targets. Downloads now checks progress once per second during a transfer, every five seconds for waiting work, and every 30 seconds when idle. Monitoring pauses when the screen is hidden or the app is backgrounded. [Accessibility review](accessibility-review-nov23.md)

The local ARM64/x86_64 APK matched the pinned release signer. Its SHA-256 is `b4e9406dfaa067c3458eef83f923b436ccf5ea2344768570b747d777be12fed9`. The embedded JavaScript matched the Gradle output, and 85 Metro source-map inputs matched the checkout. TypeScript, 316 application tests, five audio-patch tests and 20 Expo Doctor checks passed.

**November 23, Android build 25.** Keep the album grid open after importing music. As the server finds artwork for an album already on screen, its cover replaces the placeholder without reloading the library. Album detail also picks up the protected cover and the credit delivered with its bytes. Opening an artist while a portrait is pending lets the shared photo and attribution appear on that page. Checks pause in the background and back off while metadata is unavailable. [Artwork behavior](../src/metadata/README.md)

On the paired Android fixture, an isolated scan of synthetic FLAC files let the worker find artwork independently. The open grid replaced the *Antidotes* placeholder without a manual refresh. Album detail displayed the Cover Art Archive credit. Artist detail credited Bill Ebbesen for the Foals photograph (CC BY-SA 3.0) and Drew de F Fawkes for the Gorillaz photograph (CC BY 2.0). After the signed v25 upgrade, the enrolled emulator still showed the existing A$AP Rocky portrait, *Can I Kick It?* cover and all four audiobook narrator credits.

**November 22, Android build 20.** In **Discovery → From Spotify → Liked Songs**, unresolved recordings with an original Spotify track ID offer **Open in Spotify**. Tapping it opens that exact track with Android’s HTTPS handler. A matched song still plays its local recording in Cadence. An older server or a saved entry without a valid track URI shows its existing match status.

The emulator showed the Cadence play action on a matched recording and Spotify links on missing and ambiguous ones. Tapping a missing song opened Chrome, the emulator’s registered handler. The signed v20 APK upgraded v19 and cold-launched with Metro stopped. TypeScript, 294 app tests and five audio-patch checks passed.

**November 22, Android build 19.** **Home → Discovery → From Spotify → Liked Songs** opens the saved recordings from your Spotify Account data. The playlist list and its import totals load independently. If the totals time out, Retry totals refreshes just those counts. With no saved tracks, Liked Songs identifies the Account data file to import. Missing music shows whether automatic requests are limited to Liked Songs when the server reports that setting.

The Android fixture showed the empty-library guidance, then listed a matched saved track after a synthetic Account data import. Android reported native playback of that track against the updated server. The model tests also cover a slow or failed summary and a user playlist named Liked Songs alongside the virtual collection.

**November 22, Android build 18.** In **Home → Discovery → By mood**, choose Chill, Focus or Energize. A server advertising `mood-mixes` returns ranked, playable recordings with a reason for each pick. Tap Play to queue the mix, or select a song to start there. This week and From Spotify remain available on servers with `spotify-discovery`.

On the enrolled Android fixture, the new server selected two generated recordings for Focus and a different one for Energize. Android reported active playback for both Focus tracks across a native Next action. The separately signed production APK upgraded build 17 and cold-launched on the emulator with Metro stopped. TypeScript, 291 application tests and five audio-patch checks passed.

**November 22, Android build 17.** Find Music and audiobook discovery can recover from misspellings. Acquisition still uses the selected server edition. Podcasts opens on subscriptions and latest episodes, and offers the publisher’s RSS feed for The Joe Rogan Experience. Artist and album drill-downs use compact navigation. Artist photos retain their proportions, the player displays matched recording details, and audiobook About can supplement local tags with Open Library and Apple Books. On the emulator, “Kany Wset” surfaced Kanye West across a viewport change, and following the featured feed loaded its episodes. The signed APK upgraded build 16 and cold-launched with Metro stopped. [Private APK](https://drive.google.com/file/d/1QskupX6-wWPTwjd5Q3gqJERDt4AKUArg/view?usp=drivesdk)

**November 22, Android build 16.** The preview sheet opens the matching Deezer widget directly. In an enrolled emulator fixture, “Heartless” played, stopped within one second of backgrounding and closing, and played again on return. Multi-select uses the artist’s public album list. Both single and batch review opened for *808s & Heartbreak* with the test provider. Release review paces searches, retries a throttled lookup and checks alternate queries for the selected artist and title. The signed build upgraded build 15 on the emulator without Metro. [Private APK](https://drive.google.com/file/d/1F_8_57hSYZ5KxbB5cjfKhFMHjDrOIuRW/view?usp=drivesdk)

**November 22, Android build 15.** Find music searches artists, albums and songs together. Open an artist to browse releases or songs, open an album for its track list, and scroll for additional results. Song previews use Apple Music and Deezer. Each player stays in a sheet above the results during request refreshes. The Android emulator played the same Gorillaz recording through both providers. The signed APK upgraded build 14 and cold-launched with Metro stopped. [Private APK](https://drive.google.com/file/d/1iTkQ1o1TQtjsKRmpa3BTzGRu5BH_XliM/view?usp=drivesdk) · [Music request notes](../src/music-requests/README.md)

Settings → Appearance offers seven themes plus Follow device. Cyberpunk 2077 changes typography, navigation, artwork frames and player controls. The signed Android package uses the approved apricot Pulse icon with a padded adaptive foreground and a monochrome launcher asset.

Audiobooks → Find and request audiobooks searches editions available through the paired server. The listener confirms an edition, tracks its import under Requests and opens the indexed book for chapter playback. The server repository documents the provider, grant, storage and supported download formats in `tools/audiobook_provider/README.md`.

**November 22, Android build 14.** In **Search → Requests**, tap **Preview** beside a pending release, then tap Play in Apple Music’s embedded player. Search results provide the same action. An album opens on an available song and **Choose another track** changes it within the sheet. If two releases match, Cadence shows their editions, years and track counts. Status text now distinguishes an import warning, a blocked import and a download with no eligible music files.

The signed APK upgraded build 13 on the Android emulator and cold-launched in 4.7 seconds with Metro stopped. The enrolled fixture app opened the official Cracker Island guest player directly from a pending row and reached five seconds of preview playback. The same test exercised the two Feel Good Inc. editions and Stardust’s single. TypeScript, 258 application tests and five audio-patch checks passed. Physical Fold6 playback on build 14 still needs confirmation. [Private signed APK](https://drive.google.com/file/d/1melqsAFO37pCk1EvUodrxn99MxhCOaaq/view?usp=drivesdk).

**November 21, Android build 13.** Open **Home → Weekly discovery** for the Monday mix or **From Spotify** to browse imported playlists and missing music. **Saved music → Playlists → Playlists from Spotify** opens the same import view. Playable entries use the matched original audio file. An unavailable or ambiguous entry keeps its place in the playlist. Outside-library releases open a review screen before an acquisition request can be submitted. The server advertises these views through its `spotify-discovery` capability.

The signed APK upgraded build 12 and cold-launched on the emulator with Metro stopped. The enrolled synthetic fixture showed Liked Songs and an imported playlist with a repeated song around a missing song. Android reported active native playback of the matched recording. The final server fixture returned three Monday picks with reasons. Selecting Play queued all three and Android reported the first recording playing. TypeScript, 255 application tests and five audio-patch checks passed. [Private signed APK](https://drive.google.com/file/d/1N5S_kD1wqqP3a8URLrHnIPGNj-ZGPdXU/view?usp=drivesdk).

**November 21, Android build 12.** Find Music adds paged artist discovery, artist discographies, multi-release review and Apple Music’s embedded guest player. The signed APK upgraded build 11 and cold-launched on the emulator with Metro stopped. The enrolled emulator fixture reached release 25 on scroll and opened a two-release review. [Private signed APK](https://drive.google.com/file/d/11X1jM7Tshutu3A5xFSyAFARn01vBbiol/view?usp=drivesdk).

**November 21, Android build 11.** Search shows the credited artist, album and available song metadata. Find music can look up the containing album by song title, expand release and artist details, and open exact artist and release previews on Apple Music. The signed update installed over build 10 and cold-launched on the emulator with Metro stopped. [Private standalone APK](https://drive.google.com/file/d/10-Psk6JpkvIR2v_S3Qfd6ICXtCRiDP-r/view?usp=drivesdk).

**November 20, Android build 10.** Search now offers library playback, provider discovery, and request status. Ready requests play exact indexed originals. The player links to artist and album pages, with sourced biographies and release information. Podcast discovery bundles publisher covers and supports thumbnails in public search. The [music request checks](../src/music-requests/README.md), [metadata behavior](../src/metadata/README.md), and [Android runtime review](browsing-runtime.md#android-build-10) describe the verified behavior and deployment prerequisites.

**November 20, build 9.** [Private standalone APK](https://drive.google.com/file/d/112DxLzG_10YUPpGkqkqUKlOiyRBQLAWI/view?usp=drivesdk). Discover includes eight bundled shows, category filters and public Apple Podcasts search. My podcasts preloads subscribed and imported show metadata, with recent episodes from multiple feeds. Adding a feed is explicit. Public search and built-in browsing were exercised on the signed emulator package before pairing. Custom RSS, canonical show navigation and two-feed previews were exercised against the isolated server. Public Cadence still advertises music only. [Feed verification and source list](../src/podcasts/README.md).

**November 20.** Android build 8 restores the Home, Search, Library and Settings navigation from Midnight Signal v1. Audiobooks and Podcasts are visible on the music-only deployment. The app explains the server update when these libraries are unavailable. The signed APK, emulator playback evidence, and remaining live rollout steps are recorded in [the listening review](browsing-runtime.md#november-20--listening-review-and-android-build-8).

**November 19.** The signed standalone Android music APK streams the live catalog. The owner paired the Fold6 and confirmed audible playback. The full Midnight Signal v1 update is in emulator and server validation.
Review version: `review-v1`, started 2026-11-17.

Mobile was inspected clean at `7c28de6` (`main`), containing only README.md.
Sibling `cadence-server` was clean at `05294cb` (`main`). Older vault notes describe
separate bTunes/bServer checkouts; their branding and builds are historical inputs.

- [Brief and proposed scope](brief.md)
- [Current native build, runtime evidence and remaining gates](native-proof.md)
- [November 17 implementation checks](implementation-validation.md)
- [Current browsing, playback and offline acceptance](browsing-runtime.md)
- [iOS preparation and Mac handoff](ios-handoff.md)
- [Native UI implementation and visual/accessibility acceptance](ui-proof.md)
- [Server capability matrix](../../cadence-server/docs/mobile-audit/server-capabilities.md)
- [Infrastructure findings](infrastructure.md)
- [Tower deployment readiness](../../cadence-server/docs/mobile-audit/deployment-readiness.md)
- [Original architecture proposal](mobile-architecture.md) and [native acceptance plan](native-validation.md)
- [Complete rendered visual gallery](../design/review-v1/GALLERY.md)
- [Optional HTML prototype](../design/review-v1/index.html) (browser interaction QA incomplete)
- [Actual agent roster](task-roster.md)
- [Decisions and approval status](decisions.md)
- [Implementation roadmap](roadmap.md)
- [Audit/design validation evidence](validation.md)
- [Exact design review artifact](design-review-record.md)

Canonical cross-agent context: owner's Home Lab Obsidian vault,
`Projects/Cadence mobile.md` → `Projects/Cadence mobile/Current State.md`.
Resolve its local location from user/profile configuration. Keep technical
contracts beside owning code and link them from the vault.

The owner approved the exact [Midnight Signal v1 artifact](design-review-record.md).
The media VM hosts Cadence in a container. Public HTTPS reaches the mobile API
through Caddy. The private music mount contains 685 scanned audio files, represented
by 683 tracks. The enrolled Fold6 streams from this catalog using the standalone APK.

The full Android release adds imported and RSS podcasts, books, managed downloads,
listening progress and playback controls. See the browsing acceptance record above
for measured results and outstanding emulator checks. A cellular-only physical
playback test and an iOS development build on macOS remain open.
The [container runbook](../../cadence-server/deploy/docker/MEDIA_VM.md) covers
exposure, storage, backups and rollback.

Fresh installation must retain the exact lockfile, audio postinstall patch,
explicit Android `buildFromSource` opt-out and source-selection Gradle guard.
Follow the [repository setup](../README.md), then verify the APK markers. A source
checksum or successful build alone cannot prove which native binary ran. The
coordinator recorded the clean install, TypeScript, 29 mobile/layout/patch tests
and Expo20/20 result in [implementation validation](implementation-validation.md),
alongside the unresolved dependency advisory and physical proof limits.
