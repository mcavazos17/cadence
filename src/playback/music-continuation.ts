import type { PlaybackSnapshot, QueueItem } from '../contracts/playback';
import { MAX_PROOF_QUEUE_ITEMS } from './controller';

export function musicContinuation(song: QueueItem, playback: PlaybackSnapshot, library: readonly QueueItem[]): QueueItem[] {
  const selected = (song.catalogSource?.trackId ?? song.id).toLowerCase();
  const distinct = (candidates: readonly QueueItem[], limit: number) => {
    const seen = new Set([selected]);
    const next: QueueItem[] = [];
    for (const item of candidates) {
      const id = (item.catalogSource?.trackId ?? item.id).toLowerCase();
      if (item.mediaKind !== 'music' || seen.has(id)) continue;
      seen.add(id);
      next.push(item);
      if (next.length === limit) break;
    }
    return next;
  };
  if (!playback.error && playback.queue[playback.index]?.mediaKind === 'music') {
    // Only reuse catalog-backed music. Offline file handles and spoken sessions have their own restore paths.
    const upcoming = playback.queue.slice(playback.index + 1).filter(item => item.catalogSource);
    const retained = distinct(upcoming, MAX_PROOF_QUEUE_ITEMS - 1);
    if (retained.length) return retained;
  }
  const artist = song.artist?.trim().toLowerCase();
  const sameArtist = artist ? library.filter(item => item.artist?.trim().toLowerCase() === artist) : [];
  return distinct([...sameArtist, ...library], 12);
}
