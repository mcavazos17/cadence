import { router, useLocalSearchParams } from 'expo-router';
import { playback } from '../src/playback';
import { session } from '../src/session/native';
import { DISCOVERY_CAPABILITY, MOOD_CAPABILITY, type PlayableDiscoveryTrack } from '../src/session/discovery-wire';
import { DiscoveryLibrary } from '../src/ui/DiscoveryLibrary';
import type { ReleaseRequestActions } from '../src/music-requests/selected-releases';
import { setQueueSpokenContext } from '../src/offline/queue-journal';

export default function DiscoveryRoute() {
  const { view } = useLocalSearchParams<{ view?: string }>();
  return <DiscoveryPane view={view === 'imports' || view === 'liked' ? view : 'weekly'} onBack={() => router.back()} />;
}

export function DiscoveryPane({ view, onBack, embedded }: { view: 'liked' | 'imports' | 'weekly'; onBack: () => void; embedded?: boolean }) {
  const scope = JSON.stringify(session.listeningIdentity);
  const actions: ReleaseRequestActions = {
    scopeKey: scope || '', enabled: session.capabilities.includes('music-requests'),
    options: () => session.musicRequestOptions(), search: (provider, kind, term, offset) => session.searchMusicRequests(provider, kind, term, offset),
    create: (id, candidate) => session.createMusicRequest(id, candidate),
  };
  async function play(tracks: PlayableDiscoveryTrack[], stillHere: () => boolean) {
    const active = () => stillHere() && !!scope && JSON.stringify(session.listeningIdentity) === scope;
    if (!active() || !tracks.length) return;
    const queue = await session.discoveryQueue(tracks);
    if (!active()) return;
    setQueueSpokenContext(null);
    await playback.setQueue(queue);
    if (active()) await playback.play();
  }
  return <>
    <DiscoveryLibrary key={scope} api={session} initial={view} embedded={embedded} supported={session.capabilities.includes(DISCOVERY_CAPABILITY)}
      supportsMood={session.capabilities.includes(MOOD_CAPABILITY)} actions={actions} play={play} onBack={onBack} />
  </>;
}
