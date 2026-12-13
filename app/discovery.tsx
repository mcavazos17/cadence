import { INTELLIGENCE_CAPABILITY } from '../src/session/intelligence';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { playback } from '../src/playback';
import type { MusicQueue } from '../src/playback/music-continuation';
import { session } from '../src/session/native';
import { DISCOVERY_CAPABILITY, HISTORY_PROFILE_CAPABILITY, MOOD_CAPABILITY, type PlayableDiscoveryTrack } from '../src/session/discovery-wire';
import { DiscoveryLibrary } from '../src/ui/DiscoveryLibrary';
import type { ReleaseRequestActions } from '../src/music-requests/selected-releases';
import { setQueueSpokenContext } from '../src/offline/queue-journal';
import { RECORDING_REVIEW_CAPABILITY, type RecordingReview } from '../src/session/liked-review';

export default function DiscoveryRoute() {
  const { view } = useLocalSearchParams<{ view?: string }>();
  return <DiscoveryPane view={view === 'imports' || view === 'liked' || view === 'rediscovery' ? view : 'weekly'} onBack={() => router.back()} />;
}

export function DiscoveryPane({ view, onBack, embedded, onImported }: { view: 'liked' | 'imports' | 'weekly' | 'rediscovery'; onBack: () => void; embedded?: boolean; onImported?: () => void }) {
  const scope = JSON.stringify(session.listeningIdentity);
  const supportsReviews = !!scope && session.capabilities.includes(RECORDING_REVIEW_CAPABILITY);
  const supportsIntelligence = session.capabilities.includes(INTELLIGENCE_CAPABILITY);
  const reviewApi = useMemo(() => {
    if (!supportsReviews) return undefined;
    const api = session.recordingReviews;
    const notified = new Set<string>();
    const observe = (row: RecordingReview) => {
      if (row.status === 'imported' && !notified.has(row.id) && scope === JSON.stringify(session.listeningIdentity)) {
        notified.add(row.id); onImported?.();
      }
      return row;
    };
    return { ...api, intelligence: supportsIntelligence ? session.intelligence : undefined,
      get: (id: string) => api.get(id).then(observe),
      approve: (id: string, revision: number) => api.approve(id, revision).then(observe) };
  }, [scope, supportsReviews, supportsIntelligence, onImported]);
  const actions: ReleaseRequestActions = {
    scopeKey: scope || '', enabled: session.capabilities.includes('music-requests'),
    options: () => session.musicRequestOptions(), search: (provider, kind, term, offset) => session.searchMusicRequests(provider, kind, term, offset),
    create: (id, candidate) => session.createMusicRequest(id, candidate),
  };
  async function play(selection: MusicQueue<PlayableDiscoveryTrack>, stillHere: () => boolean, shuffle?:boolean) {
    const active = () => stillHere() && !!scope && JSON.stringify(session.listeningIdentity) === scope;
    if (!active() || !selection.items.length) return;
    const queue = await session.discoveryQueue(selection.items);
    if (!active()) return;
    setQueueSpokenContext(null);
    if (!queue.length) throw new Error('No playable recordings remain.');
    await playback.setQueue(queue, shuffle ? Math.floor(Math.random()*queue.length) : selection.index);
    if (active() && shuffle!==undefined) await playback.setShuffle(shuffle);
    if (active()) await playback.play();
  }
  return <>
    <DiscoveryLibrary key={scope} api={session} historyApi={scope && session.capabilities.includes(HISTORY_PROFILE_CAPABILITY) ? session : undefined} reviewApi={reviewApi} initial={view} embedded={embedded} supported={session.capabilities.includes(DISCOVERY_CAPABILITY)}
      supportsMood={session.capabilities.includes(MOOD_CAPABILITY)} actions={actions} play={play} onBack={onBack} />
  </>;
}
