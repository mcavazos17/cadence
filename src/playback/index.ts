import { useSyncExternalStore } from 'react';
import { createPlaybackController } from './controller';
import { createExpoPlaybackDriver } from './expo-driver';
import { browseSnapshotReader } from './browse-snapshot';
import { Alert } from 'react-native';
import { castModule, readCastDownloads } from '../cast/native';
import { routePlayback } from '../cast/driver';
import { session } from '../session/native';
import { observeRecentPlayback } from '../listening/recent-native';

/** One process-wide player shared by navigation, mini-player and full player. */
const localDriver = createExpoPlaybackDriver();
export const playback = createPlaybackController(castModule
  ? routePlayback(localDriver, castModule, session, message => Alert.alert('Speaker playback', message), readCastDownloads)
  : localDriver);

observeRecentPlayback(playback);

const readBrowseSnapshot = browseSnapshotReader(playback.getSnapshot);
export function usePlayback(view: 'live' | 'browse' = 'live') {
  const read = view === 'browse' ? readBrowseSnapshot : playback.getSnapshot;
  return useSyncExternalStore(playback.subscribe, read, read);
}
