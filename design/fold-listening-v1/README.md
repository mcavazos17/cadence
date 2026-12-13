# Fold listening v1

[Open the interactive review](index.html) and use **Cover** or **Inner** to switch the viewport. **Open full size** opens the selected mockup on its own. The examples use fictional recordings and local media.

[Watch the silent walkthrough](walkthrough.mp4) or open the [player](player-preview.png), [gatefold](gatefold-preview.png), [timed mix](minutes-preview.png) and [catch-up](catchup-preview.png) screenshots. The interactive catch-up screen includes a voiced excerpt. Music playback uses a simulated clock and the two demo jackets have prepared color palettes.

| Screen | Try it | Native entry point proposed |
| --- | --- | --- |
| [Now Playing](player.html) | Drag the sleeve, change the light intensity, pause, and switch tracks. | Open the music mini-player. |
| [Album gatefold](gatefold.html) | Open or close the jacket and select a printed track. | Open the sleeve from the music player. |
| [I have 23 minutes](minutes.html) | Change the budget or pin the final track. Compare the actual runtime with the time available. | Choose the timed mix from Home. |
| [Audiobook catch-up](catchup.html) | Replay the lead-in, skip ahead to the saved place, or resume directly. | Open a partially listened-to book from Continue listening. |

## Implementation decisions for review

- Sample artwork colors once per cover and reuse them when the player opens. Keep the last palette until the next one is ready. A failed artwork load should fall back to the theme. Pausing or backgrounding the player should stop continuous motion.
- Limit the tilt gesture to the sleeve. Keep Back, track changes, queue scrubbing and vertical scrolling usable with a single finger. Provide a button for every gatefold gesture. With reduced motion, keep artwork still and switch between the same readable panels.
- Use the wider pane for a facing-page spread and a stacked or paged presentation on narrow screens. Folding mid-song should preserve the queue, selected track and elapsed time. Display only album credits and notes actually available for that release.
- Build a timed queue from playable whole tracks with known durations. Reserve the closer first, avoid duplicates, show the exact sum, and stay within the budget. Explain when the selected closer exceeds the budget or no song fits. Editing a preview should leave current playback alone until the listener starts it.
- Offer an audiobook lead-in only for contiguous audio known to have played immediately before the saved place. Shorten it at an unplayed gap or the beginning. If there is no listening evidence, offer normal resume. While replaying, preserve the original checkpoint across interruption, relaunch or sync. At the checkpoint, continue through the same audio and resume normal progress tracking.

## Native acceptance after design approval

Use release-mode frame timing on the Fold6 cover and inner displays with music playing. Exercise tab switching, scrubbing, fold/unfold, background/foreground, reduced motion, larger text, TalkBack and missing artwork. Check offline library eligibility, short and oversized budgets, a pinned closer, and interruption during audiobook catch-up. The browser prototypes exercise layout and interaction. Native playback, GPU cost and physical hinge transitions need separate checks.
