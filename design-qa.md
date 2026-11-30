# Navigation v2 · Android build 22

The [five approved boards](design/navigation-review-v2/index.html) were the visual target. The reviewer used the signed native build, its saved server enrollment and the same listening queue on compact and 707 dp unfolded emulator layouts.

| Flow | Observed behavior |
| --- | --- |
| Music | The compact header leaves space for the illustrated Monday Mix, direct Liked Songs and actual Recently played shelf. Live jacket art is displayed when available. |
| Podcasts | Subscribed shows come first. On the unfolded screen the selected show has a cyan outline, its episode list sits beside it, and the transport stays below both panes. |
| Audiobooks | Continue listening shows actual saved positions and a Resume action. Library filters and edition search live inside the Audiobooks destination. |
| Liked Songs and playback | The direct route displays the server's saved total. The playable filter builds a real queue. The full player exposes transport, queue and download controls and returns to the same collection. |
| Shared controls | The compact menu exposes requests, storage and settings. Appearance includes a separate Reduce motion switch. The download meter and expanded storage controls use native storage values. |

The selected theme controls accent and text colors. Existing installations retain their choice. Illustrative covers and counts in the boards are replaced by the server's actual data, including fallback artwork when a cover is missing. The mix card opens its real track list before playback.

Emulator captures and receipts are local in `out/navigation-v22/`. Physical Fold6 touch latency, hinge transitions, and iOS rendering are still device acceptance items.

Three warm compact navigation runs without screen recording or a concurrent build recorded 79 late frames among 492 on Android build 22. Median run p95 was 53 ms. A comparison build with temporary hardware-layer caching recorded 79 among 479 with median run p95 of 73 ms. Build 22 was selected for delivery. These timings measure the emulator, and dropped frames remain observable.

Final result: passed for the reviewed Android navigation and layout.

## Listening Desk Android review

The selected reference is the teal three-screen board in the mobile checkout, `design/listening-redesign-v1/02-listening-desk.png` (1536 × 1024). The emulator captures are 1080 × 2400 physical pixels at 420 dpi, approximately 411 × 914 dp. Android status and gesture insets remain in the captures. The comparison normalizes all full-height views to 640 px and preserves aspect ratio. This native app uses dp rather than browser CSS pixels.

| Screen | Interaction checked | Observed result |
| --- | --- | --- |
| Artist | Open A Tribe Called Quest and Animals As Leaders, switch between Tracks and About, open Discography | Each exact performer loaded its portrait, photographer and license. The page used real album and track counts, titled numbered rows, Play artist, Shuffle and an album shelf. |
| Music | Play an album, open the player, inspect the current source, tap the album credit | The selected track showed FLAC, 16-bit and 44.1 kHz, its elapsed/remaining time and the next playable entries. The album credit opened the correct collection. |
| Audiobook | Start Listening Desk Chapters, tap Second movement, save and reopen a bookmark | The mixer played the first part. Selecting the embedded chapter sought within the same asset to 0:30. Chapter and book progress changed together. The screen displayed the narrator, skip intervals, speed, sleep and chapter list. Bookmarks retained the saved passage after reopening. |

The first signed capture showed a photographer's credit beside an empty portrait. The fix made private cache writes finish before publishing the file, retried the exact credited source on decode failure and tied attribution visibility to native image load. The next signed capture showed Chalice L.'s credited portrait and ArtBrom from Seattle's credited portrait. The artist page also gained one back control and compact numbered track rows, bringing five track titles into the same viewport. The discography is reachable by scrolling and through Albums. Large native tap targets account for some vertical differences from the mockup.

The synthetic audiobook has no cover image and displays the book placeholder. The app preserves the user's selected shell theme. Controls within the artist and full-player views use the selected teal treatment.


A second comparison found an illustrated release rendered with a placeholder in the full player. The app now shares the selected, account-scoped catalog album ID between the album grid, queue and full player. The emulator also reproduced an independent failure when Android evicted the artwork-cache directory while the app remained open. The server returned all 2,431 PNG bytes, but the app could not publish the file into the deleted directory. The fix re-creates the directory inside the same account scope and retries publication using the bytes already received. Both the delayed-appearance and mid-write eviction checks used a disposable catalog. `A Blue Stair` changed from a placeholder to the generated cover with the grid untouched. Its detail showed the matching creator credit, and the player showed the same artwork on `Lift the Sky`.

Signed v31 showed the actual *Can I Kick It?* sleeve in album detail, the full player and queued mixes. Tapping the artist credit opened A Tribe Called Quest with its credited portrait, 167 tracks, 15 albums and the discography shelf. The live collection and the synthetic book used different artwork. Artist playback uses the existing 100-item native queue limit. Physical devices, iOS and the live WAN server upgrade are outside these Android observations.

[Selected mockup](design/listening-redesign-v1/02-listening-desk.png) · [Full mockup and Android comparison](../cadence-server/out/streaming-emulator/design-comparison.png) · [Focused portrait comparison](../cadence-server/out/streaming-emulator/portrait-comparison.png) · [Native screens](../cadence-server/out/streaming-emulator/listening-desk-android.png) · [Fresh-import before and after](../cadence-server/out/streaming-acceptance/blue-proof.jpg)

Final result: passed

## YouTube audio import · November 29, 2026

Mikey selected the preview, song details and library receipt as consecutive screens. The three Android captures used his actual Don Toliver upload on emulator-5556. Comparisons use equal content width, preserve aspect ratio and remove Android's system bars.

| Screen | Observed on Android |
| --- | --- |
| Preview | The embedded video sits above the title, artist and version. The yellow Import audio button remains available with no catalog match. The expandable tracker options leave the song details visible. |
| Song details | Title, artist, version and optional album are editable. The source thumbnail loaded. Save and import stays visible below the scrollable fields. |
| Receipt | The updated image uses the larger source thumbnail, the recording retains both version labels, Play song opens the native player, and View in library opens its playable row. Repeating the import returned the same single file. |

A signed build exposed a paste button covered by the keyboard. The corrected link form kept Preview video between y=490 and y=622 on the 1080-pixel-wide emulator while Gboard was open. Tapping the button opened the video. A long title wrapped to three lines in the editable field. [Keyboard and title check](../cadence-server/out/youtube-import-v35/android-v37-keyboard-check.jpg)

The official embedded player supplies its own overlay. Android displays the actual extended version and leaves its unknown album empty. All three primary actions and the optional library action fit the compact viewport.

[Preview comparison](../cadence-server/out/youtube-import-v35/preview-comparison.png) · [Details comparison](../cadence-server/out/youtube-import-v35/details-comparison.png) · [Receipt comparison](../cadence-server/out/youtube-import-v35/receipt-comparison.png)

Final result: passed
