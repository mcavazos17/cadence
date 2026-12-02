# Cadence glass and motion

Design review · December 2, 2026 · Fold6 cover display

Mikey approved Board 2, **Midnight sleeve**, and the launch and cover motion shown in the film. Android build 52 follows the selected board. Its cover transition runs for 550 ms on entry and 480 ms on return, with a short crossfade for reduced motion.

Each board follows the same listen through Home, the book detail page, and the audiobook player. The jacket, example chapter position, and listening controls come from the Cadence v51 review. The motion study explores launch and opening a book.

| Review artifact | What to look at |
| --- | --- |
| [1 · Velvet glass](01-velvet-glass.png) | Violet glass, an upright jacket beside the detail title, and recent media tiles. |
| [2 · Midnight sleeve](02-midnight-sleeve.png) | Cover-led Home, cool blue-black glass, and a separate playback control panel. |
| [3 · Ember library](03-ember-library.png) | Warm peach controls, compact resume card, and photographic library shortcuts. |
| [Motion study](motion-preview.mp4) | Watch the Cadence mark light up and the selected jacket move into detail and back. The same motion can be used with any board. |

## Where the motion comes from

- At about 0:01 in the supplied recording, the AnymeX mark sits on black and gradually picks up color. Around 0:03.3, the Home layout appears, then the artwork fills the spaces reserved for it. For Cadence, light travels through the three bars of the existing mark. Home can appear as soon as it is ready. Returning from another app goes straight back to the listening session.
- Around 0:11.6, the detail page slides in from the right as the selected jacket moves toward its header position. The title and controls settle first, followed by the artwork-colored backdrop and information below. In Cadence, tapping the jacket opens the book. Resume remains a separate direct playback action. Back returns the jacket to its original place and preserves the list position.
- The reference keeps labels readable by putting most of the blur and color behind the panels. Apply that treatment to the dock, player controls and chapter sheet. Keep covers sharp and the active chapter recognizable by its label, indicator and color.

## Motion for approval

For implementation, start with a 320 ms book transition and a 240 ms return. The cover travels as one image while the two layouts exchange places. Reserve space for the jacket before loading it. Apply the destination artwork tint in one fade so the background keeps a stable color through the transition. For reduced motion, retain the same layout and use a brief crossfade. A listener who resumes playback or interrupts a transition can act immediately.

Chapter names and durations in the generated boards are illustrative. In the app these come from the selected book. The yellow waveform in the boards represents the current audio position; the production player should retain its chapter-relative seek control, whole-book time and existing reduced-motion behavior. Fold6 rendering performance and behavior with a real audio session belong to the implementation review after visual approval.

Reference: Mikey’s December 2 AnymeX recording, the [AnymeX project](https://github.com/RyanYuuki/AnymeX), and the [official site](https://anymex.vercel.app/).
