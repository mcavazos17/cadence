import type { MediaQueueItem, QueueItem } from '../contracts/playback';
import type { DownloadItem } from '../offline/model';
import { catalogPath, musicCreditDestination, parseCatalogPage, type CatalogRequest, type CatalogScope, type CatalogTrack } from '../session/catalog';
import { trackItem, type Track } from '../session/client';
import type { GatefoldAlbum, GatefoldTrack } from '../ui/gatefold-model';

export function requireListeningScope(active: () => boolean) {
  if (!active()) throw new Error('Your listening session changed. Open this screen again.');
}

async function eachPage(scope: CatalogScope, request: CatalogRequest, active: () => boolean,
  visit: (track: CatalogTrack, fields: Record<string, unknown>) => void) {
  const cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    requireListeningScope(active);
    let path = catalogPath(scope, cursor);
    // A printed album includes unavailable tracks in their original positions.
    if (scope.kind === 'albumTracks') path = path.replace('&available=true', '');
    const raw = await request(path);
    requireListeningScope(active);
    const page = parseCatalogPage(raw, scope);
    const fields = (raw as {items: Record<string, unknown>[]}).items;
    page.items.forEach((row, index) => { if (row.kind === 'track') visit(row, fields[index]!); });
    cursor = page.nextCursor;
    if (cursor && cursors.has(cursor)) throw new Error('Your library returned a repeated page. Try again.');
    if (cursor) cursors.add(cursor);
  } while (cursor);
}

export async function serverMixTracks(request: CatalogRequest, active: () => boolean) {
  const tracks: Track[] = [];
  await eachPage({ kind: 'tracks', query: '' }, request, active, track => { tracks.push(track); });
  return tracks;
}

export type MixSourceTrack = Track & { downloadId?: string };

export function downloadedMixTracks(items: readonly DownloadItem[]): MixSourceTrack[] {
  return items.flatMap(item => item.state === 'complete' && !item.spoken && item.resourceKind !== 'episode' &&
    (!item.mediaKind || item.mediaKind === 'music') && item.durationSeconds && item.durationSeconds > 0
    ? [{ id: item.trackId, downloadId: item.id, title: item.title, artist: item.artist, album: item.album,
      durationMs: Math.round(item.durationSeconds * 1000), available: true }] : []);
}

export async function mixSources(tracks: readonly MixSourceTrack[], queue: (items: QueueItem[]) => Promise<MediaQueueItem[]>,
  resolve: (id: string) => Promise<MediaQueueItem>, active: () => boolean): Promise<MediaQueueItem[]> {
  const stream = tracks.filter(track => !track.downloadId);
  const remote = stream.length ? await queue(stream.map(trackItem)) : [];
  const sources = new Map(remote.map(item => [item.id, item]));
  for (const track of tracks) {
    requireListeningScope(active);
    if (!track.downloadId) continue;
    const source = await resolve(track.downloadId);
    if (source.mediaKind !== 'music' || source.catalogSource?.trackId.toLowerCase() !== track.id.toLowerCase())
      throw new Error('A downloaded song changed. Rebuild your mix.');
    sources.set(track.id, source);
  }
  requireListeningScope(active);
  return tracks.map(track => {
    const source = sources.get(track.id);
    if (!source) throw new Error('A song is unavailable. Rebuild your mix.');
    return source;
  });
}

const printedNumber = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;

export async function loadGatefold(item: QueueItem, request: CatalogRequest, active: () => boolean,
  releaseFacts: (artist: string, title: string) => string | undefined): Promise<GatefoldAlbum> {
  requireListeningScope(active);
  let albumId = item.artworkAlbumId ?? (item.artworkRef?.kind === 'albums' ? item.artworkRef.id : undefined);
  if (!albumId) {
    const id = item.catalogSource?.trackId ?? item.artworkTrackId ?? item.id;
    const destination = musicCreditDestination(await request('/tracks/' + encodeURIComponent(id)), id, 'album');
    if (destination.scope.kind !== 'albumTracks') throw new Error('This track has no album.');
    albumId = destination.scope.id;
  }
  requireListeningScope(active);
  const scope = { kind: 'albumTracks', id: albumId } as const;
  const tracks = new Map<string, GatefoldTrack>();
  const [detail] = await Promise.all([
    request('/albums/' + encodeURIComponent(albumId)),
    eachPage(scope, request, active, (row, fields) => tracks.set(row.id, {
      id: row.id, title: row.title, artist: row.artist, available: row.available,
      durationSeconds: row.durationMs == null ? undefined : row.durationMs / 1000,
      number: printedNumber(fields.trackNumber), disc: printedNumber(fields.discNumber),
    })),
  ]);
  requireListeningScope(active);
  const [album] = parseCatalogPage({items: [detail], total: 1}, {kind: 'albums'}).items;
  if (album?.kind !== 'album' || album.id.toLowerCase() !== albumId.toLowerCase()) throw new Error('This album has changed.');
  const credits = new Set<string>();
  for (const track of tracks.values()) if (track.artist) credits.add(track.artist);
  return { albumId, title: album.title, artist: album.artist, tracks: [...tracks.values()], credits: [...credits],
    notes: album.artist ? releaseFacts(album.artist, album.title) : undefined };
}
