# Cadence · Floating player

[Watch the 8.2 second motion study](Cadence-glass.mp4) or open [the looping preview](Preview.html). The screens use synthetic library data, local Cadence artwork and the Midnight Sleeve theme.

| View | Behavior |
| --- | --- |
| [Library](01-Library.png) | The scrolling shelf and track list sit under a single floating surface that holds Now Playing and navigation. |
| [Separation](03-Separation.png) | The player stretches upward, the glass connections taper away without loose particles, and navigation settles into one row. |
| [Player](02-Open-player.png) | The cover stays in view as the transport opens. The example includes queue, Cast and album sleeve actions. |
| [Search](04-Search.png) | Find music uses the upper row for search filters. |

The film is an authored motion reference. Native Android uses the active theme, device insets and the system motion preference. The film and v71 target 1.16 seconds to open and 1.07 seconds to rejoin the dock. The v72 opening uses the same glass shape with a 480 ms target and keeps the original return timing. Android draws its own system bars, fonts, blur and live waveform.

To regenerate the local previews, run `node render.cjs movie` here with FFmpeg on PATH and the Cadence server web dependencies installed. Set `CADENCE_WEB` to that web project if it isn't in the sibling checkout. The renderer uses a local Chromium engine without making network requests.
