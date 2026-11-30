import type { Track } from './client';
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
  play(track: Track, following?: readonly Track[]): Promise<void>;
  createId(): string;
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
export async function resolveMusicEntries(entries: readonly { key: string; trackId: string; playedUtc?: string }[], getTrack: (id: string) => Promise<Track>): Promise<ResolvedMusicEntry[]> {
  let index = 0;
  const result: ResolvedMusicEntry[] = new Array(entries.length);
  const cache = new Map<string, Promise<Track | undefined>>();
  await Promise.all(Array.from({ length: Math.min(4, entries.length) }, async () => {
    for (;;) {
      const offset = index++, entry = entries[offset];
      if (!entry) return;
      let pending = cache.get(entry.trackId);
      if (!pending) { pending = getTrack(entry.trackId).catch(() => undefined); cache.set(entry.trackId, pending); }
      result[offset] = { ...entry, track: await pending };
    }
  }));
  return result;
}
