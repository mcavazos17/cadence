# Find music design review

## Selected design

[Swipe or tap between Best Match and Preview](Combined.html), or compare the [Best Match screen](04-combined-best-match.png) with the [Preview screen](05-combined-preview.png). Both cards share the same six sample results. Best Match links the studio recording to its two corroborating catalogs. Preview identifies the separate live upload and its channel. The studio recording and live upload keep separate source actions. The offline design simulates the play control. The Android implementation opens the real preview only after an explicit tap.

## Original options

Open [the comparison](Compare.png) to see all three screens. Open [the offline prototype](Preview.html) to switch designs, filter results, choose a source and explore its preview or catalog entry.

| Design | How it works |
| --- | --- |
| [Recording first](01-recording-first.png) | The best match gets a sleeve and three named source buttons. Other recordings and releases follow in a compact list. |
| [Source matrix](02-source-matrix.png) | Each row is a recording, release, playlist or artist. Select a cell to open that source. A dash indicates that the fixture has no matching entry. |
| [Preview first](03-preview-first.png) | An inline YouTube player shows the selected upload and its channel. Other versions stay visible below. |

The three screens use the same fictional artist and results, local artwork, and a 390 × 880 viewport. Sources assigned to the studio recording are examples of an explicitly identified match. The live upload and demo have separate identities. MusicBrainz opens a catalog entry. The preview controls simulate elapsed time and remain silent.

Run `node render.cjs` from this folder to regenerate the self-contained HTML, three 780 × 1760 screens and 1432 × 1156 comparison. The renderer uses Chromium and the existing sibling server web dependencies. It also verifies scope filters and source details.
