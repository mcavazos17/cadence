import type { Track } from './client';
import { musicQueueWindow, type MusicQueue } from '../playback/music-continuation';
import { MAX_PROOF_QUEUE_ITEMS } from '../playback/controller';
export interface PlaylistSummary { id: string; name: string; revision: number }
export interface PlaylistEntry { id: string; trackId: string }
export interface Playlist extends PlaylistSummary { entries: PlaylistEntry[] }
export interface PlaylistEdit {
  baseRevision: number; action: 'create' | 'rename' | 'add' | 'remove' | 'move' | 'delete';
  name?: string; entryId?: string; trackId?: string; after?: string;
}
export interface HistoryEntry { trackId: string; playedUtc: string }
export interface MusicCollectionsApi {
  capabilities: readonly string[];
  favorites(after?: string): Promise<{ items: string[]; nextCursor?: string }>;
  setFavorite(trackId: string, saved: boolean): Promise<void>;
  playlists(after?: string): Promise<{ items: PlaylistSummary[]; nextCursor?: string }>;
  playlist(id: string): Promise<Playlist>;
  editPlaylist(id: string, edit: PlaylistEdit): Promise<Playlist | undefined>;
  history(before?: number): Promise<{ items: HistoryEntry[]; nextCursor?: number }>;
  track(id: string): Promise<Track>;
  cachedTracks?(ids: readonly string[]): Promise<readonly Track[]>;
  resolveTracks?(ids: readonly string[]): Promise<readonly Track[]>;
  play(queue: MusicQueue<Track>): Promise<void>;
  createId(): string;
}

/** Per-open playlist projection. Entry IDs, including duplicated recordings, remain server-owned. */
export class PlaylistDetails {
  private readonly tracks = new Map<string, Track | undefined>();
  constructor(private readonly api: Pick<MusicCollectionsApi, 'track' | 'cachedTracks' | 'resolveTracks'>) {}

  track(id: string) { return this.tracks.get(id.toLowerCase()); }

  rows(entries: readonly PlaylistEntry[]): ResolvedMusicEntry[] {
    return entries.map(entry => ({ key: entry.id, trackId: entry.trackId, track: this.track(entry.trackId) }));
  }

  async fill(entries: readonly {trackId: string}[], current: () => boolean) {
    const missing = [...new Set(entries.map(entry => entry.trackId.toLowerCase()))].filter(id => !this.tracks.has(id));
    if (!missing.length || !current()) return;
    const cached = await this.api.cachedTracks?.(missing);
    if (!current()) return;
    for (const track of cached ?? []) this.tracks.set(track.id.toLowerCase(), track);
    const unresolved = missing.filter(id => !this.tracks.has(id));
    const resolve = this.api.resolveTracks;
    if (resolve) {
      for (let start = 0; start < unresolved.length && current(); start += 100) {
        const ids = unresolved.slice(start, start + 100);
        const tracks = await resolve(ids);
        if (!current()) return;
        for (const id of ids) this.tracks.set(id, undefined);
        for (const item of tracks) this.tracks.set(item.id.toLowerCase(), item);
      }
      return;
    }
    let cursor = 0;
    await Promise.all(Array.from({length: Math.min(4, unresolved.length)}, async () => {
      while (current() && cursor < unresolved.length) {
        const id = unresolved[cursor++]!;
        let track: Track | undefined;
        try { track = await this.api.track(id); } catch { /* Keep unavailable rows editable. */ }
        if (current()) this.tracks.set(id, track);
      }
    }));
  }

  async queue(list: Playlist, selected: number, current: () => boolean): Promise<MusicQueue<Track>> {
    const limit = MAX_PROOF_QUEUE_ITEMS, before = Math.floor(limit / 2);
    let start = Math.max(0, Math.min(selected - before, list.entries.length - limit));
    let end = Math.min(list.entries.length, start + limit);
    for (;;) {
      const entries = list.entries.slice(start, end);
      await this.fill(entries, current);
      if (!current()) throw new Error('The playlist changed.');
      const rows = this.rows(entries).map(row => row.track?.available ? row.track : undefined);
      if (!rows[selected - start]) throw new Error('This song is unavailable.');
      const left = rows.slice(0, selected - start).filter(Boolean).length;
      const right = rows.slice(selected - start + 1).filter(Boolean).length;
      const expandLeft = start > 0 && (left < before || end === list.entries.length && left + right + 1 < limit);
      const expandRight = end < list.entries.length && (right < limit - before - 1 || start === 0 && left + right + 1 < limit);
      if (!expandLeft && !expandRight) return musicQueueWindow(rows, selected - start);
      if (expandLeft) start = Math.max(0, start - limit);
      if (expandRight) end = Math.min(list.entries.length, end + limit);
    }
  }
}

/** Preserve duplicate songs: playlist edits target entry identity, never track ID. */
export function movePlaylistEntry(playlist: Playlist, entryId: string, direction: -1 | 1): PlaylistEdit | undefined {
  const index = playlist.entries.findIndex(entry => entry.id === entryId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= playlist.entries.length) return undefined;
  // The server removes the moving entry before inserting it after this anchor.
  const after = direction === 1 ? playlist.entries[index + 1]?.id : playlist.entries[index - 2]?.id;
  return { action: 'move', baseRevision: playlist.revision, entryId, ...(after ? { after } : {}) };
}

export interface ResolvedMusicEntry { key: string; trackId: string; track?: Track; playedUtc?: string }
/** Limit independent metadata requests while retaining server order and duplicate entries. */
export async function resolveMusicEntries(entries: readonly { key: string; trackId: string; playedUtc?: string }[], getTrack: MusicCollectionsApi['track'], api?: Pick<MusicCollectionsApi, 'resolveTracks' | 'cachedTracks'>, current = () => true): Promise<ResolvedMusicEntry[]> {
  const details = new PlaylistDetails({track: getTrack, resolveTracks: api?.resolveTracks, cachedTracks: api?.cachedTracks});
  await details.fill(entries, current);
  return entries.map(entry => ({...entry, track: details.track(entry.trackId)}));
}
