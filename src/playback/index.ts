import { useSyncExternalStore } from 'react';
import { createPlaybackController } from './controller';
import { createExpoPlaybackDriver } from './expo-driver';
import { browseSnapshotReader } from './browse-snapshot';

/** One process-wide player shared by navigation, mini-player and full player. */
export const playback = createPlaybackController(createExpoPlaybackDriver());

const readBrowseSnapshot = browseSnapshotReader(playback.getSnapshot);
export function usePlayback(view: 'live' | 'browse' = 'live') {
  const read = view === 'browse' ? readBrowseSnapshot : playback.getSnapshot;
  return useSyncExternalStore(playback.subscribe, read, read);
}
