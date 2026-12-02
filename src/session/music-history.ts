import { parseCatalogPage } from './catalog';
import { trackItem } from './client';
import type { MusicHistory } from './collection-wire';
import type { PlaybackSnapshot, QueueItem } from '../contracts/playback';

/** One event per native activation, after playback actually advances. Pause/resume
 * and seeks keep the activation; replacing a queue or changing its index starts one. */
export class MusicHistoryRecorder {
  private queue?: PlaybackSnapshot['queue'];
  private index = -1;
  private recorded = false;
  constructor(private readonly createId: () => string, private readonly record: (eventId: string, trackId: string) => Promise<void>) {}
  clear() { this.queue = undefined; this.index = -1; this.recorded = false; }
  observe(snapshot: PlaybackSnapshot) {
    if (snapshot.queue !== this.queue || snapshot.index !== this.index) {
      this.queue = snapshot.queue; this.index = snapshot.index; this.recorded = false;
    }
    const track = snapshot.queue[snapshot.index];
    if (this.recorded || !track || track.mediaKind !== 'music' || snapshot.status !== 'playing' || snapshot.positionSeconds <= 0) return;
    this.recorded = true;
    // History never controls playback. A network failure must not restart audio or
    // duplicate this activation; eventual offline event delivery is a separate concern.
    void this.record(this.createId(), track.id).catch(() => undefined);
  }
}

/** The history API orders activations newest first. Bound the work even when
 * many previously played tracks have since left the server. */
export async function recentPlayableMusic(readHistory: () => Promise<MusicHistory>, readTrack: (id: string) => Promise<unknown>, current: () => boolean): Promise<(QueueItem & { playedAt: number })[]> {
  const history = await readHistory();
  const plays = new Map<string, number>();
  for (const entry of history.items) {
    const id = entry.trackId.toLowerCase();
    if (!plays.has(id)) plays.set(id, Date.parse(entry.playedUtc));
  }
  const candidates = [...plays.keys()].slice(0, 12);
  const items: (QueueItem & { playedAt: number })[] = [];
  let cursor = 0;
  while (current() && cursor < candidates.length && items.length < 4) {
    const batch = candidates.slice(cursor, cursor + 4 - items.length);
    cursor += batch.length;
    const tracks = await Promise.all(batch.map(async id => {
      try {
        const raw = await readTrack(id);
        const track = parseCatalogPage({ items: [raw], total: 1 }, { kind: 'tracks', query: '' }).items[0];
        if (track?.kind === 'track' && track.available && track.id.toLowerCase() === id) return { ...trackItem(track), playedAt: plays.get(id)! };
      } catch { /* A removed track does not prevent listening to the others. */ }
      return undefined;
    }));
    for (const track of tracks) if (track) items.push(track);
  }
  return current() ? items : [];
}
