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

export async function resolveQueueReference(reference: QueueReference): Promise<MediaQueueItem> {
  if (reference.kind === 'offline') return downloads.resolve(reference.downloadId);
  const id = reference.kind === 'episode' ? reference.episodeId : reference.trackId;
  const scope = JSON.stringify(session.listeningIdentity);
  const detail = await session.requestCatalog(reference.kind === 'episode' ? `/podcasts/episodes/${id}` : `/tracks/${id}`);
  if (!scope || scope !== JSON.stringify(session.listeningIdentity)) throw new SessionError('superseded');
  const item = metadata(detail, id, reference);
  if (reference.kind === 'episode') return session.queuePodcastEpisode({ ...item, id });
  if (reference.assetId) return session.queueAsset(item, reference.assetId,
    { id, assets: (detail as Record<string, unknown>).assets });
  // Source track identity and displayed logical ID can differ for spoken media.
  const resolved = (await session.queue([{ ...item, id }]))[0]!;
  return { ...resolved, id: reference.id };
}

/** Caller holds its startup command generation/operation until this settles. */
export async function restoreQueueJournal(stillCurrent: () => boolean): Promise<boolean> {
  const saved = await readQueueJournal();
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
  const restored = await restoreSavedQueue(saved, playback, async reference => {
    const [item, details] = await Promise.all([resolveQueueReference(reference), bookDetails]);
    const timing = details?.timings.get(item.id);
    return timing && details ? { ...item, bookTiming:timing, albumTitle:details.page.title || item.albumTitle, artist:details.page.author || item.artist } : item;
  }, stillCurrent);
  if (restored && saved.spoken && stillCurrent()) setQueueSpokenContext(saved.spoken, saved.spoken.sequence);
  return restored;
}
