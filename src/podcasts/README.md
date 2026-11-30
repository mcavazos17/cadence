# Bundled podcast discovery

`starter-directory.ts` contains nine public shows. Their descriptions and publisher covers ship in the APK for offline browsing. The directory displays two choices initially and expands on request.

The Podcasts tab opens to subscriptions and recent episodes. An empty subscription shelf offers The Joe Rogan Experience as the default show. Its publisher serves a rolling edition with the latest 40 episodes. Discover lists the same show first, and public search uses its verified edition when Apple returns the full archive. Each subscription requires an explicit tap. Edison ranked the show first in U.S. weekly reach among podcast consumers aged 13 and older in Q3 2026. [Edison research](https://ssrs.com/news/the-top-50-podcasts-in-the-u-s-q3-2026/) · [Publisher RSS](https://feeds.megaphone.fm/GLT1412515089?limit=40)

`PodcastDirectory` is a section inside its parent's vertical scroll. `embedded` removes the heading and custom-feed action already provided by PodcastLanding. Public discovery calls `searchPublicPodcasts` only on explicit submit; typing filters the bundled collection locally. Changing text, clearing results and unmounting invalidate pending responses. At most twelve provider results are displayed, with Apple Podcasts attribution and fixed failure/empty states. URLs pasted into search are directed to the RSS form instead of being sent to Apple. The provider's transport limits and response validation live in `src/discovery/public-podcasts.ts`.

Selection invokes `onSelect`, which opens the existing editable FeedSubscription form. Only its explicit Subscribe action sends the authenticated Cadence request. `initialUrl` and `initialTitle` seed the keyed form once; edits survive rerenders. The optional `onSubscribed` callback receives the server-validated canonical show ID. There is no title-based identity matching or automatic follow. Optional preview links open externally only after a tap and are restricted to HTTPS `podcasts.apple.com` show pages. Rendering never contacts a publisher for a cover or episode.

## Publisher evidence and retrieval check

Checked November 20, 2026 at 12:53 UTC from the Windows development machine. NASA, Marketplace and PBS publisher pages directly link the listed feed. NPR's publisher-hosted RSS itself supplies the title and canonical NPR show page. These are source URLs, not third-party directory guesses.

| Show and publisher source | Public feed | XML bytes / items | Latest enclosure redirects |
| --- | --- | --- | --- |
| [The Joe Rogan Experience — Joe Rogan](https://www.joerogan.com/) | [RSS, latest 40](https://feeds.megaphone.fm/GLT1412515089?limit=40) | 139,403 / 40 | 1 |
| [Houston We Have a Podcast — NASA](https://www.nasa.gov/podcasts/houston-we-have-a-podcast/) | [RSS](https://www.nasa.gov/feeds/podcasts/houston-we-have-a-podcast) | 938,380 / 448 | 1 |
| [The Indicator — NPR](https://www.npr.org/podcasts/510325/the-indicator-from-planet-money) | [RSS](https://feeds.npr.org/510325/podcast.xml) | 1,614,253 / 300 | 3 |
| [Brief But Spectacular — PBS](https://www.pbs.org/newshour/podcasts) | [RSS](https://www.pbs.org/newshour/feeds/rss/podcasts/brief-but-spectacular) | 55,613 / 25 | 1 |
| [Up First — NPR](https://www.npr.org/podcasts/510318/up-first) | [RSS](https://feeds.npr.org/510318/podcast.xml) | 2,019,516 / 500 | 3 |
| [Curious Universe — NASA](https://www.nasa.gov/podcasts/curious-universe/) | [RSS](https://www.nasa.gov/feeds/podcasts/curious-universe) | 303,413 / 111 | 2 |
| [Marketplace](https://www.marketplace.org/shows/marketplace/) | [RSS](https://feeds.publicradio.org/public_feeds/marketplace) | 157,033 / 50 | 5 |
| [PBS News Hour](https://www.pbs.org/newshour/podcasts) | [RSS](https://www.pbs.org/newshour/feeds/rss/podcasts/show) | 70,173 / 30 | 1 |
| [Make Me Smart — Marketplace](https://www.marketplace.org/shows/make-me-smart/) | [RSS](https://feeds.publicradio.org/public_feeds/make-me-smart) | 734,896 / 250 | 5 |

All eight feed GETs returned 200 and XML parsed as RSS. The newest enclosure from each returned 206 `audio/mpeg` to a `Range: bytes=0-0` GET, following only HTTPS redirects. Requests were disposed after headers; no full audio file was downloaded, no Cadence account was used, and no show was subscribed. Local evidence is in ignored `out/podcast-directory/verification.json` and the feed XML beside it; the reproducible read-only check is `out/verify-podcast-directory.ps1`.

On November 22, the compiled Cadence Server parser accepted all 40 episodes in the default Megaphone feed together with show artwork and description. Its first two enclosures returned HTTP 206 and `audio/mpeg` after one HTTPS redirect apiece.

This checks source provenance and practical transport at that moment, not all episodes, decoder playback, server-side DNS admission, worldwide availability or publisher uptime. A HEAD-only check was insufficient: PBS returns a tracker stub to HEAD, and Marketplace's HEAD chain adds a hop that GET does not. The GET evidence above supersedes that preliminary check.

Cadence Server currently limits feeds to 2 MiB, 1,000 items and five redirects. Up First is close to the size limit; both Marketplace shows use the complete redirect budget. Recheck these limits when updating the collection, and remove an entry if it no longer meets them. Do not silently rewrite enclosure URLs or weaken HTTPS/SSRF protection to keep a show available. The current show selection makes no promises about publication frequency or archive completeness.

Excluded during this review: BBC Global News Podcast and In Our Time advertise HTTP enclosure URLs even in their HTTPS feeds; Planet Money, Short Wave and Life Kit currently exceed the server's feed byte limit. Their presence in an external search result does not establish Cadence compatibility. The subscription API remains the authority and reports unavailable feeds normally.

## Checks and remaining acceptance

Twelve focused tests pass across the bundled data, actual component behavior and actual subscription form: local filtering/no request on render or typing, explicit search, stale response cancellation, sanitised failures, private URL rejection, unmount cancellation, preview host checks, bounded embedded layout structure, no automatic subscriptions, edited selected URLs and canonical-ID callback. TypeScript passes. These tests use controlled React Native adapters and do not establish native visual layout or live subscription/playback. Coordinator-owned emulator review and final signed APK checks remain separate evidence.
The starter cards include 240-pixel thumbnails from the channel image in each linked publisher RSS feed, retrieved November 20, 2026. They load offline. Public search cards can load the show's thumbnail from the Apple directory after a listener submits a search. The app keeps up to 32 of those thumbnails in its cache.
