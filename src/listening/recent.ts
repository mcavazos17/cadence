import type { PlaybackSnapshot, QueueItem } from '../contracts/playback';
import { parseSpoken, spokenPath, type SpokenSelection } from '../session/spoken';
import type { ProgressKind } from './types';

/** id identifies the browse/resume destination. partId identifies the actual audio. */
export interface RecentListen extends QueueItem {
  playedAt: number;
  positionSeconds: number;
  partId?: string;
  progressKind?: ProgressKind;
  chapterLabel?: string;
  fraction?: number;
}

export function recentFrom(item: QueueItem, positionSeconds: number, playedAt: number): RecentListen | undefined {
  const book = item.mediaKind === 'audiobook';
  const bookId = book && item.artworkRef?.kind === 'books' ? item.artworkRef.id : undefined;
  // Older unlinked downloads can be reopened by their private download key only.
  if (book && !bookId && !item.downloadId) return;
  const timing = item.bookTiming;
  const ordinal = timing && timing.firstChapter + Math.max(0, timing.starts.filter(start => start <= positionSeconds).length - 1);
  return {
    id: bookId ?? item.id, mediaKind: item.mediaKind, title: book ? item.albumTitle || item.title : item.title,
    artist: item.artist, albumTitle: item.albumTitle, artworkRef: item.artworkRef, artworkTrackId: item.artworkTrackId,
    artworkAlbumId: item.artworkAlbumId, catalogSource: item.catalogSource, durationKind: item.durationKind, durationSeconds: item.durationSeconds,
    partId: item.mediaKind === 'music' ? undefined : item.id, playedAt, positionSeconds, downloadId: item.downloadId,
    progressKind: bookId ? 'books' : item.mediaKind === 'podcast' ? item.durationKind === 'estimate' ? 'rss' : 'episodes' : undefined,
    chapterLabel: ordinal && timing ? `Chapter ${ordinal} of ${timing.totalChapters}` : book && item.title !== item.albumTitle ? item.title : undefined,
    fraction: timing?.duration && timing.offset !== undefined ? Math.min(1, (timing.offset + positionSeconds) / timing.duration) : undefined,
  };
}

/** A collection may have many downloaded chapters, and one recording may have several encodings. */
export function withMatchingDownload(item: RecentListen, previous?: RecentListen): RecentListen {
  if (item.downloadId || !previous?.downloadId || previous.id !== item.id || previous.mediaKind !== item.mediaKind) return item;
  const asset = item.mediaKind === 'music' ? item.catalogSource?.assetId : item.partId;
  const downloaded = previous.mediaKind === 'music' ? previous.catalogSource?.assetId : previous.partId;
  return asset && asset === downloaded ? { ...item, downloadId: previous.downloadId } : item;
}

/** The native clock must actually advance while playing. A restored/seeked position alone is not a listen. */
export class RecentPlaybackObserver {
  private previous?: PlaybackSnapshot;
  private observedAt = 0;
  private recordedAt?: number;
  constructor(private readonly now: () => number, private readonly save: (entry: RecentListen) => void) {}
  observe(next: PlaybackSnapshot) {
    const last = this.previous, now = this.now();
    const elapsed = Math.max(0, now - this.observedAt) / 1000;
    this.observedAt = now;
    this.previous = next;
    if (!last || last.queue !== next.queue || last.index !== next.index) {
      this.recordedAt = undefined;
      return;
    }
    const item = next.queue[next.index];
    if (!item) return;
    const delta = next.positionSeconds - last.positionSeconds;
    const justPaused = last.status === 'playing' && next.status === 'paused';
    // A short listen may first report its advancing clock in the pause event.
    // Bound discontinuities by elapsed time even if JS slept between samples.
    const advanced = (next.status === 'playing' || justPaused) && delta > 0 && delta <= 2 + elapsed * 4;
    const resumed = last.status !== 'playing' && next.status === 'playing';
    if (resumed) this.recordedAt = undefined;
    const checkpoint = item.mediaKind !== 'music' && this.recordedAt !== undefined &&
      (now - this.recordedAt >= 30_000 || justPaused);
    if (!(advanced && (this.recordedAt === undefined || checkpoint)) && !(checkpoint && justPaused)) return;
    const playedAt = advanced ? now : this.recordedAt!;
    this.recordedAt = playedAt;
    const entry = recentFrom(item, next.positionSeconds, playedAt);
    if (entry) this.save(entry);
  }
}

export function mergeRecentListens(local: readonly RecentListen[], songs: readonly (QueueItem & { playedAt?: number })[]): RecentListen[] {
  const key = (item: QueueItem) => `${item.mediaKind}:${item.id.toLowerCase()}`;
  const entries = new Map(local.map(item => [key(item), item]));
  for (const song of songs) {
    if (song.mediaKind !== 'music') continue;
    const previous = entries.get(key(song));
    if (!previous || (song.playedAt ?? 0) > previous.playedAt) entries.set(key(song), {
      ...previous, ...song, positionSeconds: previous?.positionSeconds ?? 0, playedAt: song.playedAt ?? 0,
    });
  }
  return [...entries.values()].sort((a, b) => b.playedAt - a.playedAt);
}

export async function resumeRecentSpoken(item: RecentListen, request: (path: string) => Promise<unknown>): Promise<SpokenSelection> {
  if (item.progressKind === 'books') {
    const scope = { kind: 'book' as const, id: item.id };
    const page = parseSpoken(await request(spokenPath(scope)), scope);
    if (!page.items.length) throw Error('This book no longer has playable audio.');
    const index = Math.max(0, page.items.findIndex(part => part.id === item.partId));
    return { entity: { kind: 'books', id: item.id }, entry: page.items[index]!, parts: page.items.slice(index, index + 100), allParts: page.items,
      completeBook: true, mediaKind: 'audiobook', resume: true, startSeconds: page.items[index]!.id === item.partId ? item.positionSeconds : 0,
      collectionTitle: page.title || item.title, collectionAuthor: page.author || item.artist, collectionNarrator: page.narrator };
  }
  if (item.mediaKind !== 'podcast' || !item.progressKind) throw Error('Open this saved audio from Downloads.');
  return { entry: { id: item.id, kind: item.progressKind === 'rss' ? 'episode' : 'part', title: item.title, author: item.artist,
      durationSeconds: item.durationSeconds, trackId: item.artworkTrackId }, mediaKind: 'podcast', entity: { kind: item.progressKind, id: item.id },
    collectionTitle: item.albumTitle || item.title, resume: true, startSeconds: item.positionSeconds };
}
