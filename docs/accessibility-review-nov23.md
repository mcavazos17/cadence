# Android accessibility and rendering review — November 23, 2026

Build 24 opened the music, podcast, audiobook and settings flows on an Android emulator, played music and displayed a seven-item queue. Fourteen fresh screenshots cover compact and expanded layouts. The clearest visual defect is the unplayed portion of the seek bar. The largest performance concern is the 609 janky frames among 1,297 rendered during the combined run. No screen-specific frame trace was recorded.

### Corrections in the working source

The full and expanded mini-player now draw an opaque rail underneath Android's native seek control. A transparent native background prevents the platform drawable from dimming the rail. Native thumb, covered portion, touch handling, elapsed time and accessibility actions stay with the slider. The active rail uses `colors.secondary` on both platforms. Source-level contrast is **5.75–10.19:1** on the full player and **5.03–9.12:1** on the mini-player. The lowest pair is Apricot. Recheck rendered v26 pixels at an unplayed position, seek to both ends, and exercise native adjustment with TalkBack.

Player Menu, album and artist links, discovery mood and liked-song filters, and Spotify links now specify 48 dp minimum width and height. The regression test exercises the actual player component tree, checks the opaque rail, native seek properties and player targets. The 9 focused player, palette and shell checks and TypeScript passed. The table below describes the captured v24 screens.

## Findings by task

| Captured steps | What worked | Priority change |
|---|---|---|
| 1–2. Music → Liked Songs | The primary mix action is distinct, and each missing recording has an explanation and a named Spotify link. The all/playable selector exposes a radio group with checked state. | The Spotify button already wraps at normal size. The link reserves at most 90 dp, and link and filter styles specify only 44 dp minimum height. Allow the row action to move below the track title at large font sizes. Guarantee at least 48 × 48 dp for each target. |
| 3–4. Player → Queue | A 72 dp primary play/pause control, native seek slider with spoken elapsed/total time, and selected queue-row semantics make playback identifiable. Album art retains its proportions. | Increase the contrast of the remaining timeline. The album title opens another screen but has no visible chevron, while the artist immediately above it does. Both links and the Menu button have only a 44 dp minimum height. The six upcoming queue rows all display a dash where duration is unknown. Omit the empty values or supply verified durations. |
| 5–6. Menu → Settings | Requests, Downloads and Settings have visible labels and large menu rows. The runner toggled reduced motion and restored its original setting. | Capture actual appearance choices at large text and with TalkBack. Step 6 shows the Settings category index even though its image is named `appearance`. It supplies no visual evidence for theme selection or focus return. |
| 7–8. Podcasts and Audiobooks | Latest episodes have visible play affordances, and saved audiobook position appears next to Resume. The whole continue-listening card responds to tapping, including its small visual Resume pill. | On the book shelf, imported technical names compete with the title on the cover. Default-scale compact view already truncates them. Prefer a curated display title when available and retain the original full title in detail. |
| 9–10. Downloads and Requests | Storage used, device space and Wi-Fi policy are separately identified. Request status is visible for each item. | Requests opens under the Music header with a small “REQUEST ACTIVITY” label. Almost every visible row reads “Searching for a source.” Give the page a prominent Requests heading and show artist alongside release title. The existing accessibility label already includes artist. |
| 11–14. Expanded music, podcasts, show detail and audiobooks | The rail identifies the active medium. The two-pane show view preserves the selected show and leaves room for episode actions. | Verify focus traversal from rail to show to episodes and back after folding. `mediaRailWidth` switches to bottom tabs at a font scale of 1.5. Tab captions are 11 sp and single-line, so test long labels at 150% and 200% on the narrowest supported viewport. |

Android recommends a 48 × 48 dp touch area. Cadence's shared icon buttons already specify that minimum. The smaller exceptions above come from custom components. These are source-level minima. Actual touch bounds at larger text sizes and assistive-technology behavior still need device checks. [Android touch targets](https://support.google.com/accessibility/android/answer/7101858?hl=en)

## Contrast measurements

The original Cyberpunk `now-playing.png` is 1080 × 2400 pixels. At x=702 the unplayed track occupies y=1718–1722. Its center pixel is `#1C1C26` against `#0D0E16` immediately above, **1.14:1**. The cyan thumb is visible, but locating a later point on the line is difficult. The actual rendered track is fainter than its configured `maximumTrackTintColor`. Compare the final Android screenshot after changing the control, using **3:1** for the meaningful unplayed track against its surrounding background. Decorative hairlines serve a different function. [W3C non-text contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)

The table uses the unblended values exported by `src/ui/palettes.ts`. Build 24 used `colors.border` for the unplayed track. The full player uses `colors.background`, and the expanded mini-player uses `colors.surface`. The last column is the minimum of all 12 combinations of `{text, secondary, accent}` on `{background, surface, raised, soft}`. Those standard text combinations exceed 4.5:1 across all seven themes. Text over artwork, disabled states and native compositing are outside that calculation. [W3C text contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)

| Theme | Track / full player | Track / mini-player | Minimum standard text contrast |
|---|---:|---:|---:|
| Midnight Signal | 1.74 | 1.49 | 6.15 |
| Daylight | 1.34 | 1.22 | 4.92 |
| Cyberpunk 2077 | 2.07 | 1.88 | 7.44 |
| Apricot | 1.70 | 1.48 | 4.58 |
| Afterglow | 2.04 | 1.76 | 6.62 |
| Evergreen | 2.00 | 1.73 | 5.90 |
| Vinyl | 1.98 | 1.78 | 6.74 |

To reproduce, use `contrast` in `src/ui/palettes.test.ts` on the token pairs above. The function linearizes each normalized sRGB channel, then uses `(lighter luminance + 0.05) / (darker luminance + 0.05)`. Sampling y=1716 and y=1720 in the unscaled PNG reproduces the rendered comparison. Existing palette assertions cover text and filled action buttons. Add a separate assertion for the essential slider track and check the native result.

## Why the frame result needs attention

The runner reset `dumpsys gfxinfo` before launch and collected a single total after navigation, playback, opening sheets, changing settings, resizing the emulator, changing its density and restoring geometry. The aggregate is **46.95% janky**. The following are specific candidates to measure in the current checkout. The receipt cannot establish their respective costs or imply audible underruns.

1. **Root updates during playback.** `src/playback/expo-driver.ts` asks for status every 500 ms. `controller.ts` publishes a new snapshot for every status and `app/index.tsx` subscribes at the application root. That component filters and maps catalog tracks on every render. `ProofScreen.tsx` constructs Home and Library even when a parent hides them with `display: 'none'`. Compare React commits while the same large catalog is paused and playing. Isolate position subscribers to the timeline and progress persistence while keeping a single authoritative playback controller. Preserve navigation state and verify background progress before and after.
2. **Idle Downloads work.** `app/downloads.tsx` polls the native store every second while mounted, even with an empty list as in step 9. Each native snapshot reads jobs, totals sizes and serializes the visible queue. The store also checks the account scope. Profile the empty and many-job cases independently, then gate idle refreshes by screen focus and job activity. Keep scope cleanup and immediate updates on user actions.
3. **Artwork and fold re-layout.** Home requests 640-pixel artwork for 148 dp shelf tiles and mounts several horizontally scrolling shelves. The large request can be appropriate on a high-density display. Test cold versus warm artwork with identical media, measure image decode, memory and GPU work, and isolate screen resize from normal scrolling before changing the size policy.

Capture per-screen frame timing, p50/p95/p99 and missed deadlines for repeated cold launch, warm library scroll, playing versus paused, queue open and fold transitions. Compare on the same release build and hardware, then repeat on a physical Fold. Android supports annotating slow frames with UI state. Distinguish render time from time to first audio, underruns, seek latency and network recovery when deciding whether a streaming release is ready. [Android JankStats](https://developer.android.com/topic/performance/jankstats)

The screenshots and source review do not establish real-user first-task success, TalkBack reading order, switch access, 200% text behavior, reduced-motion comfort, real hinge behavior or iOS accessibility. Run a first-time listener through finding a local track, queuing it, saving it offline and returning to the same position with TalkBack enabled. Record successful actions, mis-taps, focus restoration and any clipped labels.

## Signed Android verification

The paired emulator installed build 26 over build 25. In the 1080 × 2400 Cyberpunk player, the center of the unplayed rail at (702,1741) was #B9B8C7 against #0D0E16, **9.84:1**. The corresponding build 25 center line measured **1.14:1**. Tapping the native slider advanced the displayed position from 0:00 to 3:00 of 4:55. This verifies one rendered theme and the native touch path. The seven-theme checks above cover configured colors.

On build 26 at 200% Android font scale the listener could open Liked Songs, select Playable in Cadence and reach Play all. The filters stacked, but a missing track’s Open in Spotify action broke the word “Spotify” across lines. On the default-scale audit, the Red Rising audiobook collection also displayed an unrelated *Hollow World* sleeve. An existing artwork count measures whether a cover is present; edition correctness needs its own check.

| Signed build on the same emulator | Nine warm tab switches, janky / total | p95 frame | Play All to observed native PLAYING |
|---|---:|---:|---:|
| 25 | 132 / 364 (36.26%) | 65 ms | 2.85 s |
| 26 | 89 / 391 (22.76%) | 57 ms | 2.62 s |

Each run first opened all three destinations, returned to Music, reset Android frame counters, then cycled Podcasts, Audiobooks and Music three times. The media timing includes ADB input injection and polling the media session. The emulator shared a host with other work. These single runs cannot attribute the difference to an individual change, characterize acoustic latency, or establish a device performance target.

Build 27 moved the external action underneath the recording at large font sizes. On the paired emulator at 200%, “Open in Spotify” fit on one line, its control measured 975 × 126 physical pixels at 420 dpi, and Playable in Cadence still opened the matching recordings. Android font scale returned to 1.0. A separate build 26 smoke check bound TalkBack and moved keyboard focus to Cadence’s Try again button. After the accessibility configuration change, the app briefly reported that its connection was no longer active. Try again recovered the existing account without enrollment. The check restored the original accessibility settings. Spoken announcements and a full nonvisual listening journey still need a human trial.
