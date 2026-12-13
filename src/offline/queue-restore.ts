import { playback } from '../playback';
import { session } from '../session/native';
import { SessionError } from '../session/client';
import type { MediaQueueItem, QueueItem } from '../contracts/playback';
import { downloads } from './native';
import { readQueueJournal, readQueueScope, setQueueSpokenContext } from './queue-journal';
import { restoreSavedQueue, type QueueReference } from './queue-model';
import { parseSpoken, spokenPath } from '../session/spoken';
import { bookTimings } from '../listening/book-timeline';
import { cachedBook } from '../listening/book-cache-native';

function metadata(raw: unknown, expectedId: string, reference: QueueReference): QueueItem {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new SessionError('invalid_response');
  const value = raw as Record<string, unknown>;
  if (value.id !== expectedId || typeof value.title !== 'string' || !value.title.trim() || value.title.length > 4096 ||
    (reference.kind === 'track' && value.available !== true)) throw new SessionError('invalid_response');
  const text = (raw: unknown): string | undefined => {
    if (raw == null) return;
    if (typeof raw !== 'string' || raw.length > 4096) throw new SessionError('invalid_response');
    return raw;
  };
  const duration = reference.kind === 'episode' ? value.durationSeconds : value.durationMs;
  if (duration != null && (typeof duration !== 'number' || !Number.isFinite(duration) || duration < 0)) throw new SessionError('invalid_response');
  return { id: reference.id, mediaKind: reference.mediaKind, durationKind: reference.kind === 'episode' ? 'estimate' : 'exact', title: value.title, artist: text(value.artist ?? value.author), albumTitle: text(value.album),
    durationSeconds: duration == null ? undefined : (duration as number) / (reference.kind === 'episode' ? 1 : 1000) };
}

export async function resolveQueueReference(reference: QueueReference, readTrack?: (id: string) => Promise<unknown>): Promise<MediaQueueItem> {
  if (reference.kind === 'offline') return downloads.resolve(reference.downloadId);
  const id = reference.kind === 'episode' ? reference.episodeId : reference.trackId;
  const scope = JSON.stringify(session.listeningIdentity);
  const detail = reference.kind === 'track' && readTrack ? await readTrack(id)
    : await session.requestCatalog(reference.kind === 'episode' ? `/podcasts/episodes/${id}` : `/tracks/${id}`);
  if (!scope || scope !== JSON.stringify(session.listeningIdentity)) throw new SessionError('superseded');
  const item = metadata(detail, id, reference);
  if (reference.kind === 'episode') return session.queuePodcastEpisode({ ...item, id });
  if (reference.assetId) return session.queueAsset(item, reference.assetId,
    { id, assets: (detail as Record<string, unknown>).assets });
  // Source track identity and displayed logical ID can differ for spoken media.
  const resolved = (await session.queue([{ ...item, id }]))[0]!;
  return { ...resolved, id: reference.id };
}

/** Resolve requested recordings against current catalog membership before replacing playback. */
export async function resolveRequestedMusic(exact: readonly { trackId: string; assetId: string }[], current: () => boolean): Promise<MediaQueueItem[]> {
  const scope = JSON.stringify(session.listeningIdentity);
  const check = () => {
    if (!current() || !scope || scope !== JSON.stringify(session.listeningIdentity)) throw new SessionError('superseded');
  };
  check();
  if (!exact.length || exact.length > 100) throw new SessionError('invalid_response');
  const items: MediaQueueItem[] = [];
  if (exact.length === 1 || !session.capabilities.includes('track-batch-resolution')) {
    for (let offset = 0; offset < exact.length; offset += 4) {
      const resolved = await Promise.all(exact.slice(offset, offset + 4).map(async ({ trackId, assetId }) => {
        const item = await resolveQueueReference({ kind: 'track', mediaKind: 'music', id: trackId, trackId, assetId });
        if (item.artworkTrackId?.toLowerCase() !== trackId.toLowerCase()) throw new SessionError('invalid_response');
        return item;
      }));
      check();
      items.push(...resolved);
    }
    return items;
  }
  const ids = [...new Set(exact.map(item => item.trackId.toLowerCase()))];
  const details = new Map<string, Record<string, unknown>>();
  for (let offset = 0; offset < ids.length; offset += 32) {
    const batch = await session.resolveTrackDetails(ids.slice(offset, offset + 32));
    check();
    for (const [id, row] of batch) details.set(id, row);
  }
  const queue = exact.map(({trackId, assetId}) => {
    const row = details.get(trackId.toLowerCase());
    const item = metadata(row, trackId, { kind: 'track', id: trackId, trackId, assetId, mediaKind: 'music' });
    if (!Array.isArray(row?.assets) || !row.assets.some(asset => asset?.id === assetId && asset.available === true)) {
      throw new SessionError('invalid_response');
    }
    return { ...item, artworkTrackId: trackId, catalogSource: {trackId, assetId} };
  });
  const sources = await session.queue(queue);
  check();
  return sources;
}

/** Caller holds its startup command generation/operation until this settles. */
export async function restoreQueueJournal(stillCurrent: () => boolean): Promise<boolean> {
  const saved = await readQueueJournal(true);
  if (!saved || !stillCurrent() || playback.getSnapshot().queue.length) return false;
  const book = saved.spoken?.entity;
  const scope = book?.kind === 'books' ? { kind:'book' as const, id:book.id } : undefined;
  // Restored track tags describe physical files, which can be named for an entire series.
  // Recover the book's own title and embedded chapters once alongside the first track lookup.
  const bookDetails = scope && (async () => {
    let page;
    if (saved.items.some(item => item.kind === 'track')) {
      try { page = parseSpoken(await session.requestCatalog(spokenPath(scope)), scope); } catch { /* Try the exact saved edition. */ }
    }
    page ??= await cachedBook(await readQueueScope(), scope.id);
    const entry = page?.items[0];
    if (!entry || !page || page.items.at(-1)?.id !== saved.spoken?.lastPartId) return;
    const timings = bookTimings({ entry, allParts:page.items, completeBook:true, startSeconds:0, collectionTitle:page.title ?? entry.title, mediaKind:'audiobook' });
    return { page, timings };
  })().catch(() => undefined);
  const trackIds = [...new Set(saved.items.flatMap(ref => ref.kind === 'track' ? [ref.trackId.toLowerCase()] : []))];
  // Fetch batches on demand. A superseding play command stops subsequent reads.
  const batches = new Map<number, ReturnType<typeof session.resolveTrackDetails>>();
  const readTrack = session.capabilities.includes('track-batch-resolution') ? async (id: string) => {
    const start = Math.floor(trackIds.indexOf(id.toLowerCase()) / 32) * 32;
    let batch = batches.get(start);
    if (!batch) { batch = session.resolveTrackDetails(trackIds.slice(start, start + 32)); batches.set(start, batch); }
    return (await batch).get(id.toLowerCase());
  } : undefined;
  const restored = await restoreSavedQueue(saved, playback, async reference => {
    const [item, details] = await Promise.all([resolveQueueReference(reference, readTrack), bookDetails]);
    const timing = details?.timings.get(item.id);
    return timing && details ? { ...item, bookTiming:timing, albumTitle:details.page.title || item.albumTitle, artist:details.page.author || item.artist } : item;
  }, stillCurrent);
  if (restored && saved.spoken && stillCurrent()) setQueueSpokenContext(saved.spoken, saved.spoken.sequence);
  return restored;
}
