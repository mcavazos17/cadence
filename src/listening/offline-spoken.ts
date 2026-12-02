import type { MediaQueueItem } from '../contracts/playback';
import type { SpokenPage, SpokenSelection } from '../session/spoken';
import { bookAtPart } from './book-details';
import { bookTimings } from './book-timeline';
import type { NativeProgressCheckpoint } from './native-checkpoint';
import { PROGRESS_UUID, validEntity, type ProgressEntity } from './types';

export interface DownloadProvenance { entity: ProgressEntity; lastPartId: string }
export interface OfflinePlaybackEntry {
  downloadId: string; trackId: string; assetId: string; resourceKind: 'track' | 'episode';
  item: MediaQueueItem; provenance?: DownloadProvenance;
}
export interface OfflineSpokenPlan extends OfflinePlaybackEntry {
  selection?: SpokenSelection; lastPartId?: string; notice?: string;
}
const hash = /^[0-9a-f]{64}$/;
const id = (value: unknown): value is string => typeof value === 'string' && PROGRESS_UUID.test(value);
export class OfflineSpokenError extends Error {}
function invalid(): never { throw new OfflineSpokenError('This saved audio could not be opened. Return to Downloads and try again.'); }
export function parseDownloadProvenance(raw: unknown, media: string, resource: string, partId: string): DownloadProvenance | undefined {
  if (raw == null) return;
  const value = raw as DownloadProvenance;
  if (!value || typeof value !== 'object' || !value.entity || !validEntity(value.entity) || !id(value.lastPartId)) return invalid();
  if (media === 'audiobook' ? resource !== 'track' || value.entity.kind !== 'books'
    : media === 'podcast' ? value.entity.kind !== (resource === 'episode' ? 'rss' : 'episodes') || value.entity.id !== partId || value.lastPartId !== partId
      : true) return invalid();
  return { entity: { kind: value.entity.kind, id: value.entity.id }, lastPartId: value.lastPartId };
}
/** Native scoped playback is the authority; route params contain only its opaque download key. */
export function parseOfflinePlayback(raw: unknown, expectedId: string): OfflinePlaybackEntry {
  const value = raw as Record<string, unknown> | null;
  if (!hash.test(expectedId) || !value || typeof value !== 'object' || value.downloadId !== expectedId ||
    !id(value.trackId) || !id(value.assetId) || !['track', 'episode'].includes(String(value.resourceKind)) ||
    !['music', 'podcast', 'audiobook'].includes(String(value.mediaKind))) return invalid();
  const source = value.source as MediaQueueItem['source'] | undefined;
  const media = value.mediaKind as MediaQueueItem['mediaKind'];
  const partId = value.resourceKind === 'episode' || media === 'music' ? value.trackId : value.assetId;
  if (value.resourceKind === 'episode' && (media !== 'podcast' || value.assetId !== value.trackId)) return invalid();
  const text = (raw: unknown, required = false) => {
    if (raw == null && !required) return;
    if (typeof raw !== 'string' || raw.length > 512 || (required && !raw.trim()) || /[\x00-\x1f\x7f]/.test(raw)) return invalid();
    return raw;
  };
  if (!source || source.kind !== 'offline' || typeof source.uri !== 'string' || !/^content:\/\/com\.cadence\.[a-z.]+\.offline\/media\/[0-9a-f]{64}$/.test(source.uri) ||
    !source.uri.endsWith('/' + expectedId) || !source.headers || Object.keys(source.headers).length ||
    (value.durationSeconds != null && (typeof value.durationSeconds !== 'number' || !Number.isFinite(value.durationSeconds) || value.durationSeconds < 0))) return invalid();
  const provenance = parseDownloadProvenance(value.spoken, media, String(value.resourceKind), partId);
  return { downloadId: expectedId, trackId: value.trackId, assetId: value.assetId, resourceKind: value.resourceKind as 'track' | 'episode',
    item: { id: partId, mediaKind: media, durationKind: value.resourceKind === 'episode' ? 'estimate' : 'exact', title: text(value.title, true)!, artist: text(value.artist), albumTitle: text(value.albumTitle),
      ...(value.resourceKind === 'track' ? { artworkTrackId: value.trackId, catalogSource: { trackId: value.trackId, assetId: value.assetId } } : { artworkRef: { kind: 'podcast-episodes' as const, id: partId } }),
      ...(provenance?.entity.kind === 'books' ? { artworkRef: { kind: 'books' as const, id: provenance.entity.id } } : {}),
      durationSeconds: value.durationSeconds == null ? undefined : value.durationSeconds as number, source: { kind: 'offline', uri: source.uri, headers: {} } },
    provenance };
}
/** The optional checkpoint has already been read through the native account-scoped journal. */
export function offlineSpokenPlan(entry: OfflinePlaybackEntry, checkpoint?: NativeProgressCheckpoint, details?: SpokenPage): OfflineSpokenPlan {
  if (entry.item.mediaKind === 'music') return { ...entry };
  const partId = entry.item.id;
  let provenance = entry.provenance;
  if (!provenance && entry.item.mediaKind === 'podcast') provenance = { entity: { kind: entry.resourceKind === 'episode' ? 'rss' : 'episodes', id: partId }, lastPartId: partId };
  if (!provenance && checkpoint?.entity.kind === 'books' && checkpoint.partIds.includes(partId)) {
    provenance = { entity: checkpoint.entity, lastPartId: checkpoint.lastPartId };
  }
  if (!provenance) return { ...entry,
    notice: 'This saved book can play offline. Its listening position is not linked yet. Open the book in Library while connected and download this part again to link it; the existing file can be kept.' };
  const item = provenance.entity.kind === 'books'
    ? { ...entry.item, artworkRef: { kind: 'books' as const, id: provenance.entity.id } } : entry.item;
  if (provenance.entity.kind === 'books' && details && details.items.at(-1)?.id === provenance.lastPartId) {
    const book = bookAtPart(details, provenance.entity.id, item.id, true);
    if (book) return { ...entry, provenance, lastPartId: provenance.lastPartId, selection: book,
      item: { ...item, title: book.entry.title, albumTitle: book.collectionTitle, artist: book.collectionAuthor || item.artist,
        bookTiming: bookTimings(book).get(item.id) } };
  }
  const part = { id: item.id, kind: entry.resourceKind === 'episode' ? 'episode' as const : 'part' as const,
    title: item.title, author: item.artist, durationSeconds: item.durationSeconds };
  return { ...entry, item, provenance, lastPartId: provenance.lastPartId,
    selection: { entity: provenance.entity, entry: part, allParts: [part], mediaKind: item.mediaKind as 'audiobook' | 'podcast',
      collectionTitle: item.albumTitle || item.title, startSeconds: 0, resume: true } };
}
