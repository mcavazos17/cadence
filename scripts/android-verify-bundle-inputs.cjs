'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const repo = path.resolve(__dirname, '..');
const mapPath = path.join(repo, 'android/app/build/intermediates/sourcemaps/react/release/index.android.bundle.packager.map');
const map = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
function sources(value) {
  if (Array.isArray(value.sections)) return value.sections.flatMap(section => sources(section.map));
  if (!Array.isArray(value.sources)) throw new Error('Unsupported Metro source map.');
  return value.sources.map((source, index) => ({ source, content: value.sourcesContent?.[index] }));
}
const bundled = sources(map);
const required = [
  'src/library/fold-listening.ts', 'src/library/native.ts', 'src/library/mirror.ts',
  'src/ui/AlbumGatefold.tsx', 'src/ui/gatefold-model.ts', 'src/ui/TimedMix.tsx', 'src/listening/timed-mix.ts',
  'src/ui/MetadataCredits.tsx', 'src/playback/browse-snapshot.ts',
  'src/ui/DeleteTrackAction.tsx', 'src/ui/SpokenLibrarySearch.tsx', 'src/ui/use-spoken-shelf.ts',
  'src/ui/LaunchReveal.tsx', 'src/ui/BookCoverRoute.tsx', 'src/ui/MidnightBackdrop.tsx', 'src/ui/CadenceBackdrop.tsx', 'src/ui/glass.ts',
  'src/listening/book-cache-native.ts', 'src/listening/book-details.ts',
  'src/listening/recent.ts', 'src/listening/recent-native.ts', 'src/session/music-history.ts',
  'src/ui/ListeningShelf.tsx', 'src/ui/MixedLibrary.tsx', 'src/ui/PlayerVisuals.tsx', 'src/ui/VividSleeve.tsx', 'src/ui/vivid-light.ts', 'src/ui/SavedPlaces.tsx',
  'src/ui/RediscoveryMix.tsx', 'src/ui/spotify-history-label.ts',
  'src/session/liked-review.ts', 'src/ui/SpotifyLikesReview.tsx', 'src/ui/SpotifyReviewMedia.tsx',
  'src/ui/SpotifyReviewPicker.tsx', 'src/ui/spotify-review-artwork.ts',
  'src/car/artwork.ts', 'src/car/artwork-native.ts',
  'src/ui/LoadingSkeleton.tsx',
  'index.js', 'src/car/driver.ts', 'src/car/library.ts', 'src/car/spoken-library.ts', 'src/car/spoken-playback.ts',
  'src/car/phone-controls.ts', 'src/cast/driver.ts', 'src/cast/native.ts', 'src/cast/download-sources.ts',
  'src/cast/CastOutputButton.tsx', 'src/ui/SongRail.tsx', 'src/ui/GlassSheet.tsx',
  'app/index.tsx', 'src/listening/journal.ts', 'src/listening/use-spoken-progress.ts',
  'src/playback/preferences.ts', 'src/playback/preferences-native.ts',
  'src/offline/queue-journal.ts', 'src/offline/queue-model.ts', 'src/offline/queue-restore.ts',
  'app/downloads.tsx', 'src/offline/native.ts', 'src/offline/model.ts', 'src/offline/monitor.ts',
  'src/listening/offline-spoken.ts', 'src/listening/offline-request.ts', 'src/listening/native.ts',
  'src/listening/position.ts', 'src/listening/playback-recorder.ts', 'src/listening/selection.ts',
  'src/ui/SpokenBrowser.tsx', 'src/ui/SpokenArtwork.tsx', 'src/ui/SpokenImportHelp.tsx',
  'src/ui/FeedSubscription.tsx', 'src/ui/spoken-presentation.ts', 'src/ui/HomePane.tsx',
  'src/ui/DockScroll.tsx', 'src/ui/LiquidDock.tsx', 'src/ui/dock-morph.ts', 'src/ui/DockSearchFilters.tsx', 'src/ui/SearchResultRow.tsx', 'src/ui/TransportGlyph.tsx', 'src/ui/ProofScreen.tsx', 'src/ui/CadenceTabBar.tsx', 'src/ui/Player.tsx', 'src/ui/LibraryBrowser.tsx', 'src/ui/components.tsx',
  'app/discover-podcasts.tsx', 'src/ui/PodcastDirectory.tsx', 'src/ui/PodcastLanding.tsx',
  'app/discovery.tsx', 'src/ui/DiscoveryLibrary.tsx', 'src/ui/discovery-browser.ts', 'src/session/discovery-wire.ts',
  'src/ui/podcast-landing-data.ts', 'src/podcasts/starter-directory.ts', 'src/discovery/public-podcasts.ts',
  'src/discovery/native.ts', 'src/discovery/spelling.ts', 'src/discovery/music-query.ts', 'src/metadata/listening-notes.ts',
  'src/playback/controller.ts', 'src/playback/expo-driver.ts', 'src/session/client.ts', 'src/ui/SourceFacts.tsx', 'src/playback/source-facts.ts', 'src/listening/book-timeline.ts', 'src/ui/PlaybackOptions.tsx', 'src/session/spoken.ts',
  'app/_layout.tsx', 'src/ui/Motion.tsx', 'src/ui/theme.tsx',
  'src/music-requests/model.ts', 'src/music-requests/wire.ts', 'src/music-requests/types.ts', 'src/ui/MusicRequestsPanel.tsx',
  'src/ui/AlbumImportReview.tsx', 'src/discovery/album-editions.ts',
  'src/ui/AmbientLight.tsx', 'src/ui/ArtistAlbumTile.tsx', 'src/ui/layout.ts', 'src/ui/LauncherIconPicker.tsx', 'assets/launcher-icons.json',
  'src/ui/CandidatePreview.tsx', 'src/ui/SongLookup.tsx', 'src/music-requests/previews.ts', 'src/discovery/apple-directory.ts',
  'src/ui/DeezerPreviewPlayer.tsx', 'src/music-requests/preview-player.ts', 'src/discovery/public-directory.ts',
  'src/ui/ArtistCatalog.tsx', 'src/ui/SelectedReleases.tsx', 'src/music-requests/selected-releases.ts',
  'src/ui/ArtistProfile.tsx', 'src/metadata/native.ts', 'src/metadata/provider.ts', 'src/metadata/transport.ts',
  'src/ui/UnifiedMusicResults.tsx', 'src/ui/FindMusicCards.tsx', 'src/discovery/unified-music.ts', 'src/ui/MusicSourceResults.tsx', 'src/ui/YouTubeAlbumControls.tsx', 'src/discovery/music-sources.ts',
  'src/music-requests/youtube-batch.ts', 'src/music-requests/youtube-batch-native.ts', 'src/ui/MusicCatalogSearch.tsx', 'src/discovery/public-music.ts', 'src/music-requests/catalog-review.ts',
  'src/music-requests/deezer-previews.ts', 'src/ui/AudiobookRequests.tsx', 'src/audiobook-requests/client.ts',
  'src/ui/AppearancePreferences.tsx', 'src/ui/palettes.ts', 'src/ui/ThemePicker.tsx', 'src/ui/Icons.tsx',
  'src/metadata/raster.ts', 'src/artwork/cache.ts', 'src/artwork/retry.ts', 'src/artwork/credit.ts',
  'src/metadata/verified-release.ts', 'src/podcasts/covers.ts', 'src/ui/DirectoryCover.tsx', 'src/ui/SavedMusic.tsx',
  'src/metadata/wikidata.ts', 'src/metadata/cover-events.ts', 'src/session/catalog.ts',
  'src/ui/SharedMusic.tsx', 'src/ui/YouTubeImport.tsx', 'src/ui/YouTubePreview.tsx', 'src/music-requests/youtube.ts',
];
// Metro records repository inputs as /src/..., /app/... and /modules/....
// Include their transitive runtime helpers as well as the required entry points.
const firstParty = bundled.map(({source}) => source.replaceAll('\\', '/').replace(/^\/+/, ''))
  .filter(source => /^(?:src|app|modules)\/.+\.[cm]?[jt]sx?$/.test(source));
const results = [...new Set([...required, ...firstParty])].map(relative => {
  const normalized = relative.replaceAll('\\', '/');
  const entry = bundled.find(({ source }) => source.replaceAll('\\', '/').endsWith('/' + normalized) || source === normalized);
  if (!entry || typeof entry.content !== 'string') throw new Error(`Bundle source map is missing ${relative}`);
  const current = fs.readFileSync(path.join(repo, relative), 'utf8');
  if (entry.content !== current) throw new Error(`Bundle source differs from frozen input: ${relative}`);
  return { source: relative, sha256: crypto.createHash('sha256').update(current).digest('hex') };
});
console.log(JSON.stringify({ verified: results, limitation: 'Source-map inputs match these files; this is not runtime acceptance.' }, null, 2));
