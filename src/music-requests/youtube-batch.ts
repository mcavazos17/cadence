import { youtubeWatchUrl } from './youtube';
import type { VideoMatch } from '../discovery/music-sources';

type Receipt = { trackId: string; assetId: string };
export interface AlbumImport {
  id: string; scope: string; album: string; artist: string;
  tracks: { id: string; title: string; operationId: string; receipt?: Receipt }[];
}
export interface AlbumStore {
  get(scope: string): Promise<AlbumImport | undefined>;
  insert(job: AlbumImport): Promise<void>;
  update(job: AlbumImport): Promise<void>;
  clear(scope: string, id: string): Promise<void>;
}
export function selectedAlbum(scope: string, album: string, artist: string, ordered: VideoMatch[], selected: Set<string>, uuid: () => string): AlbumImport {
  const tracks = ordered.filter(v => v.kind === 'video' && selected.has(v.id));
  if (!scope || !album.trim() || [album,artist].some(v => v.length > 200 || /[\u0000-\u001f\u007f]/.test(v)) ||
      !tracks.length || tracks.length !== selected.size || tracks.length > 65535 || tracks.some(t => !/^[\w-]{11}$/.test(t.id)))
    throw new Error('Check the album details and selected tracks.');
  return {scope, id: uuid(), album:album.trim(), artist:artist.trim(), tracks: tracks.map(t => ({ id:t.id, title:t.title, operationId:uuid() }))};
}
type Download = (input: { operationId: string; url: string; title: string; artist: string; album: string; albumArtist?: string; trackNumber: number }) => Promise<Receipt>;
export function albumImporter(store: AlbumStore, download: Download, currentScope: () => string | undefined, imported: () => void) {
  const active = new Map<string, { stop: boolean }>();
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach(f => f());
  return {
    read: store.get,
    observe(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; },
    busy: (scope: string) => active.has(scope),
    pause(scope: string) { const run = active.get(scope); if (run) run.stop = true; },
    async clear(scope: string,id: string) {
      if (scope !== currentScope() || active.has(scope)) throw new Error('Wait for the current track to finish.');
      await store.clear(scope,id); notify();
    },
    async run(scope: string, start?: AlbumImport) {
      if (active.has(scope) || scope !== currentScope() || (start && start.scope !== scope)) throw new Error('The import session changed.');
      const run = {stop:false}; active.set(scope,run); notify();
      try {
        if (start) { await store.insert(start); notify(); }
        const job = await store.get(scope);
        if (!job || job.scope !== scope) throw new Error('Open the saved album to continue.');
        for (const [index,track] of job.tracks.entries()) {
          if (run.stop || currentScope() !== scope) break;
          if (track.receipt) continue;
          track.receipt = await download({ operationId:track.operationId, url:youtubeWatchUrl(track.id), title:'', artist:'',
            album:job.album, albumArtist:job.artist || undefined, trackNumber:index + 1 });
          await store.update(job);
          if (currentScope() === scope) imported();
          notify();
        }
      } finally { active.delete(scope); notify(); }
    }
  };
}
