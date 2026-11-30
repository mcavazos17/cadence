import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { uuid } from 'expo';
import { session } from '../src/session/native';
import { SessionError, trackItem } from '../src/session/client';
import { parseCatalogPage } from '../src/session/catalog';
import type { MusicCollectionsApi } from '../src/session/collections';
import { playback } from '../src/playback';
import { SavedMusic } from '../src/ui/SavedMusic';

export default function SavedRoute() {
  const params = useLocalSearchParams<{ trackId?: string }>();
  const target = typeof params.trackId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.trackId) ? params.trackId : undefined;
  return <SavedPane target={target} onBack={() => router.back()} onImports={() => router.push({ pathname: '/discovery', params: { view: 'imports' } })} />;
}

export function SavedPane({target, onBack, onImports, embedded}: {target?: string; onBack: () => void; onImports: () => void; embedded?: boolean}) {
  const [api] = useState<MusicCollectionsApi>(() => ({
    get capabilities() { return session.capabilities; },
    favorites: after => session.favorites(after), setFavorite: (id, saved) => session.setFavorite(id, saved),
    playlists: after => session.playlists(after), playlist: id => session.playlist(id), editPlaylist: (id, edit) => session.editPlaylist(id, edit),
    history: before => session.history(before), createId: () => uuid.v4(),
    track: async id => {
      const item = parseCatalogPage({ items: [await session.requestCatalog(`/tracks/${id}`)], total: 1 }, { kind: 'tracks', query: '' }).items[0];
      if (item?.kind !== 'track' || item.id.toLowerCase() !== id.toLowerCase()) throw new SessionError('invalid_response');
      return item;
    },
    play: async (track, following = []) => { await playback.setQueue(await session.queue([track, ...following].slice(0, 100).map(trackItem))); await playback.play(); },
  }));
  return <SavedMusic api={api} embedded={embedded} addTrackId={target} onImports={session.capabilities.includes('spotify-discovery') ? onImports : undefined} onBack={onBack} />;
}
