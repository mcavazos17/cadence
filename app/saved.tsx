import { useMemo } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { uuid } from 'expo';
import { session } from '../src/session/native';
import { SessionError, trackItem } from '../src/session/client';
import { parseCatalogPage } from '../src/session/catalog';
import type { MusicCollectionsApi } from '../src/session/collections';
import { playback } from '../src/playback';
import { SavedMusic } from '../src/ui/SavedMusic';
import { cachedLibraryTracks } from '../src/library/native';

export default function SavedRoute() {
  const params = useLocalSearchParams<{ trackId?: string }>();
  const target = typeof params.trackId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.trackId) ? params.trackId : undefined;
  return <SavedPane target={target} onBack={() => router.back()} onImports={() => router.push({ pathname: '/discovery', params: { view: 'imports' } })} />;
}

export function SavedPane({target, onBack, onImports, embedded}: {target?: string; onBack: () => void; onImports: () => void; embedded?: boolean}) {
  const scope = JSON.stringify(session.listeningIdentity);
  const api = useMemo<MusicCollectionsApi>(() => {
    const check = () => {
      if (!scope || scope !== JSON.stringify(session.listeningIdentity)) throw new SessionError('superseded');
    };
    const scoped = async <T,>(request: () => Promise<T>) => {
      check();
      const result = await request();
      check();
      return result;
    };
    return {
      get capabilities() { return session.capabilities; },
      favorites: after => scoped(() => session.favorites(after)), setFavorite: (id, saved) => scoped(() => session.setFavorite(id, saved)),
      playlists: after => scoped(() => session.playlists(after)), playlist: id => scoped(() => session.playlist(id)), editPlaylist: (id, edit) => scoped(() => session.editPlaylist(id, edit)),
      history: before => scoped(() => session.history(before)), createId: () => uuid.v4(),
      cachedTracks: ids => scoped(() => cachedLibraryTracks(ids)),
      get resolveTracks() {
        if (!session.capabilities.includes('track-batch-resolution')) return undefined;
        return async (ids: readonly string[]) => {
          const tracks = await scoped(() => session.resolveTrackDetails(ids));
          return parseCatalogPage({items: [...tracks.values()], total: tracks.size}, {kind: 'tracks', query: ''}).items.filter(item => item.kind === 'track');
        };
      },
      track: async id => {
        const item = parseCatalogPage({ items: [await scoped(() => session.requestCatalog(`/tracks/${id}`))], total: 1 }, { kind: 'tracks', query: '' }).items[0];
        if (item?.kind !== 'track' || item.id.toLowerCase() !== id.toLowerCase()) throw new SessionError('invalid_response');
        return item;
      },
      play: async ({ items, index }) => {
        const queue = await scoped(() => session.queue(items.map(trackItem)));
        await scoped(() => playback.setQueue(queue, index));
        await scoped(() => playback.play());
      },
    };
  }, [scope]);
  return <SavedMusic key={scope} api={api} embedded={embedded} addTrackId={target} onImports={session.capabilities.includes('spotify-discovery') ? onImports : undefined} onBack={onBack} />;
}
